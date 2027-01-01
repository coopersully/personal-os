# Why nohmi is different

Most apps ask for your attention so they can show you something. nohmi does the work first, then asks only for the part that is yours.

::screen today: The day in a sentence, one decision, and what needs you.

## It answers before you look

Every workspace opens on an answer, with the list underneath.

| Workspace | The question it answers |
| --- | --- |
| [Today](/docs/today/) | What needs me, and is everything else fine? |
| [Mail](/docs/mail/) | Who is waiting on me? |
| [Tasks](/docs/tasks/) | What is left today? |
| [Calendar](/docs/calendar/) | What is next, and when do I leave? |
| [Finances](/docs/finances/) | Am I okay? |
| [Notes](/docs/notes/) | Where did I write that? |

When nothing needs you, nohmi says so. When it can’t be sure because an account hasn’t updated, it says that too.

## One set of records

The email, the task it led to, the time you blocked and the bill it was about live in the same place. A note can hold the real task, and checking it off there checks it off everywhere. Nothing is copied from one app into another and left to go stale.

## It asks in yes or no

What needs you arrives as [one question at a time](/docs/decisions/), with a suggested answer and the record it is about. Most answers can be undone, so you can be quick.

## You bring the AI, or leave it out

nohmi has no model of its own. Each workspace works by hand, all day, with nothing connected. If you already use Claude, ChatGPT, Codex or another app that speaks MCP, connect it. It then works on the same records you see, with the access you choose.

::diagram fit

That has three effects:

- **You can change your mind.** Switch AI apps and your mail, tasks, money and [memory](/docs/memory/) stay where they are.
- **You decide what it sees.** Access is [Off, Read or Change](/docs/access/) for each workspace, and ends the moment you disconnect.
- **There is a record.** What an agent changed is listed under its name, with Undo where the change can be undone.

## It is built to be left alone

nohmi has no feed, no streaks to protect and no badge that counts everything new. Unfinished tasks roll over quietly. Newsletters are filed. Skipping a question costs nothing. The reasons are written down in the [manifesto](/manifesto/) and the [design research](/docs/#research).

## The code is open

nohmi is licensed under AGPL-3.0 and developed [in public](https://github.com/coopersully/personal-os). You can read exactly what it does with your data, or [run it yourself](/docs/self-hosting/).

## What it is not

- It is not a chat app. You can talk to each workspace’s agent, but the work does not depend on a conversation.
- It is not a bank. It reads balances and charges, and can’t move money.
- It is not where your mail lives. Gmail, iCloud or your provider keeps the original.
- It is not finished. nohmi is in alpha, and new accounts need an invite.
