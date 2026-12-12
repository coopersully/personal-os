---
name: nohmi-memory
description: Design, build or review how nohmi remembers, recalls, corrects and forgets things about a person (User Knowledge), including memory tools for agents, the memory core, tags, sensitivity, Trash and the memory UI. Use when touching memory, knowledge, context packs, or anything that learns from what the person says.
---

# nohmi memory

Apply the repository [tracking lifecycle](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
to assigned durable work; pure discussion creates no tracking work. The canonical contract is
[User Knowledge](../../../docs/product/user-knowledge.md); the architecture is
[ADR 0005](../../../docs/architecture/0005-user-knowledge.md). Design changes also follow
[`nohmi-feature-design`](../nohmi-feature-design/SKILL.md) and the
[design principles](../../../docs/design/principles.md).

## What memory is for

nohmi is the person's persistent brain: their private data and understanding, theirs to use with any
agent. Memory belongs to the account, not to an agent, model or chat, so a different agent next week
can build on what this one learned without replaying chat history.

The goal is not to remember everything. It is to give an agent the smallest trustworthy context for
the decision in front of it, say what is missing, record what the person says the moment they say
it, and let the person see and correct the model of their life.

## Rules that are settled

- **Agents manage memory; the person is the override** (decided November 15, 2026). An agent saves
  something important right away, with tags, and it is active at once. Agents search before saving
  and update or supersede instead of duplicating.
- **Stated vs. inferred never blurs.** Every memory keeps its origin. An agent's inference stays
  labeled `inferred`. When an agent revises something the person entered or confirmed, the person's
  value stays active and the agent's version becomes a proposal shown as a conflict.
- **Only the person** can confirm, widen a restriction, change agent access, lower sensitivity,
  export, or move memory to and from Trash.
- **Memory never grants authority.** A preference can change a recommendation; only an approved
  workspace rule lets nohmi act automatically.
- **Workspace records stay in their workspace.** Don't copy an email or transaction into memory to
  make it searchable. Promote a meaning only when it matters beyond that one record.
- **Questions and reviews are work, not memory.** Answering one may create a memory, with the
  question as evidence.
- **Sensitive memories** are returned by search, labeled, and never loaded into the core.
- **Forget is a soft delete.** Trash removes a memory and everything derived from it from every
  agent path at once; restorable for 30 days, then purged to a content-free tombstone.
- **One owner, always.** Every record, index and context pack is filtered by owner first. Similar
  names or embeddings never join knowledge across people.

## Agent tools

Start every session with `get_nohmi_context` (the memory core, capped at 4 KiB, plus the tag index).
Then `get_context_for_intent` for a purpose-bound pack, `search_user_knowledge` and
`get_knowledge` to read, `save_knowledge`, `update_knowledge` and `merge_knowledge_tags` to write.
Keep reasoning in the agent and policy in the API; MCP stays thin (see `personal-os-mcp`).

## Designing memory experiences

- **Capture costs nothing.** Saying it once in chat is enough. Never make the person fill a form to
  teach nohmi something.
- **Recall shows up where it helps,** at the decision, not in a separate memory screen the person
  must visit.
- **Correction is one gesture.** Wrong memory: tap, fix or forget, done. A correction should stop the
  same wrong question from coming back.
- **Show origin plainly:** "you said" vs. "nohmi noticed," with the source one tap away.
- **Never ask the person to curate.** Reviews of what agents saved are optional and come as a
  swipe-card stack (keep / forget), never a chore.
- **Missing knowledge asks one focused question** or blocks only the affected decision; it never
  makes the agent invent an answer.

## Review checklist

1. Is origin (stated or inferred) preserved and visible?
2. Can the person correct or forget it in one step, and does that stick?
3. Does any path give an agent more context than the decision needs, or cross owners?
4. Does memory influence a recommendation without silently granting permission to act?
5. Is target behavior kept separate from what has shipped (check the status line in the contract)?
