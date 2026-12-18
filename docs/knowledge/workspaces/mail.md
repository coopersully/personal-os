# Mail

Mail set the pattern every workspace follows (Dec 5, PR 440): onboarding, a smart app that needs
no agent, and agent features hidden until you add one. Cooper likes the flow but not yet the UX.

## Purpose

Three jobs of email and four visibility questions (research doc, Dec 5): what needs me, what am I
waiting on, what was handled without me, and is it current.

## Decided (Dec 6, "yes to all")

1. "Needs you" is learned from what the person replies to or ignores; the profile is only a start.
2. Setup connects the agent first, then confirms on real mail, before preferences.
3. Quiet / Balanced / Proactive becomes one question: "how often may nohmi interrupt?"
4. With no agent, Mail sorts by plain rules: screen senders, file receipts and newsletters, track
   waiting-on.
5. A yes/no screening card for new senders.
6. A daily "handled for you" recap with Undo.
7. The starter-lists screen is removed; all three lists are on by default.
8. Say "add an agent" everywhere; retire "inbox upkeep", "host" and "Manage Mail" on screen.
9. Learn single-sender habits silently; ask yes/no only for broader rules.
10. This pattern is the template for every workspace.

Providers (Dec 5): generic IMAP, then Outlook.

Widgets and Siri (Dec 7, all twelve as recommended): a names-first "Needs you" widget; no
unread-count widget; lock screen shows names only unless subjects are turned on; "New sender"
Yes/No on the widget; a "handled today" footer; Siri saves drafts only and never sends; two phrases,
"What needs me?" and "Draft a reply to…"; a Focus filter changes the interrupt setting; no
Spotlight indexing of mail for now; no "Watch this thread" Live Activity for now; Swift shared
with the Mac; a Mac menu bar item later.

## Assumed thresholds (not confirmed by Cooper)

2 replies means "needs you", 5 ignored means it doesn't, 3 senders before a domain suggestion,
3-day waiting-on, a new sender is a first message in 14 days, recap in-app only.

## Built

- Onboarding redesign, rule sorting, screening, recap and learning (PRs 474 to 480).
- Mail ingest event (452) and generic IMAP (454).
- Mail glance, Mac "Needs you" widget, shared iPhone widget target, New sender Yes/No, Waiting-on
  widget, "Draft a reply to…", Focus filter and Shortcuts actions (497, 498, 500, 506, 514, 523).
- Mail on the shared agent channel and "answered by" labels (615, 630).

## Still open

- Outlook is blocked until a Microsoft Entra app registration exists.
- Turn on mail push in production; live check against Fastmail and Yahoo.
- Not tested on a real iPhone; the App Intents extension needs its own App ID before a device
  build.
- Not built: Mac widget read-path token fingerprint, Mac menu bar item, Control Center controls,
  Mac Focus filter, per-notification "can't wait" signal.
- Mail ingest trusts a forged later `dmarc=pass`; fix before Finances relies on bank alert emails.
