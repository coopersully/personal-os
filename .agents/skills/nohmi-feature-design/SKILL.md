---
name: nohmi-feature-design
description: Design a nohmi workspace, feature, flow or screen so it feels inevitable. Use when proposing, specifying, redesigning or critiquing what a Mail, Tasks, Calendar, Finances, Today, Texting or memory feature should do and how it should feel, before or instead of writing UI code.
---

# nohmi feature design

Apply the repository [tracking lifecycle](../../../docs/engineering/work-context.md#mandatory-tracking-lifecycle)
to assigned durable work; pure discussion or a design proposal with no repository change creates
no tracking work.

The goal is always the same: **make it feel inevitable.** Read
[`docs/design/principles.md`](../../../docs/design/principles.md) first; it holds the rules and
the inevitability test this workflow ends with. Use
[`docs/design/foundations.md`](../../../docs/design/foundations.md) for character and voice, and
the workspace's page spec in [`docs/design/pages`](../../../docs/design/pages) and product docs
for what is already decided. For implementation after the design is settled, hand off to
`personal-os-frontend`; for open-ended idea generation, use `nohmi-brainstorm`.

## Workflow

### 1. Name the job

Write one sentence: who the person is, what moment they are in, and what they want to be true
afterwards. Then answer the feature filter:

> What do they actually want to know, and how much effort will they spend to find out?

If the answer is "a glance" or "one tap," the design must fit in that budget.

### 2. Benchmark the experts

Look up the workspace in [benchmarks](references/benchmarks.md). For each of the listed apps
(at least three, or every listed app when the row has fewer), research current behavior with web search rather than memory, because these
products change often. Record:

| App | What it does best | The gesture or default that makes it fast | What it makes the person do that they shouldn't have to |
| --- | --- | --- | --- |

Mark each feature **Keep** (the category converged on it, people expect it), **Improve** (the
job is right, the effort is too high) or **Drop** (noise that does no job for this person).
Keep-features are the floor of the design, not optional extras.

### 3. Rethink from the ground up

Ignore the benchmark layout for a moment and ask:

- What would this look like if nohmi already knew everything in the person's other workspaces
  and memory?
- Which steps exist only because older apps lacked that context? Remove them.
- Which decisions could an agent narrow to one proposal before the person ever sees them?
- What is the quiet state, when nothing needs the person? Design it first.
- What is the one concept (a card, a commitment, a rule) that serves this job in every
  workspace and every client, instead of a new button?

### 4. Turn every ask into a boolean

List every point where the person must decide something. For each one:

- Rewrite it as yes or no with nohmi's recommended answer pre-filled.
- If it can't be a boolean, cap it at two to four options with one recommended, and note why.
- Batch related yes/no decisions into a swipe-card stack with undo.
- If nohmi can't recommend an answer, name the missing context (memory, rule, data) rather than
  pushing the work back onto the person.
- Delete any confirmation for a reversible action; use undo.

### 5. Keep it glass

For every agent or automated action, specify what the person sees before (preview), during
(pending state) and after (result, source, undo), and how one correction teaches nohmi so the
question is not asked again. The same action must be available to agents through MCP on the
same record.

### 6. Write the minimum copy

Draft every visible string. Then cut each one until removing another word changes the meaning.
Use concrete nouns and numbers. Sentence case; only nohmi is lowercase. No filler, no celebration, no AI talk.

### 7. Run the inevitability test

Answer the seven questions in [principles](../../../docs/design/principles.md#the-inevitability-test)
honestly. Any "no" sends you back to the step that failed.

## Output

Deliver a short design brief, in this order:

1. **Job:** the one-sentence job and the feature-filter answer.
2. **Benchmark:** the table, with Keep / Improve / Drop per feature.
3. **The design:** the quiet state, the main flow, and the concept it rests on. Describe it in
   concrete screens and gestures, not adjectives.
4. **Decisions:** every person-facing decision as a yes/no with its default, or, when
   unavoidable, two to four options with one recommended and why it can't be a yes/no.
5. **Agents:** what agents can do, preview, undo, and what they learn.
6. **Copy:** every visible string.
7. **Test:** the seven inevitability answers.
8. **Open questions:** only the ones a wrong guess would make expensive, each with a
   recommendation.

When the brief settles a durable decision, update the nearest canonical doc (the workspace's page
spec or product doc) in the same change and keep target behavior separate from what has shipped.
