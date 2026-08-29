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

/** Block[] → GFM markdown. The inverse of `markdownToBlocks`, and lossy in
 *  exactly one place: a `stat` block has no markdown form, so it degrades to
 *  a bold label and its cached value. Everything markdownToBlocks EMITS
 *  round-trips — `markdownToBlocks(blocksToMarkdown(b))` deep-equals `b`,
 *  ids included, because ids are positional and identical structure
 *  regenerates them identically.
 *
 *  Known limits, stated rather than discovered later:
 *  - A `text` block whose text happens to be block-level markdown ("- a", "# h")
 *    re-lexes as that structure rather than as a paragraph. Reaching that state
 *    requires a source document with an escaped marker, which markdownToBlocks
 *    unescapes into `text`. It is not worth a re-escaping pass; it is worth knowing.
 *  - A table cell or header whose text contains a backslash immediately before
 *    a pipe cannot round-trip. Escaping the pipe puts a second backslash in
 *    front of it, and marked counts parity: an EVEN run of backslashes means
 *    the pipe is not escaped, so the row splits and the cell truncates. A
 *    backslash-escaping pass does not rescue it — marked never collapses `\\`
 *    when unescaping cell text, so escaping both characters was measured to
 *    return a spurious backslash instead, and to corrupt four cell shapes that
 *    round-trip correctly today. A limit of the marked-GFM pair, not a bug. */
export function blocksToMarkdown(blocks: Block[]): string {
  return blocks.map(renderBlock).join("\n\n");
}

function renderBlock(b: Block): string {
  switch (b.type) {
    case "heading":
      return `${"#".repeat(b.level)} ${b.text}`;
    case "text":
      return b.text;
    case "list":
      return renderList(b);
    case "table":
      return renderTable(b);
    case "stat":
      return renderStat(b);
  }
}

function renderList(b: Extract<Block, { type: "list" }>): string {
  return b.items
    .map((item, i) => {
      const marker = b.ordered ? `${i + 1}. ` : "- ";
      const pad = " ".repeat(marker.length);
      const [first, ...rest] = item;
      // The first block sits on the marker line; everything after it is a
      // continuation, indented to the marker's width. That width is why
      // "- outer\n  - inner" round-trips: markdownToBlocks reads two spaces
      // as a nested list, and "- " is two characters.
      const lines = [`${marker}${indentAfterFirst(first ? renderBlock(first) : "", pad)}`];
      for (const nested of rest) lines.push(indentAll(renderBlock(nested), pad));
      return lines.join("\n");
    })
    .join("\n");
}

// A literal `|` inside a header or cell is a column boundary to the table
// lexer, not data. Escape it before joining so blocksToMarkdown's round-trip
// claim holds for cells that contain pipes, not just for cells that don't.
function escapeTableCell(s: string): string {
  return s.replace(/\|/g, "\\|");
}

function renderTable(b: Extract<Block, { type: "table" }>): string {
  return [
    `| ${b.headers.map(escapeTableCell).join(" | ")} |`,
    `| ${b.headers.map(() => "---").join(" | ")} |`,
    ...b.rows.map((r) => `| ${r.map(escapeTableCell).join(" | ")} |`),
  ].join("\n");
}

/** Deliberately mirrors moopiOS's StatTileView (Views/BlockView.swift:117):
 *  null -> "—", format "float1" -> one decimal, anything else -> zero
 *  decimals. Two renderers of one value that disagree is the kind of
 *  two-copies-of-a-fact drift this codebase keeps paying for; if that Swift
 *  rule changes, change this one in the same commit. */
function renderStat(b: Extract<Block, { type: "stat" }>): string {
  const value = b.cached?.value;
  const shown =
    value === null || value === undefined
      ? "—"
      : b.format === "float1"
        ? value.toFixed(1)
        : value.toFixed(0);
  return `**${b.label}:** ${shown}${b.unit ? ` ${b.unit}` : ""}${b.stale ? " (stale)" : ""}`;
}

function indentAll(s: string, pad: string): string {
  return s.split("\n").map((l) => (l === "" ? l : pad + l)).join("\n");
}

function indentAfterFirst(s: string, pad: string): string {
  const [first, ...rest] = s.split("\n");
  return [first, ...rest.map((l) => (l === "" ? l : pad + l))].join("\n");
}
