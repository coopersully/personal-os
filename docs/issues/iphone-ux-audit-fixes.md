# iPhone UX audit fixes

The December 22 audit of the running iPhone app found behavior that is broken rather than debatable.
This list tracks those repairs. Design proposals from the audit stay with Cooper and are not here.

## Repairs

- [x] Agent chat's decision cards open. `Collapsible` measured a plain child of a zero-height region,
  which native layout reports as zero, so a region that started closed could never open. It now
  measures scroll content, which is laid out in full.
- [x] Agent chat and Mail decisions stay above the keyboard. The page now counts the header above it
  and follows rotation, and an open decision gives way to the message box in landscape. It moves on
  the keyboard's own curve, because React Native's keyboard layout animation is linear on iOS.
- [x] Today names where its unlisted rows are ("3 more in Mail") and opens that workspace. The glance
  gained an optional `more` list; older servers still show the plain total.
- [ ] Habits failed with a server error on a local copy during the audit. Recheck after PR 728 lands.
- [ ] In landscape, the Dynamic Island covers the start of agent chat's message box.

## Acceptance

- [x] Focused tests cover the measured height, the header offset, the workspace rows and the counts.
- [x] In the iPhone simulator with the keyboard open, rotating to landscape and back keeps the message
  box visible, with a decision open and while the keyboard is still opening.
- [x] In the iPhone simulator, the message box moves with the keyboard, opening and closing. In agent
  chat the worst lag fell from 155 to 34 points opening, and from 177 to 30 points closing.
- [x] In the iPhone simulator, the chat's message box stays visible while typing, the "items need your
  decision" line opens a card with working buttons, and each "more in" row opens its workspace.
