import { test, expect } from "bun:test";
import { markdownToBlocks, blockSchema } from "./blocks";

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
