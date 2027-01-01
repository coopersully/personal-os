# Store listing and descriptions

The words and pictures used wherever nohmi is listed: the App Store, TestFlight, GitHub, agent
directories and posts. Copy from here so every place says the same thing. Describe only what is
shipped, in the words of the [glossary](../product/glossary.md) and the voice of the
[brand kit](brand-kit.md#voice).

## App Store

App record `6831315999`, bundle `app.personal-os.mobile`.

### Name

```text
nohmi
```

### Subtitle

```text
Mail, tasks, calendar, money
```

### Promotional text

```text
Your mail, tasks, calendar, notes and money in one place. Use it by hand, or let the AI app you already have keep it tidy. It asks when something needs you.
```

### Keywords

```text
email,inbox,planner,todo,reminders,budget,bills,spending,habits,goals,notes,agenda,assistant,agent
```

### Description

```text
nohmi keeps your mail, tasks, calendar, notes and money in one place, and asks you only when something needs you.

Each part works by hand, like any good app. If you already use an AI app, you can connect it and let it do the upkeep: sorting mail, categorizing charges, finding time for what you planned. nohmi has no AI of its own.

TODAY
Your day in one sentence, then mail that needs a reply, a few tasks and what is next. If an account hasn't updated, Today says which one.

DECISIONS
When something needs you, it arrives as one question with the suggested answer filled in. "Is this $19.99 charge a subscription?" Most answers can be undone.

MAIL
Gmail, iCloud and other IMAP inboxes together. Mail that needs a reply comes first. Receipts and newsletters are filed, and the recap lists what was filed, with Undo. New senders wait for one yes or no.

CALENDAR
Google and iCloud calendars on one page, by day, week or month. The same event on two calendars shows once. See clashes and the time you have free.

TASKS
Tasks, lists, projects, habits and goals. Give a task the day it is due and the day you plan to do it. Unfinished tasks roll over quietly. There are no streak warnings.

FINANCES
What you can spend until payday, after bills. Spending leaves out transfers between your own accounts and subtracts refunds. You sign in to your bank through Plaid. nohmi never sees your bank login and can't move money.

NOTES
Pages you can shape as you write. A task or an event on a page is the real one, so checking it off there checks it off everywhere.

WIDGETS AND SIRI
Put your day, mail, next event, tasks or money on the Home Screen or Lock Screen. Ask "What's next in nohmi?" Amounts stay hidden when your iPhone is locked, unless you turn them on.

YOU DECIDE WHAT AN AGENT CAN DO
Connect Claude, ChatGPT, Codex or another app that supports MCP. For each part of nohmi choose Off, Read or Change. Sending email asks you first unless you allow it. Activity lists what each agent changed, with Undo where a change can be undone. What an agent reads is handled by the AI app you connected, under its own terms.

YOUR DATA
No ads. Your personal information is not sold. Delete your account and its data in Settings. The code is open source under the AGPL, so anyone can read what it does.

nohmi is for adults 18 and over. New accounts need an invite code.

Privacy: https://nohmi.xyz/privacy/
Terms: https://nohmi.xyz/terms/
Guide: https://nohmi.xyz/docs/
```

### The rest of the form

| Field | Answer |
| --- | --- |
| Primary category | Productivity |
| Secondary category | Finance |
| Age rating | Raise it to 18+, because the [privacy policy](https://nohmi.xyz/privacy/) says nohmi is for adults |
| Support URL | `https://nohmi.xyz/support/` |
| Marketing URL | `https://nohmi.xyz/` |
| Privacy policy URL | `https://nohmi.xyz/privacy/` |
| Copyright | `2026 John Cooper Sullivan` |
| Price | Free, no in-app purchases |

### Notes for the reviewer

Put the demo sign-in in Apple's own sign-in fields, never in this file.

```text
nohmi needs an account, and new accounts need an invite code. Please use the demo account in the sign-in fields. Its mail, events, tasks and transactions are invented.

Sending or archiving a sample email shows an error, because no real mailbox is connected to the demo account. Everything else can be used.

nohmi contains no AI model. A person can connect an AI app they already use. They sign in to nohmi, see which areas the app asks for and choose Off, Read or Change for each before anything is shared. They can disconnect it at any time under Agents.

Bank accounts connect through Plaid and are read only. nohmi cannot move money.

To delete an account: Settings, Security, Delete account.
```

### TestFlight

```text
nohmi keeps your mail, tasks, calendar, notes and money in one place, and asks you only when something needs you.

To start, sign in and connect one workspace. Pick the one that weighs on you most.

What helps most: tell us when a page is blank or slow, when a number in Finances is wrong, and when nohmi asks you something it should have known. Take a screenshot to send it with your note. Please cover anything private first.
```

## Everywhere else

| Place | Words |
| --- | --- |
| Line | a little less to keep in your head. |
| One sentence | nohmi keeps your mail, tasks, calendar, notes and money in one place, and asks you only when something needs you. |
| GitHub description | Mail, tasks, calendar, notes and money in one place, for you and the AI agents you choose. Open source (AGPL), MCP built in. |
| GitHub topics | `mcp` `mcp-server` `personal-finance` `email-client` `calendar` `tasks` `expo` `self-hosted` |
| Agent directory, name | nohmi |
| Agent directory, short | Your own mail, tasks, calendar, notes and money, with the access you choose. |

### Fifty words

```text
nohmi keeps your mail, tasks, calendar, notes and money in one place, and asks you only when something needs you. It works by hand with no AI. If you connect an agent, you choose Off, Read or Change for each part, and every change it makes is listed.
```

### For an agent directory

```text
nohmi holds a person's mail, tasks, calendar, notes and money in one place and serves them to an agent over MCP. The agent works on the same records the person sees. The person chooses Off, Read or Change for each workspace. Sending email and other large steps wait for their yes unless they allowed otherwise. Changes are recorded under the agent's name, with Undo where a change can be undone.

Address: https://mcp.nohmi.xyz/mcp (Streamable HTTP, OAuth)
```

### For a technical reader

```text
nohmi is one database of your mail, tasks, calendar, notes and money with two front ends: an app for you and an MCP server for your agents. Both read and change the same records under the same rules.

It has no model. You connect the AI app you already pay for and give it Off, Read or Change for each workspace. Anything it can't settle becomes one yes or no question, with the suggested answer filled in. What it changed is listed under its name, with Undo where a change can be undone.

The iPhone, Mac and web apps share one Expo codebase. The code is open source under the AGPL, and you can run it yourself.
```

## Pictures

`design-assets/store/` holds the raw captures, the words on each frame (`frames.mjs`) and the script
that draws them. After the app's look changes, replace `raw/` and run
`node design-assets/store/render.mjs`.

- Capture from a fresh build on the iPhone with the 6.9-inch screen, signed in as the invented sample
  person. Never use a real account.
- The App Store takes up to ten, without transparency. Its
  [size list](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
  asks for the 6.3-inch iPhone and also takes the 6.9-inch one, so the script draws both.
- Warm paper, the Baskervville italic for the headline and Geist for the line, as on the
  [page](brand-kit.md#the-direction-calm-in-the-product-warm-on-the-page).
- A headline says one thing the screen under it shows. No prices, rankings or other companies' names:
  [guideline 2.3](https://developer.apple.com/app-store/review/guidelines/) forbids them in
  screenshots and subtitles.
- The other app icons, noMail and its siblings never appear. They are not in the store.

## Before submitting

- Apple's guideline 2.2 sends betas to TestFlight, so submit to the store once nohmi leaves alpha.
- Answer the privacy questions again against the
  [mobile guide](../../apps/mobile/README.md#testflight), including what Plaid collects.
- Google's rule for AI tools starts February 1, 2027. If
  [agent access to Google mail and events](../issues/google-agent-access.md) is switched off, change
  the Mail, Calendar and agent paragraphs here on the same day.
