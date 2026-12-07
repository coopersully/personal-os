---
name: nohmi-brainstorm
description: Brainstorm nohmi product ideas with Cooper and narrow them to one worth designing. Use when exploring what a workspace, feature, ritual, automation or agent behavior could be, generating options, or pressure-testing an idea before it becomes a design brief.
---

# nohmi brainstorm

A brainstorm is a conversation, not a document. Pure discussion creates no tracking work; apply
the repository [tracking lifecycle](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
only when it produces assigned repository work.

Read [`docs/design/principles.md`](../../../docs/design/principles.md) and the relevant product
docs first, so ideas build on what nohmi already decided instead of reopening it. When an idea is
chosen, continue with `nohmi-feature-design`.

## How to run it

1. **Restate the problem in Cooper's words**, in one sentence, with the person and the moment.
   Ask the feature filter: what do they actually want to know, and how much effort will they
   spend to find out?
2. **Look at what exists.** Name what the best apps in the category do (see the
   [benchmarks](../nohmi-feature-design/references/benchmarks.md)) and what nohmi already ships,
   so the brainstorm starts above the floor. Use web search for anything recent.
3. **Go wide, then wider.** Offer five to eight genuinely different directions, not variations
   of one. Include at least:
   - the familiar version, done perfectly;
   - the version where the person does nothing and nohmi or an agent handles it;
   - the version that removes the feature entirely because context makes it unnecessary;
   - the version that reduces it to a single yes/no or a swipe-card stack;
   - one that reuses a concept nohmi already has in another workspace.
   Describe each in one or two concrete sentences: what the person sees and does.
4. **Filter hard.** For each direction say what it removes from the person's day, what it asks
   of them, and whether it passes the
   [inevitability test](../../../docs/design/principles.md#the-inevitability-test). Drop the
   ones that add noise or ask for open-ended decisions.
5. **Recommend one.** Pick the direction that feels most inevitable and say why in a sentence.
   Name the one question that would change the pick, if there is one.
6. **Capture the decision.** When Cooper settles a direction, record it in the nearest canonical
   doc (or hand it to `nohmi-feature-design` for a brief) so the next conversation does not
   start over.

## Style

- Talk like a collaborator: short, concrete, conversational. No frameworks or jargon.
- Use real examples from Cooper's life and data where they make an idea concrete.
- Push back when an idea adds noise, requires effort the person won't spend, or locks people in.
- Never present more than one recommendation. Options are for exploring; the end is a pick.
