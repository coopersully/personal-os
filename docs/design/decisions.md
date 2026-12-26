# Decisions

How nohmi asks a yes or no. Cooper approved this look on December 25, 2026
([mockups](https://claude.ai/artifact/XZZJWThryxJhMBDJowaZh3)). Every workspace uses the same card, so
a question from Finances and one from Mail differ only in their color, picture and words.

## Before you add a question

Ask these in order. The first no means it isn't a decision card.

1. Can two short answers settle it? Otherwise it is a form or a question on its own page.
2. Does it wait for the person? Something that broke is an [alert](feedback.md), under the stack.
3. Can one sentence ask it, with the suggested answer in it? “File it under Dining?”, never “Review”.
4. Can a small picture show what it is about? Reuse one from `decision-pictures.tsx` first.

## Where they show

- One stack, never a list, at the top of the workspace's main page. The section is called
  **Decisions** everywhere. With nothing to ask, there is no section and no title.
- Mail asks on its own Decisions page, titled by the count (“3 decisions”), with **You decided** under
  the stack. New senders are asked about there, not in the inbox.
- Today shows every workspace's questions in one stack. Setup and other asks join that stack; nothing
  is asked above it.
- On iPhone, Tasks and Calendar ask at the top of To-do and Today. In the browser and on the Mac, Tasks
  asks under Browse. A time an agent proposes for a task or an event is asked on nohmi's Today and in
  Reviews.
- What couldn't be loaded is an alert under the stack, never an all-clear. “All decided” shows only once
  everything was read and nothing was left for later.
- When a page has several owners, the question being read stays in front until it is answered
  (`useFrontOwner`), whatever arrives behind it.

## The card

| Part | Rule |
| --- | --- |
| Size | At least 300 points tall, so the buttons stay in place from card to card. Larger text makes it taller. It never scrolls inside itself. |
| Top line | The workspace's filled mark and name, “1 of 3”, and “…” for anything beyond the two answers. |
| Picture | One white strip with the thing itself: the letter, the amount, the day, the week. Tapping it shows the rest. |
| Words | One question, then one reason. |
| Buttons | Two, of equal size. The plain answer is on the left and the main one on the right, in the workspace's color. One or two words each. |
| Behind it | Up to two edges, each in the color of the question that comes next. No extra borders and no colored left edge. |
| Swipe | Right is the right button and left is the left one. The button's words show as the card moves. A card whose answers open something first takes no swipe. |

A reply names everyone it goes to, on the card and while it waits to leave.

After an answer the next card comes forward ([motion](loading-and-motion.md)), VoiceOver moves to its
question, and Undo shows wherever the answer can be reversed. A card that leaves before its answer is
saved still says what happened. While the next question loads, its place on the page stays.

## In code

- Build a `StackDecision`, or an `OwnDecision` that carries its own answer, and give it to
  `DecisionStack`. Never draw another card.
- `quiet`: the owner reports the result itself. `still`: both answers open something first.
- `behind`: questions another owner asks next, so the count and the edges are right.
- A pushed iPhone page with a stack spreads `sideSwipes` into its screen options. Otherwise iOS takes the
  swipe to the right as a swipe back.
- Keep the stack mounted while it is empty, or the last answer loses its Undo.
- A picture is never the only place something is said. `detail` says it to VoiceOver.

## Left as they are

- Finances chat keeps “Needs your input”: those answers are typed.
- Settings, Agents: reviews there finish on the web, so they stay rows with a link.
- Older week plans stay a list, because they are a record and ask nothing.
