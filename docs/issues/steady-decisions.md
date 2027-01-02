# Steady decisions, badges and alerts

Requested by Cooper on Jan 2, 2027: “Many times it'll look like you have several decisions left, and then
you do one and then they all disappear. Sometimes … they'll come back a few seconds later. … I want to
make this experience really beautiful and animated really well and super like expressive and easy. Also,
when there are outstanding decisions, the apps should have notification badges. Also make sure that each
of the apps actually delivers notifications where it makes sense and that they're super customizable.”

The rules are in [decisions](../design/decisions.md#answering).

## Why they vanished

- Mail gave its stack one card at a time, so the stack was empty until the next read came back.
- Every answer waited for its page to read nearly everything again before the next card could be used.
- New senders arrived two at a time. A third one had to be fetched after every answer.
- One failed read counted as “nothing to ask”: of Mail's replies, or of Tasks and Calendar on Today.
- “1 of 4” counted cards, not what was left, and some counts still held answered cards.

## Decisions

- [x] Answers leave at once and are saved in order behind the next card.
- [x] An answer that wasn't saved comes back, and says where it is.
- [x] The stack says what is left and holds its height.
- [x] The last answer has an ending. Reduce Motion skips it.
- [x] Failed reads keep the known questions. Up to 20 new senders arrive at once.
- [x] Moved over: Today, Mail, Finances, Tasks, Calendar, Notes, Memory, Devices, week plans.
- [ ] See it on the iPhone and in the installed Mac app once a build ships.

## Badges and alerts

- [ ] The icon counts open decisions, per app.
- [ ] Each app can say that decisions wait, with a setting for each kind.

## Evidence

- `decision-stack.test.tsx`: answering while a save runs, a save that fails behind another card, the
  second tap, the count, the ending.
- `steady-glance.test.ts`: a failed workspace keeps its questions.
- `upkeep.integration.test.ts`: the senders that wait after the first.
- The running app in Chromium at phone size, frame by frame: Finances, and three new senders in Mail with
  slow saves and with one that failed.
