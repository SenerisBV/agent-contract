import { test, expect } from "bun:test";
import { agentAuthor, humanAuthor, type MessageAuthor } from "./attribution";

test("agentAuthor builds an agent-kind author", () => {
  expect(agentAuthor("moopius", "Moopius")).toEqual({ kind: "agent", id: "moopius", label: "Moopius" });
});

test("humanAuthor builds a human-kind author from a principal", () => {
  expect(humanAuthor({ id: "jonathan", label: "Jonathan" })).toEqual({
    kind: "human",
    id: "jonathan",
    label: "Jonathan",
  });
});

test("MessageAuthor kind is a closed union", () => {
  const a: MessageAuthor = agentAuthor("rumi", "Rumi");
  expect(a.kind).toBe("agent");
});
