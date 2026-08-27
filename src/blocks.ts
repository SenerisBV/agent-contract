import { z } from "zod";
import { marked, type Token, type Tokens } from "marked";

/** The recursive rendering unit. Block-level document structure becomes typed
 *  blocks; inline formatting (bold/links/code) stays as markdown strings inside
 *  `text`. The bet: reconstructing structure from markdown headings on the
 *  client is fragile, so carry structure as data and render it once. */
export type Block =
  | { type: "text"; id: string; text: string }
  | { type: "heading"; id: string; level: 1 | 2 | 3; text: string }
  | { type: "list"; id: string; ordered: boolean; items: Block[][] }
  | { type: "table"; id: string; headers: string[]; rows: string[][] }
  | {
      type: "stat";
      id: string;
      label: string;
      unit?: string;
      format?: "int" | "float1";
      query: { sql: string };
      cached?: { value: number | null; evaluatedAt: string };
      stale?: boolean;
    };

export const blockSchema: z.ZodType<Block> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ type: z.literal("text"), id: z.string(), text: z.string() }),
    z.object({
      type: z.literal("heading"),
      id: z.string(),
      level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
      text: z.string(),
    }),
    z.object({
      type: z.literal("list"),
      id: z.string(),
      ordered: z.boolean(),
      items: z.array(z.array(blockSchema)),
    }),
    z.object({
      type: z.literal("table"),
      id: z.string(),
      headers: z.array(z.string()),
      rows: z.array(z.array(z.string())),
    }),
    z.object({
      type: z.literal("stat"),
      id: z.string(),
      label: z.string(),
      unit: z.string().optional(),
      format: z.enum(["int", "float1"]).optional(),
      query: z.object({ sql: z.string() }),
      cached: z
        .object({ value: z.number().nullable(), evaluatedAt: z.string() })
        .optional(),
      stale: z.boolean().optional(),
    }),
  ]),
);

/** GFM markdown → typed Block[]. Block-level structure becomes typed blocks;
 *  inline formatting stays as markdown strings inside text blocks. Lossless:
 *  any unhandled content-bearing token is preserved as a text block. */
export function markdownToBlocks(md: string): Block[] {
  return tokensToBlocks(marked.lexer(md ?? ""), "b");
}

function tokensToBlocks(tokens: Token[], prefix: string): Block[] {
  const out: Block[] = [];
  for (const t of tokens) {
    const id = `${prefix}${out.length}`;
    switch (t.type) {
      case "heading": {
        const h = t as Tokens.Heading;
        const level = Math.min(Math.max(h.depth, 1), 3) as 1 | 2 | 3;
        out.push({ type: "heading", id, level, text: h.text });
        break;
      }
      case "paragraph":
        out.push({ type: "text", id, text: (t as Tokens.Paragraph).text });
        break;
      case "text": {
        const x = t as Tokens.Text;
        if (x.text && x.text.trim()) out.push({ type: "text", id, text: x.text });
        break;
      }
      case "list": {
        const l = t as Tokens.List;
        out.push({
          type: "list",
          id,
          ordered: l.ordered,
          items: l.items.map((it, j) => tokensToBlocks(it.tokens ?? [], `${id}.${j}.`)),
        });
        break;
      }
      case "table": {
        const tb = t as Tokens.Table;
        out.push({
          type: "table",
          id,
          headers: tb.header.map((c) => c.text),
          rows: tb.rows.map((r) => r.map((c) => c.text)),
        });
        break;
      }
      default: {
        // Lossless fallback: preserve any content-bearing token (blockquote,
        // code, html, hr "---", …) as raw text. Only pure-whitespace "space"
        // tokens trim to empty and are dropped.
        const raw = (t as { raw?: string }).raw;
        const trimmed = raw?.trim();
        if (trimmed) out.push({ type: "text", id, text: trimmed });
        break;
      }
    }
  }
  return out;
}
