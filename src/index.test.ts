import { test, expect } from "bun:test";
import { agentAuthor, markdownToBlocks, blockSchema } from "./index";

test("root barrel re-exports attribution + blocks", () => {
  expect(agentAuthor("x", "X").kind).toBe("agent");
  expect(markdownToBlocks("# h")[0]?.type).toBe("heading");
  expect(typeof blockSchema.parse).toBe("function");
});
