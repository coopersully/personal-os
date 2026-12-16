# Design research

- Status: Reference reading, started December 10, 2026
- Audience: Anyone, person or agent, who designs, specifies or reviews a nohmi workspace or
  feature
- Relationship: These essays explain where nohmi's [design principles](../principles.md) come
  from and push them further. They are not a product contract. The
  [foundations](../foundations.md), [principles](../principles.md), [system](../system.md) and
  page specifications decide what ships; the
  [implementation log](../../product/implementation-log.md) says what has shipped.

## Why this folder exists

nohmi's UX rule is to rethink each workspace's purpose from the ground up instead of copying a
nicer version of an existing app. That takes a shared vocabulary for what "simple," "calm" and
"fundamental" actually mean. Each essay here takes one body of work, argues one thesis about
what it means for nohmi, and ends with rules a nohmi designer can apply on a real screen.

## Essays

Each essay explores its sources, outlines the argument, then commits to one thesis and works it
through to concrete nohmi rules.

| # | Essay | Sources | The question it answers for nohmi | State |
| --- | --- | --- | --- | --- |
| 1 | [Inevitability and care](inevitability-and-care.md) | Jony Ive | Why does care in the seams decide whether a person will delegate to nohmi? | Written |
| 2 | [Concepts, not features](concepts-not-features.md) | Ryo Lu (Notion, Cursor) | How do four workspaces stay one product instead of four apps? | Written |
| 3 | [Less, but better](less-but-better.md) | Dieter Rams | What does each of Rams' ten principles demand of a nohmi screen? | Written |
| 4 | [Calm technology](calm-technology.md) | Mark Weiser, John Seely Brown, Amber Case | When should nohmi take the center of attention, and when should it stay at the edge? | Written |
| 5 | [Reducing to fundamentals](reducing-to-fundamentals.md) | Clayton Christensen (jobs to be done), Larry Tesler (conserved complexity) | How do we find what a workspace is for, and who should carry its complexity? | Written |
| 6 | [Designing with agents in the loop](agents-in-the-loop.md) | Eric Horvitz; Parasuraman, Sheridan and Wickens; Ryo Lu | How much should an agent do on its own, and how does the person stay in charge? | Written |
| 7 | [The design of everyday things](design-of-everyday-things.md) | Don Norman | How do signifiers, feedback and mapping hold up on native iPhone and Mac? | Written |
| 8 | [Platform-native calm](platform-native-calm.md) | Apple Human Interface Guidelines | Why should nohmi feel like it belongs on the device? | Written |
| 9 | [Emptiness and attention](emptiness-and-attention.md) | Kenya Hara, Herbert Simon | Why are quiet states and empty space part of the product, not leftovers? | Written |

## How to use these essays

- Read the essay that matches the decision in front of you, then go back to the
  [inevitability test](../principles.md#the-inevitability-test).
- Cite an essay in a page specification or pull request when it settled a choice, for example
  "Offer Undo only for messages the app can restore. Check an uncertain send without sending again."
- When an essay and a canonical document disagree, the canonical document wins and the
  disagreement is raised, the same as [principles](../principles.md) and foundations.

## Writing an essay

Keep the same shape so the folder stays easy to scan:

1. **Thesis.** One paragraph that takes a position. "Calm is good" is not a thesis; "in a product
   that acts for you, care is the trust interface" is.
2. **Outline.** The steps of the argument, as a short numbered list.
3. **The argument.** The sources' claims, quoted only where the quote is verified, paraphrased
   otherwise and labeled as such, each tied to a real nohmi screen, record or decision.
4. **What nohmi should do differently.** Concrete rules. "Today's verdict is one line" beats
   "keep it simple."
5. **Where the idea breaks.** The limits and counterarguments, honestly.
6. **Sources.** Primary sources first, secondary write-ups second.
