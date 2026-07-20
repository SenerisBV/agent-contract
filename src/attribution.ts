/** Who produced a message. `kind` is the coarse category; `id` names the
 *  specific participant (an agent/persona id, or a human principal id);
 *  `label` is the display name. The point of the type: a single wire shape
 *  every producer emits and every client reads, so "who sent this" renders
 *  uniformly — the storage behind it can differ per producer (derive it from
 *  context when there's one human; store a principal only when there are many). */
export type MessageAuthor = {
  kind: "human" | "agent";
  id: string;
  label: string;
};

export const agentAuthor = (id: string, label: string): MessageAuthor => ({
  kind: "agent",
  id,
  label,
});

export const humanAuthor = (p: { id: string; label: string }): MessageAuthor => ({
  kind: "human",
  id: p.id,
  label: p.label,
});
