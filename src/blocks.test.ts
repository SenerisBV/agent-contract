import { test, expect, describe } from "bun:test";
import { markdownToBlocks, blocksToMarkdown, blockSchema, type Block } from "./blocks";

test("headings, paragraphs, lists, tables become typed blocks", () => {
  const md = "# Title\n\nA paragraph.\n\n- one\n- two\n\n| a | b |\n|---|---|\n| 1 | 2 |";
  const blocks = markdownToBlocks(md);
  expect(blocks.map((b) => b.type)).toEqual(["heading", "text", "list", "table"]);
});

test("nested lists become list-of-lists (recursive blocks)", () => {
  const blocks = markdownToBlocks("- outer\n  - inner");
  const list = blocks[0];
  expect(list?.type).toBe("list");
  if (list?.type === "list") {
    const firstItem = list.items[0] ?? [];
    expect(firstItem.some((b) => b.type === "list")).toBe(true);
  }
});

test("unhandled content is preserved losslessly as text (blockquote)", () => {
  const blocks = markdownToBlocks("> quoted");
  expect(blocks.length).toBe(1);
  expect(blocks[0]?.type).toBe("text");
});

test("blockSchema validates a well-formed block tree", () => {
  const md = "# H\n\ntext\n\n- a\n- b";
  for (const b of markdownToBlocks(md)) {
    expect(() => blockSchema.parse(b)).not.toThrow();
  }
});

test("blockSchema rejects a malformed block", () => {
  expect(() => blockSchema.parse({ type: "text", id: "x" })).toThrow();
});

describe("stat block", () => {
  test("blockSchema accepts a stat block with query and cached value", () => {
    const b = {
      type: "stat" as const, id: "s0", label: "Avg steps / day", unit: "steps", format: "int" as const,
      query: { sql: "SELECT 1" },
      cached: { value: 8412, evaluatedAt: "2026-08-26T10:00:00.000Z" },
      stale: false,
    };
    expect(blockSchema.parse(b)).toEqual(b);
  });

  test("blockSchema accepts a minimal stat block (query only)", () => {
    const b = { type: "stat" as const, id: "s1", label: "Count", query: { sql: "SELECT 2" } };
    expect(blockSchema.parse(b)).toEqual(b);
  });

  test("blockSchema rejects a stat block without a query", () => {
    expect(() => blockSchema.parse({ type: "stat" as const, id: "s2", label: "x" })).toThrow();
  });

  test("markdownToBlocks never emits stat blocks", () => {
    const out = markdownToBlocks("# h\n\nsome text\n\n- a\n- b");
    expect(out.some((b) => b.type === "stat")).toBe(false);
  });
});

describe("blocksToMarkdown", () => {
  // The honest round-trip claim. NOT "markdown in === markdown out" — marked
  // normalises whitespace, so that would fail on cosmetics. The claim that
  // matters to a caller is that the STRUCTURE survives: re-lexing what we
  // render reproduces the blocks we started from, ids included (ids are
  // positional, so identical structure regenerates identical ids).
  test("round-trips every kind markdownToBlocks emits", () => {
    const md = [
      "# Title",
      "",
      "A paragraph with **bold** and `code`.",
      "",
      "## Section",
      "",
      "- one",
      "- two",
      "",
      "1. first",
      "2. second",
      "",
      "| a | b |",
      "| --- | --- |",
      "| 1 | 2 |",
    ].join("\n");
    const blocks = markdownToBlocks(md);
    expect(markdownToBlocks(blocksToMarkdown(blocks))).toEqual(blocks);
  });

  test("round-trips a nested list", () => {
    const blocks = markdownToBlocks("- outer\n  - inner");
    expect(markdownToBlocks(blocksToMarkdown(blocks))).toEqual(blocks);
  });

  test("renders headings at their level", () => {
    // Annotated, not inline: `level: 3` in a bare array literal widens to
    // `number` and will not satisfy Block's `1 | 2 | 3`.
    const blocks: Block[] = [{ type: "heading", id: "b0", level: 3, text: "Deep" }];
    expect(blocksToMarkdown(blocks)).toBe("### Deep");
  });

  test("renders an unordered list with two-space continuation", () => {
    const blocks = markdownToBlocks("- outer\n  - inner");
    expect(blocksToMarkdown(blocks)).toBe("- outer\n  - inner");
  });

  test("renders a GFM table", () => {
    const blocks: Block[] = [
      { type: "table", id: "b0", headers: ["item", "qty"], rows: [["milk", "2"]] },
    ];
    expect(blocksToMarkdown(blocks)).toBe("| item | qty |\n| --- | --- |\n| milk | 2 |");
  });

  // Regression: a literal `|` inside a header or cell must be escaped when
  // rendered, or it is read back as an extra column boundary and everything
  // after it is silently dropped on re-lex. Assert on data surviving (the
  // same shape the other round-trip tests use), not on an exact string.
  test("round-trips a table whose cells contain literal pipes", () => {
    const blocks = markdownToBlocks(
      "| a | b\\|c |\n| --- | --- |\n| 1 | x\\|y |",
    );
    expect(markdownToBlocks(blocksToMarkdown(blocks))).toEqual(blocks);
  });

  // The lossy case, asserted rather than mentioned. A stat block cannot
  // survive a round trip: markdownToBlocks never emits one (see the test
  // "markdownToBlocks never emits stat blocks" above), so it degrades to
  // text. What must NOT happen is silent disappearance.
  test("degrades a stat block to a labelled value line", () => {
    const blocks: Block[] = [{
      type: "stat", id: "b0", label: "Resting HR", unit: "bpm", format: "int",
      query: { sql: "select 1" }, cached: { value: 58.4, evaluatedAt: "2026-08-29T00:00:00Z" },
    }];
    expect(blocksToMarkdown(blocks)).toBe("**Resting HR:** 58 bpm");
  });

  test("renders a stat with no cached value as an em dash", () => {
    const blocks: Block[] = [{
      type: "stat", id: "b0", label: "Steps", query: { sql: "select 1" },
    }];
    expect(blocksToMarkdown(blocks)).toBe("**Steps:** —");
  });

  test("renders float1 to one decimal, and marks stale", () => {
    const blocks: Block[] = [{
      type: "stat", id: "b0", label: "Weight", unit: "kg", format: "float1",
      query: { sql: "select 1" }, cached: { value: 71.25, evaluatedAt: "2026-08-29T00:00:00Z" },
      stale: true,
    }];
    expect(blocksToMarkdown(blocks)).toBe("**Weight:** 71.3 kg (stale)");
  });

  test("a stat block survives as text, never vanishes", () => {
    const blocks: Block[] = [{
      type: "stat", id: "b0", label: "Steps", query: { sql: "select 1" },
      cached: { value: 9000, evaluatedAt: "2026-08-29T00:00:00Z" },
    }];
    const back = markdownToBlocks(blocksToMarkdown(blocks));
    expect(back).toHaveLength(1);
    expect(back[0]?.type).toBe("text");
    expect((back[0] as { text: string }).text).toContain("9000");
  });

  test("empty input renders an empty string", () => {
    expect(blocksToMarkdown([])).toBe("");
  });

  test("pins backslash shapes that round-trip: lone, double, trailing, in header", () => {
    // These four shapes survive the round-trip. Built as raw Block[] literals,
    // not via markdownToBlocks, because markdownToBlocks strips backslashes
    // before they reach the renderer and would hide the render-side behavior.
    const blocks: Block[] = [
      {
        type: "table",
        id: "b0",
        headers: ["col"],
        rows: [
          ["x\\y"],      // lone backslash
          ["x\\\\y"],    // two backslashes
          ["x\\"],       // trailing backslash
        ],
      },
      {
        type: "heading",
        id: "b1",
        level: 1,
        text: "heading with \\ backslash",
      },
    ];
    expect(markdownToBlocks(blocksToMarkdown(blocks))).toEqual(blocks);
  });

  test("pins the known limit: cell with backslash-pipe truncates", () => {
    // A table cell whose text is `x\|y` cannot round-trip. Marked counts
    // backslash PARITY when deciding whether a `|` splits a cell, but never
    // collapses `\\` when unescaping the cell text. This inconsistency means
    // a literal backslash immediately before a pipe has NO representation in
    // a marked-parsed table — it is a limit, not a bug to solve.
    // This test exists so the limit is visible and documented, not discovered
    // again by surprise.
    const blocks: Block[] = [
      {
        type: "table",
        id: "b0",
        headers: ["col"],
        rows: [["x\\|y"]],
      },
    ];
    const md = blocksToMarkdown(blocks);
    const back = markdownToBlocks(md);
    // The backslash-pipe sequence is unrepresentable: the single backslash
    // before the pipe gets escaped to two backslashes when rendered, but
    // marked interprets two backslashes as an escaped backslash (not escaping
    // the pipe), so the pipe still acts as a column boundary. The cell
    // truncates to just the escaped backslash: "x\\".
    expect(back[0]?.type).toBe("table");
    if (back[0]?.type === "table") {
      expect(back[0].rows[0]?.[0]).toBe("x\\\\");
    }
  });
});
