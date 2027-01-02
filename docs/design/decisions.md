# Decisions

How nohmi asks a yes or no. Cooper approved this look on December 25, 2026
([mockups](https://claude.ai/artifact/XZZJWThryxJhMBDJowaZh3)). Every workspace uses the same card, so
a question from Finances and one from Mail differ only in their color, picture and words. On December
30 Cooper asked for cards that say what an answer does, and for the next card to be in sight already.

## Before you add a question

Ask these in order. The first no means it isn't a decision card.

1. Can two short answers settle it? Otherwise it is a form or a question on its own page.
2. Does it wait for the person? Something that broke is an [alert](feedback.md), under the stack. Only a
   [broken connection](feedback.md#when-a-connection-breaks) goes above it.
3. Can one sentence ask it, with the suggested answer in it? “File it under Dining?”, never “Review”.
4. Can a small picture show what it is about? Reuse one from `decision-pictures.tsx` first.
5. Can the person answer it? A question about record ids or a fresh read is the agent's
   (`personCanAnswerFinanceQuestion`). It never becomes a card, a count or a notification.

## Words

A person who reads only the two buttons knows what each one does.

- **Buttons name the result**, never Yes, No, Accept or Drop: “Remove task” and “Keep task”, “Move to
  Jan 3” and “Keep its date”, “File it” and “Leave as is”, “Set $500” and “Keep $400”.
- **The question says what changes and where**: “Remove “Renew passport” from your tasks?”.
- **`effect`** is one line under the reason. Add it when an answer reaches further than the question
  says, or the plain answer could be read as doing something: “The task stays either way. Only its due
  date changes.” Leave it out when the buttons already say it.
- **`destructive`** makes the main button red. Use it when the answer removes something.
- **The toast says what happened in the same words**: “Task removed”, “Filed under Groceries”.
- `noLabel: null` leaves one button, for a card with one answer. Never a disabled second one.
- No tool names, field names or ids. An agent's reason that has them is left out.

## Where they show

- One stack, never a list, at the top of the workspace's main page. The section is called
  **Decisions** everywhere. With nothing to ask, there is no section and no title.
- Mail asks at the top of Overview, its first page, with the mail that needs something under the stack and
  **You decided** last. New senders are asked about there, not in the inbox. A link to one decision
  opens it on a page of its own.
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
| Top line | The workspace's filled mark and name, “3 left”, and “…” for anything beyond the two answers. |
| Picture | One white strip with the thing itself: the letter, the amount, the day, the week. Tapping it shows the rest. |
| Words | One question, then one reason. |
| Buttons | Two, of equal size. The plain answer is on the left and the main one on the right, in the workspace's color, or red when it removes something. Two to four words that name the result. |
| Behind it | The next question itself, drawn whole under the front card, so it is in sight as soon as the front one moves. It grows into place with the drag, takes no touches and is hidden from VoiceOver until it is in front. Up to two edges show below, in the colors of the questions that follow. No extra borders and no colored left edge. |
| Swipe | Every card swipes, with a finger, two fingers on a trackpad or a held mouse. Right is the right button and left is the left one. The card follows, tilts a little and shows the button's words. Let go past about a quarter of its width, or flick it, and it leaves that way. Let go sooner, or pull it back, and it settles in place without a bounce. A side with no answer barely gives. A card whose answers open something first settles back as that opens. |

Everything in the stack keeps the height of its tallest card (up to 360 points), so the buttons and the
page below hold still from one card to the next.

A reply names everyone it goes to, on the card and while it waits to leave.

## Answering

An answer never makes the person wait, and never makes a question they haven't seen disappear.

- **The card leaves at once** and the next one can be answered straight away. Answers are saved behind
  it, one after another, in the order they were given. A second tap within a quarter of a second was
  meant for the card before, so it answers nothing.
- **An answer that wasn't saved brings its card back.** It returns from the side it left on when nothing
  else is in front. Otherwise it waits right behind the card being read, and the toast says “It comes
  next”. Undo brings its card back to the front.
- **The count is what is left**: “3 left”, and nothing on the last one. It counts questions that are
  known to wait but weren't sent yet; those show a card's shape until they arrive.
- **After the last one** the same place says “That was the last one” for a second and then closes. Only an
  answer earns it. A question that a refresh takes away leaves without a word.
- **A read that failed changes nothing.** The questions already known stay until a read that worked says
  otherwise.

After an answer the next card is already there. It comes forward ([motion](loading-and-motion.md)) only
when it couldn't be shown under the last one. VoiceOver moves to its question, and Undo shows wherever
the answer can be reversed.

## In code

- Build a `StackDecision`, or an `OwnDecision` that carries its own answer, and give it to
  `DecisionStack`. Never draw another card.
- `quiet`: the owner reports the result itself. `still`: both answers open something first.
- A page that carries out its one answer itself, such as an invite, uses `SwipeCard`. Return the answer's
  promise from `onAnswer`, so a card that is still asked comes back. Never use `DecisionCard` directly.
- `useCardSwipe` owns the movement and `usePointerSwipe` adds the trackpad and mouse in a browser and the
  Mac app. A trackpad coasts after a throw; that rest is dropped, so one swipe never answers two cards. It
  also never says when the fingers lift, so a card resting past the point of answering answers.
  What follows that pause is dropped too.
- `behind`: questions another owner asks next, so the count and the edges are right. Give the first one
  its `face`, the same words and picture it will ask with, so it can be drawn under the last card.
- `yesLabel` and `noLabel` are required. There is no default to fall back on.
- A pushed iPhone page with a stack spreads `sideSwipes` into its screen options. Otherwise iOS takes the
  swipe to the right as a swipe back.
- Keep the stack mounted while it is empty, or the last answer loses its Undo and its ending. Draw the
  title around it with `frame`, which isn't called while there is nothing to show.
- `decide` settles when the server has answered. Don't wait for a refetch after an applied answer: start
  it and return. Count what waits with `onWaiting`, which already leaves out answered cards.
- An owner that hides answered questions itself does so in `onLeave` and shows them again in `onReturn`,
  never when the button is pressed: the card is still on its way out.
- `total`: how many wait when fewer were sent. Send several at a time, so the next is always there.
- A page with several stacks passes `finishes={false}` and says the ending itself with `useFinish`.
- A picture is never the only place something is said. `detail` says it to VoiceOver.

## On a widget

The Decisions widget counts what every stack asks (`GET /v1/decisions/open`) and shows the card in
front. A new kind of decision belongs in `apps/api/src/today/open-decisions-service.ts` too, or the
widget says "All decided" while one waits. The number on the app's icon comes from the same count, so it
can't differ from the widget. `DecisionStack` reports each answer; a page never sets the icon itself.

## Left as they are

- Finances chat keeps “Needs your input”: those answers are typed.
- Settings, Agents: reviews there finish on the web, so they stay rows with a link.
- Older week plans stay a list, because they are a record and ask nothing.
