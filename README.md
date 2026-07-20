# @seneris/agent-contract

Two small, dependency-light primitives for the output of LLM agents: **typed content
blocks** and **message attribution**. Types plus runtime validation, no framework, no
database, no React. They exist to make two specific bets legible.

## The block bet: carry structure as data, render it once

An agent that emits markdown hands the client a string and a problem. To show a table, a
nested list, or a checklist, the client has to *reconstruct* structure by re-parsing that
string — usually by pattern-matching on headings and list markers. That reconstruction is
where things quietly break: a stray `##` in prose becomes a section, a wrapped line becomes
two list items, and the failure is silent because the string still renders as *something*.

A `Block` is that structure kept as data instead of inferred from prose. Block-level shape
(headings, lists, tables) is typed; inline formatting (bold, links, inline code) stays as
markdown inside `text` blocks, because that part is genuinely fine as a string. Blocks are
recursive — a list item is itself a list of blocks — so a list of lists, or a table inside
an agenda, is expressible without a new type. One renderer draws the whole tree, and it
draws the same tree whether it came from a chat message or a standing document.

```ts
import { markdownToBlocks, blockSchema, type Block } from "@seneris/agent-contract/blocks";

const blocks: Block[] = markdownToBlocks("# Weekend\n\n- bread\n- eggs\n\n| day | plan |\n|--|--|\n| sat | market |");
// → [{type:"heading",...}, {type:"list",...}, {type:"table",...}]

blockSchema.parse(blocks[0]); // validate anything crossing a wire
```

`markdownToBlocks` is **lossless**: any token it doesn't have a typed home for (blockquote,
code fence, rule) is preserved as a `text` block rather than dropped. You never silently
lose content by converting.

## The attribution bet: one wire shape, storage differs per producer

`role` (`user` / `agent` / `system`) says *what kind* of participant produced a message. It
does not say *which* one — and the moment a second human uses the same surface, or one agent
messages another, `role` alone collapses distinct senders into one bucket.

`MessageAuthor` names the specific sender. The useful part is what it *doesn't* demand: the
win is a uniform shape on the wire, not uniform storage behind it. A surface with one human
can **derive** the author from context at serialize time and store nothing extra. A surface
with genuinely many humans stores a principal and looks it up. Both emit the identical shape,
so a client renders "who sent this" the same way everywhere, and the day a single-human
surface grows a second human is an isolated migration with zero client change.

```ts
import { agentAuthor, humanAuthor } from "@seneris/agent-contract/attribution";

agentAuthor("rumi", "Rumi");            // { kind: "agent", id: "rumi", label: "Rumi" }
humanAuthor({ id: "jd", label: "Jo" }); // { kind: "human", id: "jd", label: "Jo" }
```

## Install

```sh
bun add @seneris/agent-contract zod   # zod is a peer dependency
```

Exports: `@seneris/agent-contract` (both), `/blocks`, `/attribution`.

## Scope

This is the stable, reusable core, not a full agent protocol. Deliberately **not** here:
mutable documents, block-level edit ops, and last-write-wins merge (a living-document layer
that sits on top of these blocks), and any particular REST/thread envelope. Those are either
application-specific or not yet stable enough to stand behind a version number.

---

*Provenance: these primitives are currently mirrored from an internal package (`agent-shared`)
where they run in production across several agents. Single-sourcing the two is a tracked
follow-up; until then, treat this repository as the public copy of record for what it exports.*
