# nohmi design principles: make it inevitable

- Status: Working rules, adopted December 4, 2026
- Audience: Anyone, person or agent, who designs, brainstorms, specifies or reviews a nohmi
  workspace or feature
- Relationship: These rules sharpen [foundations](foundations.md) and sit above the
  [system](system.md). Foundations says what nohmi is; this says how to decide what a feature
  should be. Where they conflict, foundations wins and the conflict is raised.

## The goal

Every workspace and every feature should feel **inevitable**: once someone sees it, it should be
hard to imagine it working any other way.

> "So much of what we try to do is get to a point where the solution seems inevitable."
> Jony Ive, Icon magazine, 2003

Inevitability is earned, not styled. Ive's own distinction: there is "an applied style of being
minimal and simple, and then there's real simplicity." Real simplicity is "bringing order to
complexity," not hiding it. People "can sense care," and they can sense its absence.

## The question behind every design

Before adding anything, ask the feature filter from the December 3 design call:

> What does the person actually want to know, and how much effort will they spend to find out?

The answer is usually less than we think. Design for that amount of effort, then make the
answer arrive with less.

## Rules

### 1. Start from the best, then start over

- Benchmark the top apps for the workspace before proposing anything. The list lives in the
  [feature design skill's benchmarks](../../.agents/skills/nohmi-feature-design/references/benchmarks.md).
- Keep every feature the experts converged on, because people already expect it. A great
  mail client archives with one keystroke; nohmi's Mail must too. This is foundations
  principle 8, "Begin with a familiar instrument."
- Then rethink the experience from the ground up. Ask why the feature exists, what job it does,
  and whether nohmi's context (all your workspaces, your memory, your agents) lets the job
  disappear instead of getting a nicer button.
- A copied feature is the floor. A feature that only exists because "everyone has it" and does
  no job for this person is noise.

### 2. Denoise the person's life

- nohmi's output is fewer things to think about. Measure a design by what it removes from the
  person's day, not by what it adds to the screen.
- Default to the quiet state. Show what needs the person, hide what doesn't, and say plainly
  when there is nothing to do.
- Every badge, count, notification, color and sentence spends attention. Spend it only in
  proportion to consequence (foundations: "Earn attention").
- Nothing is required. A person can skip, snooze or ignore any ritual, review or prompt without
  the product breaking or nagging. No lock-in, and the data stays theirs.

### 3. Make every decision a boolean

- When nohmi needs the person, reduce the ask to a yes or no: approve or skip, keep or
  archive, this category or not. The work of narrowing many options to one proposal belongs to
  nohmi and its agents, not the person.
- Lead with the recommended answer, already filled in. The person confirms or corrects.
- Use swipe cards as the default review pattern for a stack of yes/no decisions: one decision
  per card, right to accept, left to skip. Offer Undo only for actions the app can reverse. The one
  card they all use is in [decisions](decisions.md).
- When a true multi-way choice is unavoidable, show two to four options with one marked as
  recommended. More options means nohmi has not done its job yet.
- Never turn a reversible choice into a confirmation dialog. Act, then offer undo.

#### Say what you're asking

Cooper's standing rule for every onboarding and setup step, December 24, 2026. A person who has never
used nohmi must be able to answer from the screen alone. Each step says, in plain words:

1. **What nohmi needs.** The title is the ask itself, such as "Which deposits are your pay?" A step
   with nothing to answer says so.
2. **What the word means.** Any word nohmi uses in its own way (bill, pay, goal, buffer, vault, debt)
   is explained on the step that uses it, with examples of what counts and what doesn't.
3. **What the answer changes.** One short sentence on why nohmi asks.
4. **Why nohmi thinks so.** A guess shows its evidence, such as the last three charges.

"All correct?" over an unexplained list fails this rule. Check it by reading only the screen's text.

### 4. Stay close to the material

From Ryo Lu's Compile 26 talk, "Closer to the material":

- **Glass, not a black box.** "Black boxes optimize for clean output. Glass optimizes for human
  agency." Anything an agent did or proposes is visible, inspectable and correctable at the
  point where it matters.
- **Material, not output.** "Output ends the loop. Material invites you back in." A summary
  the person can only accept or reject is output. A proposal they can open, nudge and reuse is
  material. Prefer material.
- **The loop is the product.** The first version is "almost never right," and "that small
  correction is where judgment forms." Make the correction one gesture, and let nohmi remember
  it so the same question is not asked twice.
- **Power needs visibility.** "Power without visibility is not really a tool, it is a risk."
  Automation always shows what it will do, what it did, and how to stop it.
- **Progressive disclosure, infinite depth.** The first glance answers the immediate question.
  Depth (source, history, rules, settings) is one step away, never in the way.
- **Design concepts, not buttons.** One good concept (a review card, a commitment, a rule)
  should work across every workspace and every client. A new button for each case is a sign the
  concept is wrong.

Design against the real thing: real data, real density, the real device. A mock with three tidy
rows proves nothing about an inbox with three thousand.

### 5. Every word must earn its place

- Minimal copy. If a word can go without changing the meaning, it goes. If a preview shows the
  result, delete the sentence that describes it.
- Concrete over abstract. "3 charges need a category" beats "Review your finances."
- Follow the [voice rules](foundations.md#voice-rules): sentence case, direct verbs, concrete nouns,
  name the object and the outcome.

### 6. Make it feel like an instrument

- Tactile: haptics, small sounds and completion animations confirm an action happened. They
  never decorate waiting.
- Fast: a decision the person can make in one second should take one second, including load.
- Calm: no gamification, no streak guilt, no urgency that the facts do not support.

### 7. Built for people and agents alike

- Every decision a person can make in the UI, an authorized agent can make through MCP, on the
  same record, with the same preview, approval requirements and recovery options.
- Good defaults for people who never open settings; granular control for people who do. Agents
  act as much or as little as the person allows.

## The inevitability test

Run this before calling a design done. Any "no" is a reason to keep going.

1. Does it keep everything the best apps in this category do well?
2. Can the person say what it does in one short sentence?
3. Did it remove something from the person's day, not only add something to the screen?
4. Is every ask of the person a yes or no with the answer pre-filled, or, where a multi-way
   choice is unavoidable, two to four options with one recommended and the reason recorded?
5. Can the person inspect each agent action, undo reversible changes in place and approve
   irreversible effects before they happen?
6. Does every word, element and color earn its place?
7. Would someone who saw it say "of course," rather than "interesting"?

## Further reading

The [design research essays](research/README.md) go deeper on the sources behind these rules,
starting with [inevitability and care](research/inevitability-and-care.md).

## Sources

- Jony Ive, Icon magazine (July 2003) and Telegraph interview, via
  [Wikiquote](https://en.wikiquote.org/wiki/Jonathan_Ive) and
  [iMore](https://www.imore.com/jonathan-ive-apples-designs-inevitable-important); Business
  Insider, ["Why Apple's design geniuses are obsessed with making 'inevitable' products"](https://www.businessinsider.in/retail/Why-Apples-design-geniuses-are-obsessed-with-making-inevitable-products/articleshow/46280591.cms).
- Ryo Lu, "Closer to the material," Cursor Compile 26
  ([video](https://www.youtube.com/watch?v=az6OEZV8iHw)); quotes from third-party caption notes
  in [Lessons from Ryo Lu](https://www.antoinebuteau.com/lessons-from-ryo-liu-of-cursor.md), so
  treat them as close paraphrase. Also the
  [a16z episode](https://a16z.com/podcast/ryo-lu-cursor-ai-turns-designers-to-developers/) on
  designing concepts instead of buttons.
- Cooper and Grant's design call, December 3, 2026: feature filter, nothing required, swipe
  cards, tactile feedback.
