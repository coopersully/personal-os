# Setup — page specification

Approved by Cooper on December 30, 2026 ([design](https://claude.ai/artifact/SRrfHxzdyq85r427oD2Tan)).
Setup is one Expo scene on iPhone, in the browser and on the Mac: `apps/mobile/src/features/onboarding`.

## User job

**Have nohmi working for me by the end, without studying it first.**

Everything nohmi needs by default is asked here: an account, a phone number, what to look after, what
to bring in, what the phone must allow, when the day starts and which agent helps. Each page asks one
thing. Power users open a row to go further, and nobody else has to see it.

## The scene

- A graphite header on top, a light sheet below. The header says the question and shows its answer; the
  sheet holds what can be touched. The sheet moves to make room, and nothing is ever a new screen.
- The header is made of nohmi's own things: the italic n, the workspace marks and the four workspace
  headers in their own colors. No scenery and no illustration that isn't in the app.
- **Workspaces** shows the four headers stacked as they look in the app. Unchecking one folds its header
  away, and what is left takes the room.
- Bars beside the n count the steps. The first page has none.
- The primary button is at the bottom right, with the way to put it off on its left and Back furthest left.
- Movement uses `motion.scene` and slows into place. Nothing pops, bounces or overshoots. A tap finishes
  it, and Reduce Motion shows the end state.
- On a short or narrow phone the header shrinks and the drawings go before any words do. The sheet scrolls.

## The questions

| | Page | Asked of | Can be put off |
| --- | --- | --- | --- |
| 1 | **Welcome**, with the way to sign in | iPhone, signed out | |
| 2 | **Got your invite?** An invitation link fills it in on the web | New people | No |
| 3 | **What should nohmi call you?** | New people | Skip |
| 4 | **How do you want to sign in?** Email and password | New people | No |
| 5 | **Type the code we sent.** It goes on by itself at the sixth digit | Until the email is confirmed | Later |
| 6 | **Want to answer by text?** Phone number and consent | Where texting is available and off | Skip |
| 7 | **What should nohmi look after?** | Accounts that may open every workspace | |
| 8 | **Bring your things in.** Google, iCloud, Reminders on this iPhone, a bank | The workspaces that were kept | Yes, with Continue |
| 9 | **Hear only what needs you.** Then Apple's question | iPhone, until iOS has asked | After Apple's question |
| 10 | **Put your weather on Today.** Then Apple's question, or a typed city | iPhone, until iOS has asked | After Apple's question |
| 11 | **When does your day start?** Briefing time and check-ins | iPhone, with alerts allowed | |
| 12 | **Have your own Claude or Codex?** | Accounts with every workspace | Not now |
| 13 | **You're set up** | Everyone | |

`flow.ts` decides which are asked. A page that has nothing to ask is left out, and the bars don't count it.

## Rules

- **Apple's permission pages have one button.** A page that comes before an iOS question never offers a
  way around it, a way back or a way out. If the person says no, the page offers the other way: a city
  instead of location, and how to turn alerts on later.
- **Imports load while the person goes on.** Reminders are copied once, by their own identifier, so doing
  it again never doubles a to-do. A reminder changed in nohmi since is left alone.
- **Consent for texts is its own switch**, off until it is turned on, with the words the public
  [SMS terms](../../../apps/web/content/public/sms.html) quote. Change both together.
- iCloud asks for an app-specific password and says where to make one. It never suggests or reuses the
  nohmi password.
- Google asks for Mail and Calendar only as far as those workspaces were kept.
- A connection needs a confirmed email. Until then the import page offers the code again.
- Problems show beside the field or above the button. A connection that finished somewhere else is a toast.

## Entry, exit and what is saved

- A new account goes straight on from sign-up. On iPhone setup opens once, before the permissions page;
  someone who already used nohmi only sees the permissions page.
- In the browser and on the Mac an unfinished account always opens `/setup`, at the question it reached.
- Answers are saved in order while the person goes on. An answer that failed to save goes with the next,
  and finishing sends the choice again if the last one never arrived.
- iPhone opens Today at once and finishes saving at the next launch if it was offline. The browser waits
  for the account to say setup is over, because its own gate would send the person back.
- An account limited to some workspaces isn't asked about the others, the briefing or an agent, and ends
  in a workspace it may open.
- **Settings → Setup → View setup experience** replays it at `/setup?replay=1`. A replay can be closed,
  saves only the workspaces, and remembers its place in this tab for a Google return.
- Google returns to `/setup` in the browser. On the Mac and iPhone the system browser asks, and nohmi
  finishes the connection.
- A workspace installed as its own iPhone app only signs in. Setup belongs to the main app.
- The workspace tour is not part of setup. It stays in Settings → Tour nohmi.

## Accessibility

- Each page's title takes focus when it opens. The bars are a progress bar with a spoken step and total.
- Workspaces are checkboxes and hosts are radio buttons, each with its words. Drawings are hidden from
  assistive technology.
- At the largest text sizes the sheet scrolls.

## Verification

- `apps/mobile/src/features/onboarding/*.test.*` covers the questions, sign-up, every page and saving.
- `apps/mobile/src/features/shell/account-setup.test.tsx` covers the browser and the Mac.
- `e2e/expo-account-journeys.spec.ts` makes an account and finishes setup in a real browser.
- On a phone: the system permission questions, Reminders and code autofill need an iPhone build.
