# nohmi — Implementation Log

## 2027-01-02 — Progress for every workspace

- Tasks, Mail, Calendar, Finances and Notes each have a Progress page that compares the last weeks (months in Finances) with the
  person's own usual, with at most one suggestion. "How it’s going" shows all five at once.
- Agents read the same with `get_workspace_progress`. The coordinator looks once a week and raises at most
  one workspace, through that workspace's agent.
- No migration. See [Progress](progress.md) and the [checklist](../issues/workspace-progress.md).

## 2027-01-02 — Chat is a page in every workspace's bar

- Tasks, Mail, Finances and Calendar open their chat from the last place in the bar, with one frame: the same
  margins, message field and header. Finances' round Ask button is gone. nohmi's chat uses the same frame.
- See the [checklist](../issues/workspace-chats.md).

## 2027-01-01 — Public docs with a page for each subject

- nohmi.xyz/docs has 31 pages in place of one long guide: install and setup, each workspace, agents, the
  everyday parts, reference, and a technical spec (architecture, data, MCP, security, running it yourself).
- The pictures are captures of the app with the demo account. One search covers the docs, the essays and the
  policies, and opens with `/`. Links into the former guide reach the page that replaced the chapter.
- See the [checklist](../issues/public-docs.md).

## 2026-12-31 — noMail, noTasks, noCalendar, noFinances and noNotes

- The workspaces' own iPhone apps have names of their own and show their own notifications. All but noNotes,
  which has none, ask for permission themselves, and noMail, noTasks and noFinances have a switch. nohmi alerts for a workspace only when its app can't.
- Due tasks and reminders reach noTasks from the server. Migration `0306` records which app and iPhone a
  device is. See the [checklist](../issues/workspace-apps.md).

## 2026-12-31 — Pictures, import and upkeep in Notes

- Pages hold pictures and have covers. Migration `0303` adds `note_files`.
- A Notion export or a folder of Markdown can be imported on the Mac and in a browser.
- A Notes agent names, links and fills in pages at night with Undo, and asks before pages move or combine.
  Migration `0304` adds `note_upkeep`; `get_notes_upkeep` and `tidy_notes` are new for agents.
- Notes are in the search that covers every workspace, and on Today. See the
  [checklist](../issues/notes-power.md).

## 2026-12-31 — Calendar's day sits on one blue sky

- The drawing on Calendar's opening page no longer fades a pale daytime sky into the page's blue. The sun,
  the events and the hours are on the blue itself, as in the other workspaces. Event pages, the tour, setup
  and Your day use the same drawing. See the [checklist](../issues/calendar-header-sky-2026-12-31.md).

## 2026-12-31 — Collections in Notes have views

- A collection keeps several views, each a list, a table, a board, a shelf or a calendar with its own order
  and filters. Finding looks in titles, values and the words inside the pages.
- Values are changed in the table, and cards are dragged on the board with a mouse.
- Another page can show a collection in one of its views. See the [checklist](../issues/notes-power.md).

## 2026-12-31 — What is around a page in Notes

- A page shows what links to it with the sentence around the link, and which pages name it without one. One
  press links those words, with Undo. A small map draws what is one link away.
- On the Mac and in a browser two pages stand side by side, headings stand in the margin, and resting on a
  link shows how the page begins. See the [checklist](../issues/notes-power.md).

## 2026-12-31 — A page in Notes is one text on the Mac and in a browser

- Formatting shows as it is typed, and a selection crosses lines. Pasting keeps bold, links, lists and headings.
- A grip beside each line drags it, or opens its menu with **Turn into**. Escape selects whole lines, to move,
  copy, change or delete together.
- What is stored did not change. A line nobody touched is saved exactly as it was. iPhone keeps its own
  editor. See the [checklist](../issues/notes-power.md).

## 2026-12-31 — Notes by keyboard, today's page and templates

- On the Mac and in a browser ⌘K goes to any page or does anything the page's menu does, ⌘F finds words on
  the page and ⌘/ lists every shortcut.
- Typing `[[` links a page and `@` links anything in nohmi, also on iPhone. A page that is not there yet is
  made. An address pasted over selected words links them.
- Each day has a page that opens with its events and the tasks due then. It is hidden from agents until the
  person shows them one.
- Any page can be a template that others start from, or be duplicated. Agents can do both with `copyOf` and
  `template`. See the [checklist](../issues/notes-power.md).

## 2026-12-31 — Notes looks like a page

- A page has its icon above a large title, room between its parts, quotes in amber and thin lines instead of
  gray boxes. Links are ink with an amber underline, and tables keep their first column in place while they
  scroll in a browser.
- Notes opens on the page written last and the line it was left on, then every page by the day it changed.
  A collection is one row, placed by its newest page.
- Every page is in a tree that unfolds in place, beside the page on the Mac and in a browser and under Pages
  on iPhone. Agent chat stays closed beside a page until it is asked for.
- This device remembers folded sections. A new page left without a title or a word moves to Trash by itself. A
  page icon is one emoji or a nohmi icon, also when an agent picks it. See the
  [checklist](../issues/notes-power.md).

## 2026-12-31 — Settings open on your day

- Settings on iPhone starts with the day as a picture. Drag the sun for the morning briefing, the ends of Work
  for work hours and the moon for when quiet starts. Rows under it show the times and open each page.
- Mail, Finances and Tasks alerts switch with one tap, and workspaces are colored tiles. Notes is no longer
  listed there: it has no settings, and its row led nowhere.
- “All texts” is now “Texts and alerts”. Those rules always held alerts too. Web and Mac keep their layout. See
  the [checklist](../issues/visual-settings.md).

## 2026-12-31 — One design for every chat

- nohmi, Mail, Tasks, Calendar and Finances share one chat: the same bubbles in the workspace's color, one mark
  and name for each group, record pills, bars beside comparable amounts, one waiting line and one message field.
- Tasks and Calendar have a chat page, which only the server had before. “Agent chat” and the pane beside a page
  open the chat of the workspace the person is in; Today and Notes open nohmi's.
- A quiet chat suggests three questions. A tap writes one in the message field and never sends it. See the
  [checklist](../issues/workspace-chats.md).

## 2026-12-31 — Mail decisions offer a reminder, a task or an event

- When an email needs something other than a reply, its decision offers what would finish it: a reminder ahead
  of a deadline, a task, or an event at the email's time. A yes makes it, and Undo takes a reminder or task back.
- A decision without words to send no longer says “Finish this reply”. With nothing to offer, it asks whether
  the thing is done.
- Mail and Tasks no longer both ask about the same message. See the
  [checklist](../issues/mail-decision-offers.md).

## 2026-12-31 — Settings show what they do

- Mail, Calendar, Finances and Tasks settings draw a small picture above the choices it follows: swipes, row
  size, the Mac and web windows, the week, what counts as spending, the Spending page, a month's end and a
  task's row. Widgets and texts have one too. The paragraphs that described those choices are gone.
- Names say what a setting is for: “Row size”, “Open mail”, “Newsletters and ads”, “How it sorts mail” and
  “What it should know” replace list density, conversation layout, noise handling, triage preferences and
  workspace guidance.
- Row size and list width change Mail's real list. They had done nothing since the Expo app.
- Settings that still did nothing are no longer shown: snap to today, snap sensitivity, transaction view and
  grouping, manual transactions, and Spending's bubbles. Saved values are untouched. See the
  [checklist](../issues/visual-settings.md).

## 2026-12-31 — Mail opens on Overview

- Mail's Decisions and Sorted pages are one page called Overview. It comes first in the bar and is where Mail
  opens on iPhone, in the browser and on the Mac, which had no sorted page before.
- Decisions are at the top. Needs a reply, Waiting on, Account notices, Updates this week, Handled today and
  You decided follow. Each starts folded to its title and count, like “Handled for you” on Today, and the
  device remembers which ones are open.
- Inbox keeps its address, so notifications, widgets and saved links open what they did. See the
  [checklist](../issues/mail-overview.md).

## 2026-12-30 — A broken connection can't be missed

- When Google, Apple, a mail server or a bank stops letting nohmi in, or nohmi can't get through for half an
  hour, the iPhone gets a time-sensitive notification. Tapping it opens the repair.
- Mail, Calendar, Finances and Today show one large alert with what isn't arriving and since when. It stays
  until the connection works again, and the workspace switcher says the same.
- A short failure that nohmi gets past by itself no longer says that mail may be out of date. See the
  [checklist](../issues/connection-alerts.md).

## 2026-12-31 — Calendar works like a calendar

- On iPhone, Calendar has Day, Week and Month beside Next and Agenda. Swipe for the next one, pinch to zoom
  between them, tap or hold and drag an empty time to add an event, and hold an event to move it, with Undo.
- On the Mac and the web, clicking or dragging over an empty time opens a small box that only needs a title.
  An event's bottom edge changes its length, and the trackpad swipes between pages and pinches between views.
- A wide Day has a small month and the day's agenda beside the hours.
- Not yet: dragging an event to another day in Month. See the
  [checklist](../issues/calendar-real-calendar-2026-12-31.md).

## 2026-12-30 — Calendar's five views share one frame

- In the browser and on the Mac, Day, Agenda, Next, Week and Month keep the title, arrows, Today, New event
  and view switch in one place and fill the same width.
- Day and Week always draw all 24 hours and reach the bottom of the page, also on an empty day, while loading
  and with every calendar hidden. Month draws only its own weeks and no gray blocks.
- A line under the title always says what day today is and how far off the day on screen is. Today is blue in
  every view, and the day on screen is filled.
- On iPhone, Day runs to midnight, marks today and the chosen day differently, and has a Today button. See the
  [checklist](../issues/calendar-ux-pass-2026-12-30.md).

## 2026-12-30 — Workspaces as their own iPhone apps

- The iPhone build can be copied into separate Mail, Tasks, Calendar, Finances and Notes apps. Each has its
  own icon and app switcher card, opens on its workspace and shares nohmi's sign-in. Alerts, widgets and
  Siri stay with nohmi. They are for registered iPhones, not the App Store.
- A session ended on the server no longer erases a newer sign-in saved on the same iPhone. See the
  [checklist](../issues/workspace-apps.md).

## 2026-12-30 — Decisions that say what they do, and one row of Mail filters

- Every decision button names its result: “Remove task” or “Keep task”, “Move to Jan 3” or “Keep its date”,
  “File it” or “Leave as is”. A card that needs it has one more line saying what stays, and an answer that
  removes something is red. The toast says what happened in the same words.
- The next question is drawn whole under the one in front, so it is in sight as soon as the card moves.
- Finances asks a person only what a person can answer. Questions about record ids or a fresh read stay with
  the agent and leave the decisions, counts and notifications. An uncategorized charge comes with a suggested
  category, from what the person did with the same merchant, or offers a category to pick.
- Mail's All shows every conversation, also from screened-out senders and starred or waiting ones that
  were archived. Main is what the rules kept in front and Updates (was Filed) is the
  rest. Views and lists share one row of chips, and the folder and account pickers are gone: every connected
  inbox always shows. `list_mail` takes `rules: all`. See the [checklist](../issues/clear-decisions.md).

## 2026-12-30 — One setup, from the invitation to Today

- Making an account and setting nohmi up is one scene in the app's own look, on iPhone, in the browser
  and on the Mac. An account can now be made on iPhone.
- It asks for a name, email, phone, workspaces, imports, notifications, location, the briefing time and
  an agent. Unchecking a workspace folds its header away.
- The confirmation email carries a six-digit code beside its link. Open reminders can be copied from the
  iPhone's Reminders app once. Alerts and repeats don't come along.
- The first-launch tour and Today's setup questions are gone. The tour stays in Settings.
- No migration. Needs an API deploy and a new iPhone build. See the
  [checklist](../issues/onboarding-redesign.md).

## 2026-12-29 — Months in Finances

- Months shows what came in, went out and was kept in a usual month and in any of the last six, with
  spending by category, paychecks and how net worth changed. It opens from a card on Overview.
- A finished month is told in one sentence on Today and Overview for a week. A category that keeps passing
  its limit asks whether to raise it.
- Agents read the same numbers with `get_finance_months`.
- Automatic investments, several card payments of the same amount, a payment the bank sent twice and one
  linked to an old copy of a card no longer count as spending. A link to a transaction that is gone no
  longer keeps Spending or Months from opening. See the [checklist](../issues/finance-months.md).

## 2026-12-28 — Finance stops keeping questions nobody needs to answer

- When a person or an agent sorts a transaction, the question about what it was closes with it. Upkeep closes
  the ones left open before this change.
- The limit of 25 waiting upkeep questions now covers questions asked before the limit existed. Upkeep takes
  back the rest and asks again as answers free places. The transactions stay marked for review.
- Recent charges are asked about first, then older merchants once each. See the
  [checklist](../issues/finance-review-backlog.md).

## 2026-12-28 — Upkeep finishes when a payment is pending

- A pending payment on a checking account no longer fails Finance upkeep. The run finishes and names
  what the person can confirm: which payments their balance includes.
- A run closed over missing evidence says what is missing instead of telling an agent to start again on the
  same evidence. See the [checklist](../issues/finance-upkeep-missing-facts.md).

## 2026-12-25 — One card for every decision

- Every yes or no now uses the same card: the workspace's mark and color, a small picture of the thing, one
  question, one reason and two buttons that stay in place. It never scrolls inside itself. The rules are in
  [decisions](../design/decisions.md).
- Today asks everything in one stack, setup and finished Mail replies included. On iPhone, Tasks, Calendar
  and Finances each ask at the top of their main page. The section is called Decisions everywhere.
- Mail's Decisions page asks about replies, rules, single conversations and new senders under one count. New
  senders are no longer asked about in the inbox. A reply opens in a sheet to be read or changed, and Send
  waits ten seconds with Undo.
- Needs a new iPhone and Mac build. See the [checklist](../issues/decision-cards.md).

## 2026-12-25 — iCloud Drive through the person's Mac

- With file names turned on, one of the person's Macs lists iCloud Drive every 6 hours. macOS asks on
  that Mac first. nohmi downloads and opens no file.
- Agents can move, rename and trash iCloud files under the account's Off, Read or Change. The Mac acts
  only on a file that is still the same, never replaces one, and undoes from where it landed.
- Changes wait up to a week for a sleeping Mac. Details and evidence:
  [checklist](../issues/cloud-storage.md).

## 2026-12-28 — Fixes from testing the web app by hand

- Lists, bars and menus around a page ask before unsaved edits are lost. Drafts open on their own page or
  beside the list. Mail's Decisions tab opens Decisions.
- Pausing and resuming a bill keeps its confirmed dates, so the amount left until payday stays. Approving a
  budget sets that month's category limits.
- A profile has one name field. See the [checklist](../issues/app-test-2026-12-27.md).
- About 65 smaller fixes from the same test. In a wide browser window, sheets are a panel in the middle and
  menus open beside their value; notices show above them. Dates in another year say the year.

## 2026-12-25 — Notes, a fifth workspace

- Write pages made of blocks, with Markdown marks or `/`. Put pages inside pages, or turn a set of them into
  a collection shown as a list, table or board.
- Any line can be a real task, project, goal, event, email or account. Those records list the pages about
  them, except accounts, and start a new one with **Add note**.
- Paste or copy Markdown and HTML. HTML, CSS, JavaScript and TypeScript run when you press **Run**; the Mac app
  opens the browser for scripts.
- Unsent words stay on the device, edits from two devices join, and each page keeps its history.
- Agents read and write pages with `notes:read` and `notes:write`, and never see a page hidden from them.
- Needs a new iPhone build. See the [checklist](../issues/notes-workspace.md).

## 2026-12-26 — The codebase by area

- The old web interface is gone. `apps/web` keeps the site, downloads, the Mac app's own Settings and the
  detailed Finance tools.
- The API, its routes and the database schema each have a folder per area, and the Finance service is 22
  parts instead of one file. Nothing a person sees changes.
- Migration 0297 indexes 13 references, so clearing old email is quicker. See the
  [checklist](../issues/codebase-cleanup.md).

## 2026-12-26 — Connections finish where they started

- Connecting Google, Dropbox or X finishes in the account that started it. After approving, a browser that is
  not signed in offers **Open nohmi** or **Sign in here**; a signed-in one finishes by itself.
- When two people block each other, each block lasts until its owner lifts it (migration 0298). See the
  [checklist](../issues/account-security.md).

## 2026-12-25 — Toasts you can read on iPhone

- Toasts on iPhone show their words again, in one pill beside the round button. They had come out as a
  narrow, tall shape with no room for the words. The fix is in the app, so it needs a new iPhone build. See
  the [checklist](../issues/toast-redesign.md).
- A toast leaves as soon as its button is used, sits level with the round button above the dock, and has more
  room around longer words. Checked in an iPhone simulator.

## 2026-12-25 — Cloud storage: iCloud, Google and Dropbox in one place

- **Settings, Cloud storage** shows how full each account is, when it fills up at the current pace and
  what it costs. A Mac linked under Devices reads iCloud, because Apple has no way in for other apps.
- One yes or no appears there and in Today when Google's trash would make room or a paid Dropbox sits
  unused.
- With file names turned on, one search covers every account. Agents can read or tidy Dropbox files as far
  as the person allows. Anything for the trash asks first, and every change can be undone for 30 days.
- Dropbox and Google each need one registration step before they can be linked in production. See the
  [checklist](../issues/cloud-storage.md).

## 2026-12-25 — Devices: your own computers

- **Settings, Devices** shows each computer the person adds: whether it is on, how full it is and when it
  fills up, how hard it works, and whether updates and backups are fine. It is on iPhone, Mac and web.
  What fills the disk, clearing and backups come from Macs only.
- When storage runs low, one yes or no appears in Devices and Today, with the exact files behind it.
- nohmi can wake a sleeping computer through another one at home, restart it, and restart itself.
- Each connected app is Off, Look or Run on each computer, and starts at Off. A restart or a clear an app
  asks for waits for the person.
- A check outside nohmi opens an issue when nohmi stops answering, and closes it when it is back.
- **Account and devices** in Settings is now **Account and sign-ins**. See the
  [checklist](../issues/devices.md). No reporter is installed yet, and the iPhone pages need a new build.

## 2026-12-25 — Calendar's agenda is a timeline, and it knows about lunch

- Agenda, and the rest of today on Next, read top to bottom: a time, a dot in the calendar's color, what
  happens and how long. Today marks now, folds what is over and says what is free.
- All-day events are chips above the timeline, with "day 6 of 8" when they last longer.
- A meal on the calendar counts as that meal and as a break. An event named Work no longer fills the day.
- Repeating iCloud and nohmi events show on every day they happen, and Notion Calendar's "Busy" copies
  fold again. See the [checklist](../issues/calendar-agenda-timeline.md).

## 2026-12-25 — A switch that closes Google mail and events to agents

- `GOOGLE_AGENT_ACCESS_WITHHELD` closes Mail, Calendar and Activity to agents on accounts where Google
  supplies Mail or Calendar. It is off, so nothing changes until an operator sets it. See the
  [checklist](../issues/google-agent-access.md).

## 2026-12-25 — The iPhone's workspaces are no longer blank

- The iPhone's workspaces never told the tabs which pages to draw, so Today, Tasks, Mail, Finances and
  Calendar were empty. They are declared now. See the [checklist](../issues/iphone-crash-2026-12-25.md). Needs
  a new iPhone build.

## 2026-12-25 — The iPhone app no longer closes on Agents

- Agents and automations opened code the iPhone's JavaScript engine can't run, which closed the app. Mail
  questions and Finances bills with a confirmed amount failed for the same reason.
- App tests now run with only the parts of `Intl` the iPhone has, and lint rejects the rest. See the
  [checklist](../issues/iphone-crash-2026-12-25.md). Needs a new iPhone build.

## 2026-12-26 — The old web interface is gone

- The pages the Expo app replaced are deleted, with their styles and packages. The shell still loads three
  things from `apps/web`: downloads, the Mac app's Settings and the detailed Finance tools.
- In the detailed Accounts page, the institution filter takes one institution at a time.
- See the [cleanup checklist](../issues/codebase-cleanup.md).

## 2026-12-25 — The Vite web build is gone

- The Expo export is the only web build. `pnpm dev` starts it on port 5173.
- Nothing changes for people using nohmi. Older pages the new shell still opens stay until they are
  ported; see the [cutover checklist](../issues/expo-cutover-and-auto-ship.md).

## 2026-12-25 — A new landing page, and the app at app.nohmi.xyz

- `nohmi.xyz` is the landing page and the documents. The app opens at `app.nohmi.xyz`, and older app
  links on `nohmi.xyz` go there.
- The landing and the guide show the iPhone app's current screens. The landing no longer loads the app.
- The guide's text is rewritten for the app as it is now, with new chapters on rituals and on iPhone, Mac and web.
- See the [checklist](../issues/app-nohmi-xyz.md) for the live move.

## 2026-12-25 — Browser fixes, and browser tests run on the shipped interface

- **Detailed view** in Finances opens the detailed page instead of Today.
- Messages show inside the window on the account recovery screen.
- A phone browser's Back returns to the workspace you switched from instead of leaving nohmi.
- The calendar's keyboard shortcuts keep working after you page to another week or month.
- Browser acceptance now runs on the Expo web release candidate, and a change to the Expo app selects it.
  The specs for the old screens are gone; the
  [cutover checklist](../issues/expo-cutover-and-auto-ship.md) lists what replaced them and what lost
  browser coverage.

## 2026-12-25 — Changing your email asks for your password

- Changing the account's email in Profile needs the password, and the address it left is told.
- Choosing a new password from a reset link has a **Disconnect my agents** switch, for when someone else got
  in. It ends every connected agent and personal token.
- Too many wrong passwords for one account pause sign-in for it. A place already signed in keeps working, and
  a password reset opens it again. Reset emails are sent from a saved queue and retried.
- Switches that are off now show their track in Settings on the website and Mac.
- Migration 0287 adds `account_emails`. Needs a new iPhone build to change an email there. See the
  [checklist](../issues/account-security.md). Not yet released.

## 2026-12-25 — Agents get a short tool list

- An ordinary connection lists 96 tools instead of 340, in about a quarter of the text. The other tools are
  one search away with `find_nohmi_tools` and run with the same checks, access and approval as before.
- nohmi's own agents keep every tool their instructions name. See [the MCP guide](../mcp.md#the-everyday-tool-list).
- No migration. See the [checklist](../issues/agent-connections.md). Not yet released.

## 2026-12-25 — Agents can do more of what you can

- An agent the person directs can log and change habits, run habit timers, set up rituals, change Today,
  reminder and Mail settings, answer suggested times and pick icons and colors, with change access to that
  workspace. nohmi's own scheduled agents cannot.
- Private habits stay hidden from agents. Security settings, answering a ritual and erasing for good stay
  the person's. Each change shows in Activity under the agent's name.
- No migration. See the [checklist](../issues/agent-connections.md). Not yet released.

## 2026-12-25 — How nohmi works, for people and agents

- Ten short pages explain what each part of nohmi is for. Settings has them under **How nohmi works**, and an
  agent opens one at a time with `read_nohmi_guide`, with notes on which tools to use.
- No migration. See the [checklist](../issues/agent-connections.md). Not yet released.

## 2026-12-25 — One Agents page: what is connected, what it can touch, what it did

- Agents opens on a drawing of the connected apps wired to the workspaces they can read or change, with
  today's runs. Below it are the apps, upkeep, the person's own automations and private keys. iPhone, Mac and
  web share it; Turn on and Yours were only on iPhone before.
- An app's page changes Off, Read or Change per workspace in place, renames it and disconnects it. **Who can
  see what** is one table, and asks about connections nothing has used for three weeks.
- **Connect an app** has short steps for Claude, Claude Code, Codex, ChatGPT and other apps, and moves on by
  itself once the app is in. Old addresses for these pages lead to the new ones.
- No migration. Copying needs a new iPhone build. See the [checklist](../issues/agent-connections.md). Not yet
  released.

## 2026-12-25 — Messages show where you are looking

- Most results no longer show a toast. A pressed button says “Saving…”, a form's problem shows in the
  form, and a problem that lasts shows on its page with the fix.
- The toasts that are left are one line in a pill, one at a time, in one place, and leave by themselves.
- No migration. Needs a new iPhone build. See the [checklist](../issues/toast-redesign.md). Not yet released.

## 2026-12-25 — Delete your account

- Settings, Security has Delete account. It asks for the words "delete my account" and the password, erases
  everything the person has in nohmi, and signs out every device and agent.
- nohmi then asks Plaid, Google and X to end its access, and keeps asking for 30 days if one is down.
- Migration 0286. Needs new iPhone and Mac builds. See the [checklist](../issues/account-deletion.md).

## 2026-12-25 — Today opens on the day, not a count

- Today's title is a sentence about the day. The coordinator writes it and says what it rests on; nohmi
  drops it once that changes, and otherwise writes a plainer one from the calendar and tasks.
- Mail that needs a reply is a row of letters. Tasks are Tasks' own short rows. On iPhone the day's
  events are Calendar's own rows, and the sun and the day's events are drawn in the sky.
- The iPhone app no longer starts on a blank screen: the nohmi mark shows at once. Today greets the
  person while it loads and reopens on what it last showed that day.
- No migration. The new start-up screen needs a new iPhone build. See the
  [checklist](../issues/today-glance-redo.md). Not yet released.

## 2026-12-25 — The old web interface can no longer be built for release

- The build switch that restored it, its Docker image output and its desktop overlay are gone. The website,
  the Mac app and the Windows build all use the Expo interface.
- Changing Calendar, Mail or other workspace preferences in a Settings page the shell loads from the web app
  now refreshes the Expo pages at once.
- No migration. Windows is compiled in CI but has not been opened. See the
  [checklist](../issues/expo-cutover-and-auto-ship.md). Not yet released.

## 2026-12-25 — Compact menus, and a menu for switching workspaces

- The workspace's name opens a menu under it instead of the Go to page. Each workspace has its color and one
  line about how it is doing; Memory, Agents and Settings are three buttons. Holding the name and sliding
  still works on iPhone. The quiet hours switch that was on Go to is in Settings, under Notifications.
- Every menu is smaller. Long "…" menus start with a row of the most used actions. Repeat says what each
  choice means, and calendars show their own icon and color.
- Fields with two fixed choices show both in the row. Rules are in [menus](../design/menus.md).
- No migration. Needs a new iPhone build. See the [checklist](../issues/dropdown-redesign.md).

## 2026-12-25 — The website recovers when a script fails to download

- If one of the app's scripts fails to download, the page reloads once. If it fails again, it says nohmi
  didn’t finish loading and offers a **Reload** button. Before, the page stayed blank.
- Website only; no migration. See the [checklist](../issues/expo-cutover-and-auto-ship.md). Not yet released.

## 2026-12-25 — Make your own automations

- The Agents page lists the person's own automations under **Yours**. They say what one should do, pick when
  and what it may use, and Claude or Codex sets it up. One they already run can be added too.
- Each shows its steps, its last run and when it runs next. It can be changed, paused or deleted.
- Agents get the same through seven new tools.
- Migration 0281. Deploy the API and MCP before the iPhone build. See the
  [checklist](../issues/own-automations.md). Not yet released.

## 2026-12-25 — Turn on really turns an agent on

- **Turn on** says what an agent does and never does, where it runs and how often. Claude opens with the
  request typed in. The page waits, says what to tap there, shows the first run's result, and says what
  to check after ten minutes. Several agents turn on together.
- One connection to nohmi now serves Mail, Tasks, Calendar and the coordinator. Before, a normal
  connection was refused for all but Mail.
- Each run reads from the last one that finished, so a missed or failed run is covered by the next.
- Agents can put a question in their own channel, and Mail's inbox line no longer waits for Mail setup.
- Migration 0280. Deploy the API and MCP before the iPhone build. See the
  [checklist](../issues/agents-turn-on.md). Not yet released.

## 2026-12-24 — Rituals in any order, with steps that do the work

- An opened ritual shows every step as a tile on a dawn or night landscape. Any step can be done next, and
  Finish here ends the ritual early as done. The sun rises, or stars light, with how much is done.
- Steps can pick from To-do, sort what is left of today, set reminders for tomorrow, rate, and send a written
  line to To-do or memory. Each change is one toast with Undo.
- Today's ritual card is a small landscape. The ritual editor asks one question per step: how do you want to
  do it? Optional is gone from it, because every step can be left out.
- The API accepts a tick for a step that is only read, and lets a person finish a ritual early once any
  one step is done. It still finishes by itself when every step is.
- Migration 0282 gives steps that still carry a default's name their new behavior and keeps their days.
  Migration 0283 records that as a new revision. Deploy the API before the iPhone build.
  See the [checklist](../issues/rituals-any-order.md). Not yet released.

## 2026-12-24 — A tap never leaves an iPhone page half faded

- Tapping while a page's content was fading in could leave parts of it faint or invisible. Now a tap shows
  all of it.
- Drawings draw themselves once after the app opens, and progress bars fill when they replace a placeholder.
  Coming back to a page plays neither again.
- No migration. Needs a new iPhone build. See the [checklist](../issues/iphone-motion.md). Not yet released.

## 2026-12-24 — One interface on the website and in the Mac app

- The website and signed Mac releases build from the Expo interface, with its own sign-in,
  registration and setup. Setup's checkboxes now tell a screen reader whether they are checked.
- No migration. The website changes when the new production controller is installed on the Mac Mini.
  See the [checklist](../issues/expo-cutover-and-auto-ship.md). Not yet released.

## 2026-12-24 — Today, Tasks, Memory and Agents move too

- Today shows a placeholder while it loads, and its answer and rows arrive together.
- The cards and headings of the rebuilt Tasks, Calendar, Memory and Settings pages arrive when they
  replace a placeholder. The memory sky, the week's towers, a ritual's steps and the agents' night draw
  themselves once.
- Goal, habit and budget bars fill. A checked row or habit pops. A tap skips all of it.
- No migration. Needs a new iPhone build. See the [checklist](../issues/iphone-motion.md). Not yet released.

## 2026-12-24 — Every iPhone screen follows its mockup

- The search bar is gone. A page starts with its name, a search button and a "…" menu. The name opens Go to,
  with one line from each workspace. Search is one page for everything.
- Memory is a main page: what nohmi knows as a night sky, and one question at a time about guesses. Agents is
  one too, with a dot for each run.
- Today, Tasks, Calendar, Finances, rituals, chat, Settings, first setup and the create screens follow the
  mockups. Calendar folds copies of one event, asks about likely duplicates, and offers free time for a clash.
- Net worth uses the balances nohmi already stored, so it shows change over time.
- Drop-down menus are drawn by nohmi in its own color and size, and every chevron is one shared piece.
- Event times on iPhone follow the phone's time zone. A record without a chosen color keeps one of its own.
- The browser and the Mac keep their layout, except that Today's empty headline says "Nothing left for today".
- New read-only API routes: memory overview and use, agents overview, balance history, event copies. No
  migration. Deploy the API before the iPhone build. See the [checklist](../issues/iphone-mockups.md). Not yet
  released.

## 2026-12-24 — Hand-entered accounts always count, and large text holds together

- An account added by hand starts with your usual currency and needs one. An older one without a currency
  can be given one, once, and a hand-entered account can be removed on iPhone.
- Change cost changes what a bill costs. Agents can't use it for that. A changed bill's schedule is
  confirmed again.
- On iPhone, notices rest above the bar, words don't break at the largest text, and drawings are shorter on
  small phones.
- No migration. Deploy the API before the iPhone build. See the
  [checklist](../issues/iphone-pictures.md). Not yet released.

## 2026-12-24 — Mail arrives instead of appearing

- The inbox's rows arrive one after another when they replace the loading placeholder, and so do an
  opened conversation and its summary. The placeholder pulses like the others. A tap skips it.
- No migration. Needs a new iPhone build. See the [checklist](../issues/iphone-motion.md). Not yet released.

## 2026-12-24 — An email says what it is about before you read it

- A conversation opens on a short summary written during upkeep, with the full email one tap away.
  With no agent, mail that needs the person opens on its own first lines.
- An email about one event offers **Add to calendar**. The person checks the event before it saves.
  The end time and the address under it come along, in the time zone of that address.
- The main button follows the email: Add to calendar, Reply or Got it.
- Attachments show a preview, an icon for the kind of file and a plain label such as "PDF, 53 KB".
- Filed mail reads as a few rows (Receipts, Builds and testing, Newsletters and updates, Sign-in
  codes). The recap opens on a drawing and lists what Mail learned. Decisions lists recent answers
  with Undo. A waiting draft shows under its conversation.
- On iPhone, Send holds a message for ten seconds with Undo, and closing the composer keeps a draft.
  Leaving the app during those seconds sends the message at once and ends Undo.
  Attaching files and sending later are not built: nohmi cannot send either yet.
- Agents write summaries with `summarize_mail`. Mail agent instructions are now version 6.
- Migration 0273 adds one table and changes no existing data. File previews need a new iPhone build.
  See the [checklist](../issues/mail-needs-you.md). Not yet released.

## 2026-12-24 — Pages come to life, and a tap skips it

- Cards, sections and rows arrive one after another when they replace a loading placeholder. The plain
  sky changes into the drawing's sky, and each drawing draws itself once.
- A decision card leaves to the side of the answer and the next one comes forward. A finished task's
  circle pops.
- A tap anywhere finishes the motion and still presses what is under it. Reduce Motion shows the final
  state at once.
- No migration. Needs a new iPhone build. See the [checklist](../issues/iphone-motion.md). Not yet released.

## 2026-12-24 — Mail you are done with leaves in one tap

- An open inbox conversation has **Got it**: it archives, in Gmail too, and opens the next one. Undo is
  offered for Google accounts only; iCloud and other IMAP archives cannot be put back from nohmi yet.
- Mail the person sent no longer returns to the inbox after three days. It stays under "Waiting on",
  and **Not expecting a reply** takes it off until someone writes again.
- A single mass email no longer counts as needing a reply.
- An email with no text shows its file with no blank block.
- Mail search reads long messages without failing.
- Migration 0272 adds one table and changes no existing data. Needs an API deploy and a new iPhone
  build. See the [checklist](../issues/mail-needs-you.md). Not yet released.

## 2026-12-24 — Bills are bills, and Finances setup says what it means

- Finances lists a bill only when its charges show a steady schedule that is still running. Habits,
  card payments, transfers, ended bills and disconnected accounts no longer count. Bills nohmi found
  by itself under the old rules are withdrawn on the next refresh. Confirmed bills are untouched.
- Bank interest and card refunds are no longer offered as pay, and interest no longer sets a payday.
- Every Finances setup step says what nohmi needs, what the words mean and what the answer changes.
  Each bill shows the charges behind it. Confirmed bills answer the closing question about bills.
- No migration. Needs an API deploy; the wording needs an app update. See the
  [checklist](../issues/finance-setup-bills.md). Not yet released.

## 2026-12-24 — The main pages open on a drawing

- On iPhone, Finances, Calendar, To-do, Goals and Mail open on one large drawing made from the
  person's own data, with the answer as the title. Spending, Plan, Accounts, Cash and Payday have one too.
- A missing value is left out of the drawing and named in words. Nothing is estimated to fill a gap.
- The first-run tour is back. It uses the same drawings with example data and stays in Settings.
- Permissions open only on a main page. Alert failures are reported once. Notices no longer cover Back.
- Calendar looks three hours past midnight for what is next.
- No migration. Needs an API deploy and a new iPhone build. See the
  [checklist](../issues/iphone-pictures.md). Not yet released.

## 2026-12-24 — Finance upkeep stops announcing questions you already have

- An upkeep run that asked nothing new sends no notification. Before, each run with unanswered
  questions sent one, up to twice a day.
- A transaction has one waiting upkeep question, even when the reason for asking changes.
- A run reports questions already waiting in `questions.reused`, and `questions.created` counts only
  new ones.
- No migration. See the [checklist](../issues/health-check-2026-12-24.md). Not yet released.

## 2026-12-24 — A missed deadline is stated, not shouted

- A task past its deadline says "Was due" with the date, in the row's normal color. The red text, the
  tinted row and the word Overdue are gone on iPhone. The task's date field says "Past due".
- The menu on a Lists row sits in the middle of the row.
- No migration. Needs a new iPhone build. See the [checklist](../issues/iphone-app-bar.md). Not yet released.

## 2026-12-23 — Creating and editing asks for less, and things can look like yours

- Lists, projects, calendars, rituals, habits, goals, budget buckets, categories, accounts and mail lists can
  have their own icon, color and description. Lists and projects no longer look alike.
- New task, budget, bill and memory forms open on the few fields most people fill in. The rest is under
  More options. Every sheet closes with an X at the top right and saves at the bottom right.
- Ritual steps are put in order by dragging, and each step opens on its own sheet.
- The + on Accounts opens the bank sign-in on iPhone. Adding by hand is a button on the page.
- The launch animation, first-load placeholders, one notice at a time and plain times are back.
- Migration 0271 adds one table and changes no existing data. Needs an API deploy and a new iPhone
  build. See the [checklist](../issues/iphone-create-edit.md). Not yet released.

## 2026-12-23 — The app bar names its pages again

- Each icon in the iPhone app bar has its name under it. Tasks is back to To-do, Projects, Lists and
  Browse, with Habits and Goals inside Browse and a link from To-do while a habit is left.
- One round button above the bar: add in Tasks, write in Mail, ask nohmi on Today and Finances.
- The workspace switcher shows one status line for each workspace.
- No migration. Needs a new iPhone build. See the [checklist](../issues/iphone-app-bar.md). Not yet released.

## 2026-12-23 — Mail counts only what a person is waiting for

- "Needs a reply" leaves out machine senders however their no-reply address is written, and unstarred mail
  older than thirty days. Each count in the status line opens its own list.
- Security and account notices stay in the inbox. Sign-in codes are filed after an hour. App build and
  test notices are now recognized as machine mail and filed.
- Attachments open in the iPhone's viewer. Conversations open on the newest message.
- Email opened from a link or from Today can be answered, archived and snoozed.
- Chat waits for a connected Mail agent, as Decisions already did. Snippets, which were erased when the
  composer closed, are no longer offered on iPhone.
- No migration. Needs an API deploy and a new iPhone build. See the
  [checklist](../issues/iphone-calendar-mail.md). Not yet released.

## 2026-12-23 — Calendar shows each event once, and says when you're free

- Copies made by Notion Calendar, Luma and Partiful pairs, and one flight added by two apps now show as
  one event, with every calendar it is on.
- Repeating iCloud events are read in full, with moved, edited and deleted occurrences. Before, one of
  them hid free time for the whole day and none of them appeared on Next.
- Next starts with what is happening now. Join is always there when an event has a call.
- A new event opens on its title. A day and time typed there is offered as one tap. The safe template,
  clock comparison and quick entry box are removed.
- Choosing calendars saves on tap. The Day title opens a month to jump to any date, and today's timeline
  has a line at the current time.
- No migration. Needs an API deploy and a new iPhone build. See the
  [checklist](../issues/iphone-calendar-mail.md). Not yet released.

## 2026-12-23 — Answer a Finances question on the widget

- "Finances needs you" on iPhone and Mac asks whether one charge belongs in the proposed category. Yes,
  No and Undo work on the widget; a question that needs more opens nohmi.
- `GET /v1/finances/glance/needs-you` and the agent tool `get_finance_needs_you` return that question.
- An answer counts only when the server's own history confirms it, and a changed charge, proposal or
  session refuses it.
- No migration. Needs new iPhone and Mac builds. See the
  [checklist](../issues/finance-widgets-siri.md). Not yet released.

## 2026-12-23 — Alerts on by default, one permissions page, and the nohmi mark on refresh

- After sign-in the iPhone app shows one page that asks for notifications and location together. It
  appears once for people already signed in, only for what iOS has not asked yet.
- Alerts for due tasks, Mail and Finances are on unless the person turned them off. The caps from the
  December 18 flood are unchanged: 4 an hour and 12 a day, besides the morning briefing.
- Notification switches read on only while iOS allows notifications.
- Pulling down refreshes the main pages, record details, decisions and read-only settings, with the nohmi
  mark pulsing in place of the system spinner. Forms holding a draft and chats have no pull.
- Decision pages opened from an iPhone notification now scroll and keep clear of the edges.
- No migration or API change. Needs a new iPhone build. See the
  [checklist](../issues/iphone-permissions-refresh.md). Not yet released.

## 2026-12-23 — Invite someone to Finances only

- An owner creating an invitation picks "Every workspace" or "Finances only", on web and iPhone.
- A Finances-only account opens on Finances. Web, Mac and iPhone hide every other workspace, Today,
  Messages, Memory and their settings, and do not request them. Old links land in Finances.
- Its agents connect through MCP with Finance permissions only. It gets Finance push and no other alert.
- Access cannot be changed after sign-up. iPhone needs a new build.
- No migration. See the [checklist](../issues/per-person-access.md). Not yet released.

## 2026-12-23 — Finances widgets and Siri on iPhone

- iPhone has four Finances widgets: Am I okay?, Left to spend, Next bill and Goal. Am I okay? and
  Next bill also fit the Lock Screen. The Mac gains Next bill and Goal.
- Siri answers "Am I okay in nohmi?", "How much do I have left in nohmi?" and "Can I afford this in
  nohmi?". Next bill, payday, savings goal, category and question count are Shortcuts actions.
- A locked iPhone gives the verdict only. Settings › Widgets & Siri has "Show amounts when locked".
- The glance carries the person's planning time zone, so "until Friday" is their Friday.
- No migration. Needs a new iPhone build. See the [checklist](../issues/finance-widgets-siri.md). Not
  yet released.

## 2026-12-23 — Payday, spending and net worth read correctly

- Finances asks "Is this your paycheck?" on Overview and Payday until one is confirmed. Pay that lands
  in savings can set the payday; it is never counted as money to spend.
- Bank interest, small regular deposits, unconfirmed charges on a card and unconfirmed bills that missed
  two dates no longer withhold what's left until payday.
- A debit whose bank wording names the person's own account by its last four digits, such as
  "Withdrawal to Brokerage - 4821", is a transfer in every spending, budget and position total, even
  when the bank never reports the receiving side. It must be on the same bank connection.
- Cash, investments and net worth on iPhone, Mac and the Expo web app show the total of the accounts nohmi
  can read and name the ones left out. The API keeps `amount` null and adds `partial`.
- No migration. See the [checklist](../issues/finance-correctness.md). Not yet released.

## 2026-12-23 — Fixes from the December 23 health check

- A Finance upkeep run whose evidence no agent checks within six hours closes with a stated reason,
  instead of holding back every later run. It applies nothing, asks nothing and sends no push.
- A bank balance and a transaction from the same day no longer read as missing money when the
  transaction posted after the balance was read. A transaction that never arrives
  still does, unless a movement on that first or last day has exactly the missing amount.
  With more than eight such movements only whole days are tried, so a late one can still read as a gap.
- Transactions older than the 24 months a repair can read no longer suggest a repair.
- Questions about where a Mail conversation belongs carry a suggested place and the evidence for it.
  They are one review item, answered as a stack one card at a time or all at once. Agents use
  `answer_mail_questions`. An app installed before this keeps one item per question. Suggestions are never applied by themselves.
- No migration. See the [checklist](../issues/health-check-2026-12-23.md). Not yet released.

## 2026-12-22 — Expo Mac and web shell closer to the earlier desktop design

- Labels, titles and status words use sentence case; only `nohmi` stays lowercase. Cards, rows and
  panes lose their outlines and divider lines in the browser and Mac app.
- Search opens on request from the app bar or Find. There is no standing search bar. In Tasks it
  now filters the browser list, which it did not before.
- Mail shows one pane when the sidebar and agent chat leave under 720px for the list and reader.
- Tasks, Mail and Finances have their sidebar cards, counts, projects and lists again, Mail and
  Finances show their own conversation beside the page, and Calendar opens on the week when wide.
- Habits, trackers, tracker sessions and observations failed with a server error for everyone,
  because their routes were registered without the sign-in step. They now require and accept a
  session, and a test calls every documented route without one.
- No migration. See the [checklist](../issues/pr-expo-desktop-polish.md). Not yet released.

## 2026-12-22 — Ritual Live Activity shows what is left

- The Live Activity shows the current step, the steps after it and the day's arc, on the same dawn or
  night sky as the opened ritual. The Dynamic Island shows the count, and the step when held open.
- A check button ticks a checkbox step through the rituals API without opening nohmi. A locked
  iPhone asks for Face ID first. The activity moves on at once; a step that did not save comes back
  and says so. Questions, decisions and reading steps open nohmi instead.
- After the last step it says the ritual is done and how many things still need the person, then
  leaves within 15 minutes.
- Settings, Widgets has "Show ritual steps on lock screen", on by default. Off, step names never
  leave the app and the activity shows only how many are left.
- `personal-os://today?ritual=due` now opens the due ritual, not only Today.
- Needs a new iPhone build. No migration. See the [checklist](../issues/today-ritual-redesign.md).

## 2026-12-22 — Mail stays current while older history imports

- A Mail account that has read all new mail counts as synced even while older conversations import,
  so Today and Mail no longer say it stopped updating. Coverage still reads partial until the import
  ends. Gmail now checks for new mail at least every second pass during the import, not after every
  100 older conversations. A burst of more than 25 changed conversations is read first.
- No migration. See the [checklist](../issues/health-check-2026-12-22.md). Not yet released.

## 2026-12-22 — Today and opened rituals redesigned on iPhone

- Today's title says what the day needs (`todayHeadline`) and never shows a check time. The due
  ritual is a glass card at the foot of the header, and tapping anywhere on it opens the ritual.
- A source that fell behind and the agent-order question are dismissible alerts. Sections with nothing
  in them are left out, and the per-source check times are gone. Handled for you lists Mail's recap,
  tasks agents closed and events they added today, with Undo.
- Rituals of up to five steps open one step at a time; longer ones open as a path. Steps can run a
  timer or offer today's tasks as answers, both set in the ritual's settings.
- From 6 PM the glance adds tomorrow's first timed event (`tomorrowEvent`).
- The ritual Live Activity is unchanged here and follows separately. No migration. See the
  [checklist](../issues/today-ritual-redesign.md). Not yet released.

## 2026-12-22 — Fixes from the production health check

- Finance upkeep keeps at most 25 review questions waiting on a person: one per merchant first, by
  amount. The rest keep their review flag and a later run asks them. The run reports how many it
  held back in `questions.deferred`.
- A review question never sends its own push. The run that asked sends one, which opens
  Finance review, and one alert an hour covers every other Finance ask already waiting. At most three upkeep
  questions are texted before an answer.
- When a bank stops sharing an account, Finances asks "Is it closed?" for that account, on Overview
  and on the account's page. Upkeep keeps running for everything else, and only the totals that
  account feeds stay unavailable. "It's closed" keeps the history and leaves the account out of
  planning and totals. "Reconnect" opens the bank's account picker. Agents answer with
  `disconnect_finance_account` and `closed: true`.
- Calendar sync no longer records a change when a provider sends a new revision of an event with
  nothing different in it. The new revision is stored for later conditional writes.
- No migration. See the [checklist](../issues/health-check-2026-12-22.md). Not yet released.

## 2026-12-22 — Payday questions

- When a confirmed paycheck posts, Finances asks one yes/no question per goal about holding part
  of it. The amount comes from the month's approved budget, or the goal's deadline, and never
  passes what is left after bills and the protected minimum.
- A hold lowers Safe to spend until the next payday. It moves no money and leaves the budget and
  goal progress alone. "I moved it" ends it early, and every answer can be undone. A reversed
  paycheck withdraws its questions and holds.
- Today says a paycheck arrived for three days, with no amount and no agent needed, and the shared
  decision stack asks its questions ahead of category choices.
- In the browser and Mac app, the Finances overview, Plan your week, Tasks agent and Calendar agent
  open directly again. The first stayed on its placeholders and the others opened Today.
- Payday is a screen in Finances, linked from Overview while a paycheck has questions, a hold or a
  skipped goal. It works with no agent and sends no notification. Finance host instructions are version 6. Migration
  `0251_payday_holds`. See the [checklist](../issues/pr-payday.md). Not yet released or tried on a
  device.

## 2026-12-22 — Finished budget months close by themselves

- A finished month is recorded in `finance_budget_close_revisions` once every account is proven by
  a checked statement or by the bank's own balances (`finance_balance_snapshots`), every purchase
  has a category and the month before it is closed. Closing never notifies anyone.
- Budget room, category status, monthly maintenance and the rollover route carry money from
  recorded closes, so confirmed carry no longer changes when old records do.
- `GET`/`POST /v1/finances/budget/close`, `get_finance_month_close` and
  `record_finance_month_close` show every blocker and close or reopen a month. No migration.
- Months without a balance from before they began need a checked statement. See the
  [checklist](../issues/finance-monthly-close.md). Not yet released.

## 2026-12-22 — The Sunday plan

- "Plan your week" in Tasks suggests a free time for up to seven tasks as yes/no cards, using at
  most half of the week's free time. It works with no agent; with the coordinator connected the
  same cards are prepared once on Sunday and appear on Today.
- The plan uses the Tasks agent's picks for the week, or due dates, priority and age. It never
  guesses how long a task takes: it asks. Yes schedules the task with Undo and is refused when the
  time has filled up. A week can be skipped and Sunday preparation turned off.
- It sends no notification. Migration `0250_week_plans`. See the
  [checklist](../issues/pr-week-plan.md). Not yet released or tried on a device.

## 2026-12-21 — One alert for a burst, and one before a Today choice closes

- Several Finance items that need attention at once send one push. An alert covers what was already
  waiting when it went out. Later items wait until an hour after it, then share the next one. The 4 an
  hour and 12 a day limits are unchanged.
- An optional alert says how many Today choices close within two hours. It is off by default
  (`today_dashboard_settings.decision_alerts_enabled`, migration 0255) and only the signed-in person can
  switch it on. Each choice alerts once, ever. It waits for quiet hours, counts against the limits
  and is checked again just before it is sent.
- Tested against local PostgreSQL with a fake push transport. See the
  [checklist](../issues/today/10-decision-inbox.md). Not yet released or seen on a device.

## 2026-12-21 — Today's decision inbox orders the day and answers inside the charts

- With an agent connected, Today orders every need across Mail, Tasks, Calendar and Finances before
  cutting to five: choices whose window closes within two hours (or before the next event ends),
  then overdue, then cutoffs later today, then undated work, then reviews. The coordinator can
  only reorder items that tie. Without an agent the fixed order is unchanged.
- Decision rows say when they stop being useful, such as “Decide by 10:30 AM”.
- One Finance card covers up to five purchases when a single answer settles all of them: same
  merchant, account, direction, currency and proposed category. Each record can be left out and is
  answered on its own revision. A partial save says how many were saved.
- The iPhone and Expo morning and evening charts show the decision stack. Morning asks about Calendar
  and Tasks; evening adds Finances. Waiting choices never hold up a chart.
- Calendar and Tasks decision pages show one card at a time instead of a list.
- See the [checklist](../issues/today/10-decision-inbox.md). Tested with simulated clients and local
  PostgreSQL. Not yet released or tried on a device.

## 2026-12-17 — Finance balances must reconcile before Safe to spend shows an amount

- Every bank sync records each account's reported balance in the same transaction that projects
  it (`finance_balance_snapshots`, migration 0235).
- Safe to spend, the glance and the forecast withhold the amount when a spending account's posted
  transactions do not explain its balance change over the last 35 days (settled days only, one
  cent tolerance). The glance names the account; ledger health lists each account's
  reconciliation and suggests a repair. Too little history does not withhold.
- Completed Finance maintenance records the day's forecast and scores it against later daily
  balances once payday has passed (`finance_forecast_predictions`, migration 0236); ledger health
  reports the hit rate. Replaces stale draft #533. See the
  [checklist](../issues/finance-balance-reconciliation.md). Not yet released.

## 2026-12-17 — iPhone Tasks checklist widget

[PR #508 — iPhone checklist](https://github.com/coopersully/personal-os/pull/508) adds a small and
medium Home Screen checklist alongside the other widgets. The personal Tasks workspace supplies
assigned tasks and reminders. Items due or reserved today appear first, then earlier unfinished
items. Only tasks due before today say “late”. Medium also shows the nearest upcoming deadline.
Rows open the item and the header opens Today. The circle checks off the displayed revision.

The widget shows only a count when reading a locked session. A refused session invalidates its
cache and an incomplete read cannot report a clear day. See the
[Markdown checklist](../engineering/issues/2026-12-09-tasks-widgets-siri.md) for evidence and
remaining device checks. Not yet tried on a device.

## 2026-12-17 — Agents record stated categories without per-call approval

- Decided by Cooper: an agent with full Finance access (`finances:read`, `finances:write`,
  `finances:execute`, an active grant and the owner's review bypass) records and undoes the
  categories the person stated without a per-call approval. `record_finance_stated_decisions` and
  `undo_finance_stated_decision` now carry the `approved_rule` MCP policy, like
  `apply_finance_categorizations`, instead of `approve_each`. The ledger guards still refuse
  possible transfers, splits and reimbursements, each record is labeled as the owner's decision
  relayed by the agent, and every record stays undoable.

## 2026-12-16 — Blocked maintenance runs resume on their own (NOH-317)

- The scheduled Finance and Mail maintenance ticks re-check blocked runs. When a blocked run's
  blockers have cleared (decisions recorded, a sync or a repair), a Finance run is requeued and
  dispatched in the same tick, or closed as superseded when its saved evidence is stale, its
  rulebook moved on, or its host grant lapsed. A Mail run is replaced by a queued successor;
  host-bound Mail runs stay with their host. Before this, nothing revisited a blocked run, so it
  stayed blocked until someone called `maintain_finances` or `maintain_mail` again.
- Each transition records a system audit event (`finance.maintenance_blockers_cleared`,
  `finance.maintenance_superseded`, `mail.maintenance_superseded`). A run is re-checked only after
  15 unchanged minutes, so a run that blocks again cannot loop every tick.
- Not yet: an immediate re-check right after recording decisions. The next sweep, at most five
  minutes later, picks it up.

## 2026-12-16 — Agent parity edges after PR 602 (NOH-316)

- `list_waiting_mail_senders` pages with `limit`, `cursor` and `nextCursor`; `total` still counts
  every waiting sender.
- Finance question pages list a pending question whose stored form no longer reads under
  `unreadable`, with its failing fields only, instead of failing; `nextAfter` continues the page.
- Mail maintenance notes say an all-outstanding pass rereads the same 500 threads and point to
  window passes for the rest.
- New-sender answers, single or batch, record an Activity event with each earlier answer.
- OpenAPI documents the waiting-sender list and batch screening.

## 2026-12-16 — Remaining agent parity gaps (NOH-315)

- Mail lists the items behind its counts. `list_mail_questions` and `list_mail_obligations` page
  every question and obligation with a total and cursor, and Mail status gives the cursor past its
  first 100 questions. `get_mail_review` adds the current questions and obligations behind its
  counts.
- Mail status reports `evidenceLimited` when more than 500 outstanding threads match one
  maintenance pass, and is then never clean. The maintenance summary says the pass was partial.
- `list_mail` continues past a full page. Agents can list every sender waiting for the new-sender
  card and answer up to 100 at once, all or none.
- Finance questions and action reviews return the pending total with each page. Finance status
  lists pending questions it cannot read, with the failing fields, instead of dropping them.
- Activity pages to the oldest event. Task, project, reminder and activity cursors no longer skip a
  row written in the same millisecond as a page boundary.

## 2026-12-15 — Repair account and Finance diagnosis tools (NOH-309, NOH-310)

- **Repair account** re-reads one connected account's bank history in small windows in the
  background, previews what is missing or different, and applies only additions and fill-ins.
  Conflicts and rows the bank no longer returns go to Review. It is on the iPhone account's actions
  and in Ledger checks, which now suggests repairs and shows any repair that is reading or ready;
  the web accounts page offers it on every connected bank account with a current Plaid Item and
  shows reading, ready or stopped repairs under Account repairs, with Apply. A preview can be applied for one day. Bank reads are
  paced per Plaid Item (one `/item/get` and at most 24 listing calls a minute), a rate limit backs
  off instead of splitting the window, and a sign-in the bank needs fails as a reconnect. Apply
  never brings back a transaction the bank removed after the preview, and never reopens a
  question the person already resolved. API, typed client and MCP tools ship together.
- Six read-only diagnosis tools: why upkeep is blocked, leftover accounts after a reconnect,
  transactions missing bank facts, stale balances in planning, connection health and activity
  volume. Each names one next step.
- Not yet: storing derived mail questions (NOH-310 item 3) and a recorded
  production repair run.

## 2026-12-15 — Agent tools show everything the app shows (NOH-312)

- `get_finance_status` lists every unverified historical change blocking upkeep in
  `details.unverifiedEffects`, with each transaction's date, merchant, amount and category. It used
  to name only the first.
- Agents can record categories the person stated with `record_finance_stated_decisions` and undo
  them with `undo_finance_stated_decision`. The record keeps the agent as actor and the person as
  decider, with their words and time. It works only for unverified historical category changes,
  needs `finances:execute`, and is refused for possible transfers, splits and reimbursements.
  Undo restores every changed field and is refused once the transaction changed; the signed-in
  owner can also retract a stated decision through the API.
- `get_finance_status` shows the owner's local posting day for each affected transaction, and the
  daily brief returns the reminders it read with `reminderCoverage` instead of failing past its page cap.
- Capped lists return totals and offsets: the Finance review queue and attention items. Mail status lists derived questions behind its
  count. The daily brief reads every incomplete reminder. Texting can page back through history.
- Code standard CS-19 and the MCP skill record the parity rule.

## 2026-12-11 — Ritual Show and Decide steps (NOH-59)

Steps 4 and 5 of the [rituals spec](../design/redesigns/rituals/spec.md) build order, first slice.
A ritual step is now Ask (a question, as before), Show or Decide. A missing type is Ask, so stored
rituals need no migration.

- **Show** is a live, read-only view of one source, always answered. Sources: "Today at a glance"
  (`today.glance`, from `GET /v1/today/glance`) and "Left to spend and the next bill"
  (`finances.left_to_spend`, from `GET /v1/finances/glance`). The API refuses an answer to a Show
  step.
- **Decide** lists what waits on you in one source, each row opening the real record, and is done
  when you tap Done deciding. Sources: "What needs you today" (`today.needs_you`) and "Open Finance
  questions" (`finances.open_questions`). Answering the cards themselves still happens where they
  live; the shared decision card inside the ritual comes with the shared card work.
- Show and Decide steps are stored as checkbox steps with a `type` and `source`, so the Mac's
  offline queue keeps working; the Mac counts a Show step as answered.
- `ritualSourceView` in the domain package turns each published answer into the step's lines, so
  web, iPhone and the Mac show the same thing. The web Today card, the Mac's Today card and the
  iPhone ritual sheet read live data; the Mac's opt-in floating window points to nohmi instead.
- Web and iPhone editors offer Ask, Show or Decide per step, with the source to show or decide on.
- Not in this slice: Tasks and Calendar sources (they follow the stacked-draft rule), moving the
  Sunday plan and payday onto rituals, and the payday event trigger they need.

## 2026-12-11 — Ritual Live Activity on iPhone (NOH-59, NOH-271)

A due ritual can show as a Live Activity on the Lock Screen and in the Dynamic Island: "Morning
check-in · ready · 3 steps", and "Whenever you're ready." once its window passes. It shows only when
the ritual's Live Activity setting is on (by default for the morning, evening, Sunday plan and
payday templates). The Today ritual card starts it, keeps its step count current and ends it when
the ritual is done, skipped or over. A tap opens `personal-os://today?ritual=due`. There is no
countdown, streak or missed-day wording. The activity lives in the shared widget target; the local
Expo module `modules/ritual-activity` talks to ActivityKit, and the app declares
`NSSupportsLiveActivities`. This replaces draft #518, rebuilt on main without its #517 base.

- Verified by Swift tests for the attributes' encoding and wording (Mac package), an iOS 17
  simulator type-check of the widget target, and mobile tests for the bridge and the card wiring.
  Not run on a simulator or device.

## 2026-12-11 — Rituals become general definitions (NOH-59)

[NOH-59](https://linear.app/nohmi/issue/NOH-59) step 1 of the [rituals spec](../design/redesigns/rituals/spec.md)
build order. This is a hard cutover: the API, web, iPhone and Mac clients change together and an
older installed client cannot read the new shape.

- **Definitions:** a ritual has an owner workspace (Today, Tasks, Calendar, Finances or Mail), an
  optional template (morning, evening, Sunday plan, payday), a schedule or event trigger, when its
  window ends, and notification and Live Activity switches (Live Activity on by default for the
  four templates). The one-morning/one-night limit and the `kind` column are gone; at most one
  definition per template, up to ten enabled, and no two scheduled rituals at the same minute.
  Rituals are saved at `PUT /v1/rituals/:id` and their data deleted at
  `DELETE /v1/rituals/:id/data`; history filters by `ritualId`.
- **Migration 0186:** renames stored `night` to `evening` with no alias, rewrites the definition,
  revision and occurrence JSON, and drops `snoozedUntil` from stored occurrences.
- **Steps:** up to 20; from the eighth step the editor shows a quiet note that long rituals take
  more than two minutes. A ritual finishes on its own when every step, optional ones included, has
  a submitted answer. Done stays available with a "remind me later" choice when only optional steps
  are left.
- **Snooze** is removed from the domain, the API and the Mac offline queue. **Skip** is one tap
  with a ten-second Sonner Undo (`undo_skip`, recorded as `skip_undone`) while the window is open;
  an offline skip on the Mac has no Undo.
- **Sky:** the web ritual sky uses the iPhone sky presentation (gradient and haze from the shared
  `ritualSkyPresentation`); the canvas clouds and atmosphere layers are removed.

- Verified with domain, API integration (including a migration test from the old shape), web,
  iPhone, Rust and Swift ritual tests. Not verified against production data or on an installed
  iPhone build.

## 2026-12-10 — Friends and shared projects in Tasks

A Project can be shared with up to 8 people ([spec](../specs/friends-and-shared-projects.md),
GitHub #537 to #541). The Project and its tasks stay in the owner's account; members reach them
through `project_members`, and every Tasks read and write checks that membership. Owners share a
7-day link (`/join?invite=…`, hashed at rest) or invite a friend directly; joining makes you
friends with the owner and the inviter. Members add, edit, complete and assign tasks; only the
owner moves tasks or removes people; anyone can leave. Today, Upcoming and Scheduled show only
your own tasks and shared tasks assigned to you, so the app's due alerts reach the assignee only.
Settings › Friends lists friends with Remove and Block; blocking ends shared memberships both ways
and revokes direct invites. MCP gains `list_shared_projects` and `assign_task`; agents may assign
but never invite, join, leave or block. Push notifications for "assigned to you" and "joined your
project" (#542) are not built, and invites are not yet in Today's decision preview. Verified by
service and HTTP integration tests against PostgreSQL and mounted iPhone/web component tests; not
yet tried on a device or with two real accounts.

## 2026-12-07 — iPhone Calendar widgets and two Calendar Siri phrases (merged December 10)

The shared iPhone widget extension gains Calendar's "calendar next" (Home Screen small, Lock Screen
inline and rectangular) and "calendar now" (Home Screen medium) widgets (NOH-187). They read
`GET /v1/calendars/today?privacy=redacted` with the session the app shares with widgets, so
private events are "Busy", and cache the last answer for the signed-in identity. "next" shows the
next event with a system countdown and a join link; "now" adds the rest of today with free blocks
as their own rows and one warning line only while it is true. Timelines carry an entry for each
event, free-block and check boundary left today. A device-only Calendar setting, "Hide titles on
the Lock Screen" (off by default), makes the Lock Screen widgets show every event as Busy. Siri
gains "What's next in nohmi?" and "When am I free today in nohmi?", which answer in speech and a
snippet from the same answer, need no agent and change nothing. While the iPhone is locked, Siri
also follows "Hide titles on the Lock Screen". Taps open Calendar; "join" opens the call. The
rectangular Lock Screen widget says "may be outdated" on a cached answer. The shared bundle
registers Mail's and Calendar's widgets together, and the app has four App Shortcuts of its ten.
Verified by an iPhone simulator build of the widget extension; not yet seen on a device, and no
Siri phrase has been spoken. Open follow-ups are in `calendar-widgets-siri-tracking.md`.

## 2026-12-07 — Due rituals become a Today card on web and opt-in on macOS (NOH-59, PR #509, merged December 11)

[NOH-59](https://linear.app/nohmi/issue/NOH-59) replaces the ritual takeover in the browser and the
macOS app. A due ritual never opens by itself and never covers the screen. The December 8 ritual
decisions ([spec](../design/redesigns/rituals/spec.md)) adjusted the first draft:

- **Web:** nothing floats. A due ritual is a card at the top of Today (`DueRitualCard`, which Today
  renders); Open shows the steps in place inside the card and Close returns to it. The floating
  card, its eight anchors and the full-viewport dashboard are gone, and other pages show no ritual.
- **macOS:** the small floating card in the lower-right corner of the primary display (no backdrop,
  no focus stealing, grows into the checklist when opened) is now the desktop setting "Show due
  rituals on the desktop", off by default and saved with the other desktop settings. It replaces
  the old per-account Enable/Pause control for automatic rituals, so anyone who had chosen Enable
  there is reset to off until they turn the new setting on. A ritual the person opens from quick
  access starts as the checklist, and minimizing it while the setting is off closes it rather than
  leaving a floating card. The unused decorative sky-frame bridge is removed. The menu bar dot and
  "Morning check-in" row belong to the Today menu in #513 and are not in this change.
- **Skip** is one tap with no dialog. One Sonner toast goes from loading to the same result on the
  card and in the steps (the queued copy when it waits to sync on the Mac). The ritual API has no
  un-skip, so there is no Undo. After the card's own skip or completion, focus moves to the Today
  content.
- **Streak** stays as a quiet number with no warnings; the seven-day strip and the "7 days" badge
  in ritual settings are removed. Snooze, the
  30-second skip hold and the 72-hour snooze/skip counts are gone from both screens. Server ritual
  actions are unchanged.

- Verified with web unit tests, native Swift ritual tests, the desktop shell's Rust ritual tests and
  the rituals Playwright spec (desktop and mobile Chromium), which ran against the adjusted card.
  Not verified on a Mac running the installed app, on multiple displays or Spaces, or with
  VoiceOver.

## 2026-12-07 — iPhone briefing (reconciled December 12, draft)

The [iPhone briefing](../issues/today/08-iphone-widgets-siri.md) adds four Today families to the
shared widget target. The medium widget offers unlocked task and reminder completion and schedule
decisions. Record links use the mobile parser, translating Today’s reminder path for the editor.
The app adds three phrases to Mail and Calendar’s four, plus briefing, count and check-in actions.
Capture goes to the Tasks inbox. Settings explains manual alarm and CarPlay setup.

The shared decoder reads version-one coverage, including a failed workspace with no timestamp.
Each Today read uses the Keychain credentials for the captured session marker. A separate generation
binds cache fallback and widget controls across account switches. Cached verdicts cannot say clear.
The widget schedules expiry after 15 minutes. Locked titles default off and locked speech excludes
money. See the issue for verification and remaining on-device acceptance.

## 2026-12-07 — Today glance: server endpoint and MCP tool

`GET /v1/today/glance` (scope `today:read`) and the read-only MCP tool `get_today_glance` return the
shared Today glance from the [briefing contract](master-design.md#today-briefing-contract-decided-december-7-2026)
(`packages/domain/src/today-glance.ts`): a verdict, at most five needs-you rows, up to three
checklist items, the next event, a money line, a handled count and per-source coverage. The API
client exposes `getTodayGlance()`. No client uses it yet; Today, widgets, the morning notification
and Siri still read their existing sources.

- Rows: open tasks and reminders overdue or due later today (`overdue`, `timed_today`; Tasks has no
  date-only due yet, so `due_today` comes only from Mail), and Mail conversations read through
  Mail's own glance (`GET /v1/mail/glance`'s service), so Today and Mail's widgets share one
  "need a reply" rule, longest waiting first. Finance reviews do not contribute rows yet.
- With an agent connected, pending schedule proposals become yes/no `decision` rows and Mail rows
  carry the open decision card's title as the reason. Without one, reasons are null and no decision
  rows appear. Managed Mail cards, Finance decisions and Mail rule proposals are not decision rows
  yet. If the agent directory or a workspace's decision queue can't be read, that workspace (Tasks,
  Calendar) is `failed`, so a hidden yes/no never reads as clear.
- Coverage: Tasks and the nohmi calendar are local and covered; Tasks is read only with both
  `tasks:read` and `reminders:read` (with one, Tasks is `no_access` and shows no rows).
  Provider calendars, Mail accounts and linked bank accounts are `failed` when the connection's
  health needs reconnection or operator attention. A provider that is retrying counts as covered
  while its last result is fresh. A source is `stale` when its owning workspace says so (a Finance
  account's own `stale` synchronization) or when the oldest last successful sync is older than
  2 hours (Mail), 6 hours (Calendar) or 24 hours (Finances, Finance's own limit). Finance
  coverage leaves out accounts excluded from planning, accounts disconnected on purpose and bank
  accounts still being linked. A
  source the caller cannot read is `no_access` and contributes nothing; a source that cannot be
  read is `failed` and logged as `today_glance_source_failed` with `sourceOutcome: "failed"` on
  the 200 response.
- Verdict: stale shows "Last checked 6:10" (with "yesterday" or the date when the check was on an
  earlier day), or "Couldn't check Mail" when the lagging source has no successful check. A
  caller whose grant hides every connected workspace gets the `no_access` verdict ("nohmi can't
  see your workspaces from here") instead of "Set up a workspace".
- The checklist is a seam (`todayChecklistSeam`) over tasks and reminders due or reserved today
  until the Tasks daily checklist API lands, leaving out any record already in "needs you".
  `leaveBy` is always null: events carry no travel estimate. The money line is the Finances
  glance's own left-to-spend sentence ("$420 left until Friday"); it is null when Finance can't
  tell or its glance can't be read (coverage still comes from the accounts). `handledCount` is Mail's handled today (rule-filed mail plus agent archives, snoozes and
  drafts); other agent actions are not counted yet.
- Verified with domain unit tests for ordering, verdict and caps, service and wiring unit tests
  with fakes, an API client test, an MCP server test, and PostgreSQL integration tests for the
  route (scope, per-workspace `no_access` over an agent token, cross-owner isolation) and Mail's
  glance as Today reads it. Not verified on a device or in production.

## 2026-12-07 — Mail Focus filter and Shortcuts actions

On iPhone, a Mail Focus filter chooses which accounts Mail's widgets and Siri show and how often
Mail may interrupt during that Focus. Every push now carries a `filter-criteria` value (`finance`,
`mail.new`, `mail.agent` or `mail.summary`), and iOS silences the ones the Focus's interrupt
answer leaves out. Nothing about the Focus is sent to nohmi. Three plain Shortcuts actions are added
without Siri phrases: Get mail that needs me, Check mail now (nohmi's latest state and a widget
refresh, not a provider sync) and Snooze thread. A Mac Focus filter is not built.

- Verified with API tests for the criteria on Mail and Finance pushes and an iPhone simulator build
  whose metadata lists the Focus filter and the three actions while the app still registers two
  Siri phrases. No Focus was turned on and no push was received on a device. Tracking issue to file.

## 2026-12-07 — "Waiting on" widget and Siri reply drafts

A small and medium "Waiting on" widget lists the people the person is waiting to hear from, by name
and longest wait first, from the same Mail glance as "Needs you". Tapping a row opens that
conversation with a reply started; nothing is sent from the widget. "Draft a reply to…" in Siri now
saves a nohmi draft on the conversation (reusing an unsent one) through `POST /v1/mail/drafts` and
opens it for review. The iPhone app opens a conversation's reply or a named draft from a widget or
Siri link. An agent filling in Siri's draft is not built yet; the draft starts empty.

- Verified with mobile tests for opening a reply, a saved draft and an already-sent draft from a
  link, a Mac widget bundle build, offline renders and an iPhone simulator build. Siri was not
  spoken to and no widget row was tapped on a device. Tracking issue to file.

## 2026-12-07 — "New sender" widget on the Mac and iPhone

A medium "New sender" widget asks the inbox's new-sender question: who it is, the subject, and "Let
them into your inbox?" with No and Yes buttons. The buttons call `PUT /v1/mail/senders/screen`, the
same endpoint as the inbox card. Undo stays on the widget for ten minutes and clears the answer.
Screening out deletes nothing. The widget's layout, its intents and the screening model are one set
of Swift files that both the Mac widget bundle and the iPhone widget extension build. Whether
"Answer a new sender" appears in Shortcuts from a widget extension is not yet verified.

- Verified on the Mac by building the widget bundle (its App Intents metadata lists both screening
  intents), Swift unit tests for the request body, Undo window and heading, and offline renders. The
  iPhone extension was verified by a simulator build. No button was tapped in a placed widget.
  Tracking issue to file.

## 2026-12-07 — iPhone "Needs you" widget and two Mail Siri phrases

The iPhone app gains a widget extension (`targets/widgets`, generated by `@bacons/apple-targets` on
prebuild, bundle ID `app.personal-os.mobile.widgets`). "Needs you" comes in small, medium and large
Home Screen sizes and inline, rectangular and circular Lock Screen sizes: names first, then how
long; no unread count and no red. Lock Screen widgets hide subjects unless the person turns them
on. Rows open their conversation through `personal-os://mail?mailThread=…`, the route Mail
notifications use. At sign-in the app shares its session with widgets and Siri through the
`group.app.personal-os.mobile` App Group and the `$(AppIdentifierPrefix)app.personal-os.mobile`
Keychain group. The token stays readable only while the iPhone is unlocked, so a locked widget
shows the last glance it read. The app registers exactly two Mail App Shortcuts, "What needs me in
nohmi?" and "Draft a reply to … in nohmi". The second opens the conversation and sends nothing.

- Verified by a Release simulator build whose App Intents metadata lists only those two phrases,
  and by focused tests for the session handoff. Not yet verified on a device. Tracking issue to
  file (Nohmi Linear write access missing).

## 2026-12-07 — One Mail glance for widgets and Siri

`GET /v1/mail/glance` (`mail:read`) returns one small, versioned answer for widgets and voice: up to
six conversations that need a reply (sender, subject, waiting since, an agent's open-card reason and
whether an unsent draft exists), up to six people the person is waiting on, the next new sender,
counts for need a reply, waiting, new senders and handled today, and when Mail last checked. Both
lists are longest waiting first. It reuses the inbox status line's plain rules and learned habits,
so its counts match the status line. An optional `accountIds` filter covers only those accounts and
is refused when it names none of the owner's Mail accounts. The schema lives in
`packages/domain/src/mail-glance.ts` (`version: 1`); the typed client method is `getMailGlance` and
the MCP tool is `get_mail_glance`.

- Verified with an MCP-through-PostgreSQL integration test (ordering, agent reason, draft ready,
  account filter, owner isolation, parity with `get_mail_rule_summary`) and domain unit tests. No
  widget or Siri action reads it yet; tracking issue to file (Nohmi Linear write access missing).

## 2026-12-07 — Finances glance answers "Am I okay?"

The [Finances glance](finance-workspace-plan.md#f8--glance-am-i-okay) adds one owner-bound answer
for widgets and Siri: `GET /v1/finances/glance` (`finances:read`, never cached), the API client's
`getFinanceGlance` and the read-only MCP tool `get_finance_glance`. It returns a verdict (okay,
heads up, can't tell, not set up) with one plain reason, left to spend until payday, up to four
flexible budget categories, the next confirmed bill, open Finance decisions and one goal. Left to
spend reads the same basis as the Finances page's Safe to spend (manual spending accounts, a saved
next payday, active bills only), so the two never disagree; below zero it is the shortfall. Guided
setup and the glance share the bill and account reads (`readFinanceLeftToSpendRows`). A bank
needing sign-in again or any spending account still syncing returns can't tell with no amount, and
`computedAt` is the oldest spending balance's time. Budget status can now count pending charges on request; the glance asks for it,
the budget status screen does not. Migration 0183 adds `finance_glance_verdicts`, which records
each verdict change on read (so the GET and the MCP tool are not side-effect free), and the `financeGlanceCategoryIds` Finance setting (up to four of the
person's own flexible categories, settable only through the existing settings update).

- Verified with domain unit tests, a PostgreSQL integration test of the service and settings
  validation, route, API client and MCP tests. No widget, Siri intent, settings screen or refresh
  push exists yet, and nothing has run in production.

## 2026-12-07 — Background Mail look for missed accounts (NOH-257, not merged)

- Finance setup's Missed accounts page no longer searches Mail inside the request. Migration
  `0182_finance_mail_scan_runs` adds a durable, leased look per person with per-mailbox progress
  and resume cursors; the API scheduler works it every 30 seconds and a crashed pass resumes
  when its lease expires. A failed mailbox doesn't fail the others.
- Gmail reads only From, Subject and Date for each match and opens a body only from a known
  bank's domain; iCloud also searches by sender domain and reads envelopes first. Each mailbox
  stops at 2,000 headers or 300 bodies over the last year. The known list gains reviewed large
  US credit unions, and a person's own Plaid-linked banks count for them by their website's
  domain. Forwarded statements still aren't read.
- iPhone shows per-mailbox progress, finds as they arrive and one Sonner error per failed
  mailbox, and lets setup continue while the look runs. Verified with unit, connector and
  PostgreSQL integration tests only; not observed against real Gmail or iCloud.

## 2026-12-07 — Budget rollover settings (NOH-256, not merged)

- Finance preferences gain rollover settings: flexible lines reset and goal lines and set-asides
  carry over by default, leftover goes to savings or a chosen goal, overrun gives way lowest
  priority first (or never touches goals), and a weekly check-in day (Sunday by default).
  Migration `0181_finance_budget_rollover` adds the columns with CHECKs and an explicit
  `set_aside` marker on budget allocations, which Finance setup and the MCP budget tools set.
- `projectFinanceRollover` closes a month and accounts for every cent; the API rebuilds closes on
  read from each month's approved budget and observed spending (pending counted, refunds
  subtracted), at most 12 months back. `GET /v1/finances/budget/rollover` returns a close; carry-in
  adds to a category's remaining amount in budget status; the monthly maintenance assessment
  reports the settings and carried amounts. Pace weeks start on the check-in day.
- Spending is spread over a category's lines: bills, then flexible, then set-asides, and any
  overspend stays on the flexible line as its overrun. A set-aside named for a bill ("<bill>
  set-aside") is met by that bill's payments (its merchant, within its amount tolerance), with or
  without a category, and takes no other spending. If the rollover can't be read, budget room
  leaves carry out and says so in its assumptions.
- iPhone Settings › Finances edits the settings with silent autosave and Sonner errors; Finance
  setup's How it works page reads them. The iPhone Budget overview and category card show carry-in
  as "carried over". Verified with unit and PostgreSQL integration tests only; not observed in
  production.

## 2026-12-08 — Calendar on the Mac: widget and menu bar countdown (merged December 10)

NOH-187 — The Mac widget bundle gains "Calendar now" (small and medium): the next event with a
countdown and an https join button, then the rest of today with free blocks, and one warning line
only while it is true. The menu bar shows the next event beside the nohmi icon ("standup · 30m")
only when it starts within 60 minutes, otherwise a running event ("standup · now"), otherwise
nothing; the menu lists now, next, join and up to four more events. Both read the redacted today
answer the desktop app saves for the signed-in account, and neither names someone else's, free or
cancelled event as next. Sign-out clears the menu at once, and a join link is opened only for the
account whose menu offered it.

- The 60-minute title rule is agreed with the Today menu bar work (#513). When #513 lands it
  composes one menu bar item (needs-you count, then this countdown) from `menu_bar::model` and
  `menu_bar::label`, and this code's own title and menu building is removed.
- Verified with Rust and Swift unit tests and a widget bundle build. The widget has not been seen
  in the macOS widget gallery and the menu bar title has not been seen in a running app.

## 2026-12-07 — Calendar today: join link and a redacted answer (merged December 10)

NOH-187 — The today answer's next commitment carries a `joinUrl`: its conference link, else its
location when that is itself a web address. Only https links with a host and no credentials are
offered. `GET /v1/calendars/today?privacy=redacted` (and the same MCP argument) keeps every
private event's time, so free time, the next commitment and the checks are unchanged, but shows it
as "Busy" with no notes, place, links or attendees. Widgets, the Mac menu bar and Siri read the
redacted answer. Each occurrence also says whether it can be the next commitment
(`countsAsNext`), so a widget that moves on without new data skips someone else's, free and
cancelled events.

- Focused API, route and service tests cover it. Not yet run against a real Google or iCloud
  calendar.

## 2026-12-06 — Calendar day checks: meals, overload and must-dos (merged December 10)

NOH-189, partly — Calendar's Next view points out, for the rest of today, a meal window with no
room and a stretch of commitments with no break, and sets open Tasks due today against today's
free time. The API computes the checks in `GET /v1/calendars/today` (`checks`), so they work with no
agent; `get_calendar_today` returns the same checks to agents.

- Meal windows are documented constants, not learned: breakfast 7:00–10:00, lunch 11:30–2:00,
  dinner 5:30–8:30 local, each needing a free 30 minutes (`calendarMealWindows`,
  `calendarMealMinimumMinutes`). Windows that have passed are not pointed out.
- A day is overloaded when its longest stretch of own timed commitments, joining gaps shorter
  than 15 minutes, reaches 3 hours (`calendarOverloadMinutes`, `calendarBreakMinimumMinutes`).
- Must-dos are open Tasks due today (overdue items from earlier days are not included), summed by
  estimate against the rest of today's workday free time; items with no estimate are counted.
- The checks only point things out: nothing is offered to apply, nothing is written to Google or
  iCloud, and there is nothing to dismiss, so nothing nags.
- Cooper decided on Dec 6 that these flags work with no agent, that meal times, day start and end
  and work hours come from the "shape of your day" step in Calendar setup (NOH-193, not built),
  that memory-based suggestions appear only with an agent, and that held time stays in nohmi until
  pushed. Until NOH-193 exists the meal windows are the constants above and free time uses the
  account's workday hours.
- Not built: memory-based suggestions (for example a place to eat out) and held time.

## 2026-12-06 — Tasks and reminders in Calendar (merged December 10)

NOH-190 — Calendar's Day and Agenda views can show dated Tasks and reminders beside the events on
their day. One header control turns them on or off in a single tap; the choice is saved as the
calendar workspace setting `showTasksAndReminders`, so it follows the account across devices.

- Rows reuse the Tasks row. Completing one calls the same Tasks or reminder mutation with its
  revision, with a ten-second Undo; opening one goes to the Tasks editor. Calendar keeps no copy.
- Until a person chooses, the column stays null and `calendarShowsTasksAndRemindersByDefault`
  decides. Cooper decided on Dec 6 that they show by default; the default lives in that constant.
- A failed save puts the control back and shows one Sonner error. A saved choice is silent.
- The Next view is unchanged; it already lists Tasks due later in the week.
- Migration `0184_calendar_tasks_toggle` adds the nullable column. It was written as `0170` on
  the unmerged branch and renumbered after main's `0183` before it reached any shared database.

## 2026-12-06 — Calendar today answer and free time (merged December 10)

NOH-187 and NOH-188 — Calendar opens on a Next view, with Day and Agenda (and Week and Month in
the browser) one tap away (`/calendar?view=next`). It shows the next commitment with its start
time and how long until it starts, the rest of today in time order with each free block and its length between the events, and open
Tasks due and own all-day events from tomorrow through the end of the account's week. When no
timed event is left today it says "Nothing left today." On the iPhone screen and bare browser
`/calendar`, Calendar opens on Next (`calendarOpeningView`); an account that chose Day, Week or
Month as its preferred view, and an address that names a date, still open that grid.

- `GET /v1/calendars/today` computes the answer in the API from every shown calendar, so it needs
  no agent. Agents read the same answer through the `get_calendar_today` MCP tool.
- Free time is measured within the rest of today's workday hours and counts every shown calendar
  the person owns. Read-only calendars are treated as someone else's and do not reduce it; the
  stored provider access role is the only ownership signal. All-day events leave the day free
  unless they are time off; free and cancelled events never count.
- Repeating nohmi series are expanded in the event's own timezone (with excluded dates); a Google
  series is already synced as one record per occurrence. A repeating iCloud series is reported as
  not counted: the iCloud sync stores only its rule, not its deleted (EXDATE) or moved
  (RECURRENCE-ID) occurrences. A rule nohmi cannot expand is also counted and reported instead of
  guessed. The iPhone conflict check from Nov 16 still compares one-off events only.
- An invitation the calendar's own account declined holds no time and is left out of the answer.
- Completing or changing a task rereads the answer, so a finished must-do leaves the Next view.
- Known gaps: creating a nohmi (local) event ignores a repeat rule (a rule set by update is kept),
  and repeating iCloud series wait on the sync keeping their exceptions.
- Focused API, integration, MCP and Expo tests cover it. Not yet run against a real Google or
  iCloud calendar.

## 2026-12-06 — Mail learns what needs you (NOH-244)

[NOH-244](https://linear.app/nohmi/issue/NOH-244) counts, per sender over 180 days, replies, median
reply time, stars, setup and decision-card answers, opened-then-archived and never-opened mail into
`mail_sender_signals`, and stores the person's answers in `mail_learning_choices` (migration 0175).
Finishing Mail setup seeds the counts; `GET /v1/mail/learning` rebuilds them when older than a day.
Single-sender habits adjust the inbox's “need a reply” count without asking and can be removed with
Undo in the Expo Mail settings. Domain-wide rules are suggested from three senders and apply only
after a yes. The decision card's **Not this kind** dismisses it and mutes that kind from that sender.
New routes `GET /v1/mail/learning` and `POST /v1/mail/learning/answer` back the MCP tools
`get_mail_learning` and `answer_mail_learning`.

- Verified with an MCP-through-PostgreSQL integration test, an HTTP test of seeding at setup, the
  managed Mail service test and Expo Mail and Decisions tests. Not yet verified on a device or at
  production mail volumes.

## 2026-12-06 — Mail shows what was handled for you (NOH-245)

[NOH-245](https://linear.app/nohmi/issue/NOH-245) extends the Expo inbox status line to what needs
you, what is waiting, what was handled today and when Mail was last checked. When anything was
handled, the line opens a recap of receipts and newsletters the rules filed and conversations an
agent archived, snoozed or drafted, each with Undo. Agent actions are recorded in
`mail_handled_actions` (migration 0173) when an agent removes a conversation from the inbox, snoozes
it or creates a draft. New routes `GET /v1/mail/recap` and `POST /v1/mail/recap/undo` back the MCP
tools `get_mail_recap` and `undo_mail_recap_item`; `GET /v1/mail/inbox-summary` adds
`handledToday` and `checkedAt`.

- Verified with an MCP-through-PostgreSQL integration test (including a provider archive undo
  through a mocked Gmail boundary) and the Expo Mail screen tests. The recap is not sent by text
  or push. Not yet verified on a device.

## 2026-12-06 — Mail asks about new senders (NOH-242)

[NOH-242](https://linear.app/nohmi/issue/NOH-242) adds the new-sender card to the Expo app's
sorted inbox. The first mail from a person the user has never written to, whose first message is
within fourteen days, asks “Let them into your inbox?”. No hides that sender from the sorted and
Filed views without deleting mail; Settings → Mail → New senders reverses either answer. Answers
live in `mail_sender_screens` (migration 0172). New routes `GET /v1/mail/senders/screening`,
`GET /v1/mail/senders/screened` and `PUT /v1/mail/senders/screen` back the MCP tools
`get_mail_sender_screening`, `list_screened_mail_senders` and `screen_mail_sender`.

- Verified with an MCP-through-PostgreSQL integration test and Expo Mail and Settings tests. Not
  yet verified on a device; the web app's inbox does not apply screening.

## 2026-12-06 — Mail sorts the inbox by plain rules (NOH-241)

[NOH-241](https://linear.app/nohmi/issue/NOH-241) sorts the Expo app's main inbox with rules that
need no agent. Receipts and newsletters (machine-style senders and Gmail Promotions/Updates) move to
a Filed chip; conversations the person answered last return after three quiet days, up to fourteen.
A status line counts conversations that need a reply, waiting conversations and mail filed today.
Move to inbox keeps a filed conversation in the inbox, with a ten-second Undo, stored in the new
`mail_rule_overrides` table (migration 0171). The thread list takes an opt-in `rules` parameter, so
the web app, MCP `list_mail` without it and provider mailboxes are unchanged. New API routes
`GET /v1/mail/inbox-summary` and `POST /v1/mail/threads/:id/keep-in-inbox` back the MCP tools
`get_mail_rule_summary` and `keep_mail_in_inbox`.

- Verified with an MCP-through-PostgreSQL integration test and the Expo Mail screen tests. Not yet
  verified on a device or against production mail volumes.

## 2026-12-06 — Mail says “add an agent” (NOH-246)

[NOH-246](https://linear.app/nohmi/issue/NOH-246) replaces person-facing “inbox upkeep”, “host”
and “Manage Mail” copy in the Expo and web Mail screens, the shared chat-queue notice and the
owner-facing Mail agent errors with “agent” wording. The entry point reads “Add an agent”. New
registrations are labeled “Mail agent”; existing ones keep their stored label. Internal
identifiers, routes, MCP tool names and agent instructions are unchanged. A source scan test
keeps the retired words out of Mail screen text.

## 2026-12-06 — Mail agent setup: connect, check, one question (NOH-243)

[NOH-243](https://linear.app/nohmi/issue/NOH-243) reorders Mail agent setup on the Expo app.
Setup now detects the agent's registration itself, then shows up to ten yes/no cards from the
person's last two weeks of inbox mail, then asks one question, “How often should I interrupt you?”.
It finishes on Decisions. The Quiet/Balanced/Proactive profile and its three review levels are
gone from the profile, API and agent instructions. Migration 0170 rewrites stored profiles to the
equivalent interrupt setting from the old alert level, and reads also accept the old shape. The
starter lists screen is removed; new accounts keep all three lists on. Calibration answers are
saved on the profile and readable by agents through `get_managed_mail_state`.

- Verified with unit and PostgreSQL integration tests and the Expo Mail screen tests. Not yet
  verified on a device or against production data; the migration has not run in production.

## 2026-12-05 — Generic IMAP mail (branch implementation)

- Settings can connect Fastmail, Yahoo or any IMAP/SMTP mailbox with an app password, on web and
  iPhone. A connection test and the connect action sign in to both servers first and report through
  Sonner. Accounts are Mail-only and reuse the iCloud sync, IDLE push and send paths; inbound mail
  emits `MailMessageIngestedEvent` with provider `imap`. Boundary:
  [`connector-reliability.md`](../engineering/connector-reliability.md#generic-imap-boundary).

## 2026-12-05 — Mail ingest events (branch implementation)

- Mail sync commits one `mail_ingest_outbox` row with each newly projected inbound message for
  Google and iCloud (and later providers), carrying `MailMessageIngestedEvent` v1 with parsed
  DKIM/SPF/DMARC verdicts. A scheduled pass delivers it at least once to registered consumers.
- No consumer is registered yet; rows wait up to 30 days for one. Contract:
  [`mail-ingest-events.md`](../engineering/mail-ingest-events.md).

## 2026-11-27 — Local Expo workstation candidate

[COO-281 — Personal workstation](https://linear.app/coopersully/issue/COO-281/personal-workstation)
tracks this local candidate. Expo Router owns Today, manager messages, workspace decision routes
and selected detail screens. Expo also renders the Tasks Inbox, Reminders, filtered lists,
projects and editors, Calendar Day and Agenda, the Mail inbox and reader, and the Finance
overview, accounts, spending, plan and specialist chat. Unsupported browser workflows, including
archived task recovery, week/month calendar grids and bulk financial operations, use the
compatibility renderer.
The desktop Expo build is opt-in. Runtime and testing commands are in the
[Expo migration guide](../engineering/expo-web-migration.md).

- The demo manager uses the local API and PostgreSQL conversation. A browser send reached a real
  Claude process, showed processing state and returned a reply that survived reload. The local
  fixture uses a disconnected SMS destination. The production transport has a separate acceptance gate.
- Today persists the daily board, pin slots, day overrides and always-hidden preferences. The
  manager's revisioned publish cannot overwrite a simultaneous preference edit. The local morning
  routine published an ordered board and an in-app notice. An explicit specialist request made
  from chat was answered and read back from its own workspace thread. Claude Desktop ran the
  local hourly task on this Mac. Cards settings control the morning hour and Sunday check-in.
  A routine uses the demo account’s dated, saved-location weather observation when available.
  In an isolated PostgreSQL rehearsal, the morning worker exited after commit and before reading its acknowledgment. A new worker read the saved board and produced no duplicate notice. Small updates keep their slots and remain quiet. A changed plan adds a notice to the local
  manager conversation.
- The shared reviews read actual proposals. Automated local tests exercise transaction read-back,
  Mail rule versioning, decision deferrals and stale replies. Weekly snapshots use planning dates
  and source grants. Accepting a follow-up calls the normal task writer with a stable retry key.
- Two independent signed-in browser sessions verified pin persistence, task detail navigation
  and durable Finance/Mail deferrals at desktop and phone widths. The opt-in macOS app signed
  in to the local worktree using its own native profile and Keychain transport. The
  iPhone simulator signed in through the native form, opened Cards and displayed the same
  manager thread with an enabled composer. The exported PWA serves its static offline page
  and retry action from a versioned cache. Private API
  responses stay out of the service-worker cache. In an isolated browser profile, an upgrade between two Expo exports and rollback to the first preserved the signed-in session and a Mail draft edited on the second release, including after browser restart. On an isolated iPhone simulator, installing build 12 over build 11 and then reinstalling build 11 preserved the native sign-in. Both versions opened the same pending task after a second client edited it. The rehearsal used the current database schema and a build pointed at the isolated fixture API.
- Production rollout, installed-client upgrades and complete legacy dependency retirement remain
  tracked in the [workstation execution plan](../implementation/plans/2026-11-25-expo-migration.md).

## 2026-11-18 — Agent-managed memory foundation (PR #419, not merged)

- COO-166, COO-167 — Agents manage memory and the person is the override, per the
  [November 15 design](../implementation/specs/2026-11-15-persistent-memory-design.md). Agent saves
  are active at once with 1-8 tags; inferences stay labeled `inferred`. Agents can revise,
  supersede, dispute, archive, unarchive, restrict, raise sensitivity and merge tags. An agent
  change to a memory the person holds becomes a linked proposal and a visible conflict.
- Memory is stored per owner with immutable revisions, source attribution, links, exact-retry
  receipts and audit rows that carry no memory values. Workspace and source grants are checked
  again on every read and retry, so a narrowed or revoked credential loses access at once.
- The MCP orientation response carries a session-start memory core of up to 4 KiB: `core` memories, the tag
  index and counts, with truncation reported. `maintain_finances` starts and every `maintain_mail`
  response carry a memory section of up to 16 KiB for that workspace. Sensitive memory is left out
  of both but is returned by search and reads, labeled sensitive. Memory the person blocks is
  invisible to agents on every path.
- Purposes are optional ranking hints. A memory derived from others takes the narrowest workspace
  and highest sensitivity of its live sources at read time; the person is never denied their own
  memory.
- Forgetting is now Trash: a memory and its derived copies leave every agent path at once, can be
  restored for 30 days, and are then purged, or purged at once with Delete now, to a content-free
  tombstone. A purge pass runs every six hours.
- `knowledge:read` and `knowledge:write` are default scopes for new OAuth consents and personal
  access tokens. Migrations `0146_persistent_memory` and `0147_memory_trash_version` create the
  storage (0147 adds the Trash version column, its check and two lookup indexes), and 0146
  backfills both scopes onto every live agent credential holding a workspace scope, with an
  audit row each. A credential the previous API process issues during the release, after the
  migration, has no memory until the person re-authorizes that connection. Consent and Agents
  settings on web and iPhone show the memory line.
- MCP tool descriptions teach agents to save as soon as something important is said, search
  before saving, reuse tags, mark lasting memories `core`, update instead of duplicating, and check
  origin, freshness and conflicts before acting. Memory grants no permission.
- Removed: the three-selection learning rule and its routes, full-erasure forgetting with its
  deletion-ledger dependency, and `explain_context`.
- Not shipped: the web and iPhone Memory screens (PR 2 and PR 3, COO-168); removing only the
  memory scopes from a connection (today the person revokes and reissues it); vector search;
  automatic learning; `explain_context` and context-use records; an external deletion record that
  survives a backup restore.
- Verified: real PostgreSQL integration tests for the migration and backfill, trash and purge,
  tags, the core, workflow sections and owner isolation, and a registered MCP, client and API test
  in which one agent saves a core memory, a second agent with its own token finds it in the core
  and by tag, and the person's Trash removes it from the second agent's next search. Not merged,
  deployed or observed in production.

## 2026-11-18 — iPhone refinement of the remaining slices (local candidate)

Corrections to the iPhone work in the entry below, on the same branch.

- Spending — Summary opens on the saved Spending view; a saved bubbles view opens as List. A
  custom range that cannot be read keeps the Transactions list on the last usable range and says
  which dates are shown. Overview, Budget and Spending share one period calculation.
- Finance conversation — showing the transcript at its latest message records it as read through
  that message, however many earlier messages are unloaded.
- Transaction editor — the accounts read's loading or failed state is shown where the Date field
  goes.
- Finance maintenance and automations — after an unknown outcome the latest run, or the
  registrations, are read again before Start or Register is allowed again; a registration that
  did arrive is reported as registered. The maintenance card shows the newer of the last response
  and the run read. A confirmed automation write is reported when the server answers, with the
  list read behind it.
- Mail snooze — times are worked out in the planning time zone when a row is pressed, and a time
  that is not ahead is refused before anything is sent. Snoozed rows show when each conversation
  returns. End snooze removes the snooze and offers Undo back to the earlier time while it is
  still ahead. Undoing an archive of a snoozed conversation no longer lists it in the inbox.
- Mail selection — holds up to 100 conversations, cannot be changed or cancelled while its action
  runs, and offers no Undo for read or unread.
- Mail rules — Disable reports a timeout or server fault as not confirmed and reads the rules
  again; a 409 says the rule changed elsewhere.
- Settings — the "Calendar layout" and "Finance layout" groups say that week start (Calendar week
  strip and the Spending week) and the Spending view apply on iPhone.
- Two API additions, no schema change: `DELETE /v1/mail/threads/:id/snooze` ends a snooze (204,
  repeatable, 404 for a conversation the person does not have), with `unsnoozeMailThread` in the
  API client; and Mail threads carry an optional `snoozedUntil` when the snoozed list is read.
- Tests were added or changed with each fix: mobile unit and screen tests, the Mail route and
  service integration tests and the API client test.
- Not verified: none of this has been run on a simulator or a device, there is no CI run, and
  nothing is merged, deployed or verified in production. This is not a release.

## 2026-11-18 — iPhone completion: remaining slices (local candidate)

- COO-229 — Spending reads on the account's saved Spending defaults and a saved default period, and
  the Assistant tab and its conversation show unread counts.
- COO-241 — Mail conversations can be snoozed, and a long press starts a selection that marks
  read or unread, archives or snoozes up to 100 conversations, one guarded write at a time.
- COO-254 — A manual transaction's date can be corrected from the iPhone edit form and from the web
  transaction dialog. A synced transaction's date still cannot be changed.
- COO-228 — Finance setup (onboarding review, first budget draft and record maintenance, reached
  from a Finish Finance setup row on Overview) and Finance automations (list, register, rename,
  enter a host automation ID, cancel setup and remove). Fire tokens, host prompts and run recovery
  remain on the web.
- COO-238 — Mail shows what needs attention above the inbox, the steward's findings in a
  conversation and an answer to its questions, and Mail rules can be inspected, created off,
  previewed and turned on from the preview.
- COO-265 — A tracked audit exception for the unpatched picomatch advisory; its terms are in
  `docs/engineering/code-standards.md`.
- The API addition in this entry is an optional `date` on the transaction update (the refinement
  entry above adds two Mail ones). It is accepted only for a
  manual account's transaction, requires the revision the caller read (409 when it no longer
  matches), is refused for an agent that also sends a category, and is recorded in the audit event.
  The MCP `update_finance_transaction` tool accepts it under the same rules.
- Verified: unit and screen tests for each slice under jsdom, API integration tests for the date
  change against PostgreSQL, domain and MCP tests for the new field, and `pnpm lint`.
- Not verified: no simulator or device check of any of the new work on this branch, no CI run, and
  nothing is merged, deployed or observed in production. Nothing here depends on a bank
  connection. The `apps/mcp` and `apps/web` type checks reported errors in files this work did not
  touch (a zod version mismatch and a library lag) that were not checked on a clean tree. This is
  not a release.

## 2026-11-13 — Finished projects on the iPhone Projects tab (local implementation)

- COO-217 — The native Projects tab has Active, Completed, Cancelled and All status chips with
  counts. Completed and cancelled projects that are not archived are reachable there and open with
  all of their tasks, including finished ones; their rows and pinned cards name the status, also
  to assistive technology. Finished and archived projects, and projects in an archived list, offer no Add. Counts appear only once
  lists and projects have loaded. Previously Projects
  listed only open projects and Archive only archived ones, so these had no entry point.
- Lists, Projects and Archive search also matches list descriptions and project why and notes.
  Directory filtering, search and ordering live in a pure module with unit tests.
- Focused Tasks tests, mobile type checking and changed-file lint passed; the chips were observed
  in the iPhone simulator against the demo fixture. This is not a production or TestFlight release.

## 2026-11-13 — Finance playbook 1.1.0 and profile facts (source change)

- The Finance playbook is version 1.1.0: it adds a scored stewardship rubric, ledger rules, alert
  tiers and dated reference limits with primary sources. The assessment returns one result per
  check with its arithmetic; checks without facts are `not_assessed`. Retirement saving rate and
  employer match are not assessable because those facts have no storage yet.
- `update_financial_profile` over MCP now accepts debts, insurance policies and planning
  preferences in addition to the six scalar facts. Storage and the HTTP route already accepted them.
- Scheduled-run instructions (version 3) load the profile, goals and playbook before financial
  work and record durable stated facts.
- A payment the provider labels as a credit card payment no longer counts toward spending,
  refunds or budget pace when a connected, planning-included credit card received that amount
  within five days; a payment to a card nohmi cannot see still counts. It is not linked
  or resolved by this rule.
- Focused unit tests and typechecks pass. This is not yet merged, deployed or observed in
  production; the provider's detailed label on existing production rows is unverified because no
  read exposes it. User Knowledge (Memory) remains unimplemented.

## 2026-11-06 — Native Tasks source acceptance

- [Native Tasks iPhone workflows](https://github.com/coopersully/personal-os/pull/367) merged with
  To-do, Projects, Lists and Browse. To-do defaults to today and overdue; History contains completed
  and cancelled items, while Archive and Trash remain separate. The web History empty state now
  describes that same distinction.
- Added meaningful mobile authentication, notification, editor, navigation and lifecycle coverage:
  227 mobile tests pass with unchanged coverage floors. The complete repository source gate passed
  673 test files, production builds, all eight browser shards and both native desktop builds.
- Local fixture simulator checks verified creation/cancel, completion/Undo, Trash details,
  Restore/Undo and successful Trash dismissal. Release review fixed closing-editor refetch errors,
  stale reopened drafts and notification ownership across asynchronous preference persistence.
- These are source and simulator observations, not physical-iPhone or OS notification-delivery
  acceptance. The broader native milestone retains its device, encrypted-cache, Universal Links
  and reminder-create-idempotency work.

## 2026-11-06 — iOS local due alerts

- Added opt-in task/reminder due alerts using Apple User Notifications via Expo, with generic
  lock-screen content, explicit permission handling, owner-scoped routing and schedule reconciliation.
  Settings include OS settings access, refresh and a test action with Sonner outcomes.
- Verified a test alert in simulator Notification Center after backgrounding Expo Go; focused tests
  and native/web bundles pass. Physical nohmi/TestFlight delivery remains unverified.
- This is local scheduling, capped at the next 50 alerts. Cross-device edits while the app is closed
  require server push delivery, which is not implemented. See
  [mobile notification boundary](../engineering/mobile-due-notifications.md).

## 2026-11-05 — Expo Tasks workspace (local implementation)

- Mobile refinement: task rows show one urgency-focused metadata line (due date, high priority,
  reminder identity and read-only state). Detailed notes, tags and estimates stay in the editor;
  mobile no longer exposes row-detail toggles, while existing web preferences remain preserved.
  Explicit view overrides/search have removable indicators and Clear all. Container selection uses
  a shared searchable, virtualized sheet with cancellation and empty states. Row rendering,
  filter indicators, menu configuration and presentation helpers are separate from API orchestration.

- COO-29 — Deliver native Tasks and Reminders workflows: audited web Tasks navigation,
  workspace projections, dialogs, moves, archive conflicts, pins and preferences against the shared API.
- Added API-backed Today, Views (Inbox, All, Upcoming, Scheduled, Reminders, Lists, Projects),
  Pinned and History, with Trash and archived containers. Native stack editors provide task/reminder
  creation, editing and lifecycle actions; lists/projects support organization, move previews and
  open-content resolution. Search, filters, grouping, pagination, bulk actions and shared preferences
  use the existing domain contracts. Existing native tabs and workspace picker remain intact.
- Tasks use virtualized rows and native date controls. Writes require API confirmation, revision guards
  and Sonner feedback; no offline write queue. Queries are session-scoped and late responses are
  rejected after logout. Task create retries retain their idempotency key and payload. Reminder
  create has no server idempotency contract, so an uncertain result requires reviewing the list
  before another create attempt.
- Local evidence: focused session/task boundary tests, mobile type checking, and authenticated
  simulator read/editor/date-control smoke checks. Personal records were not modified for acceptance.
- This is not a TestFlight release or complete CRUD acceptance. Dedicated test-account mutation
  acceptance, device accessibility checks, large-container picker usability, and reminder-create
  idempotency remain release work. Workspace agent/setup/import settings and global archived search
  remain outside this first mobile workspace pass. Container icon/color metadata is editable but
  the mobile directory currently uses semantic list/project icons.

## Active cards reconciliation on the feature branch

The current baseline uses 0233 and 0234 for card storage and defaults (the branch originally used 0187 and 0188, which main assigned elsewhere). Earlier branch histories below are historical evidence only. The [preview procedure](../issues/pr-345-active-cards.md) completes the archived ledger before adoption.
The daily brief, desktop card inventory and fallback source reads filter shared Tasks by assignment.
These changes are pending release.

## 2026-11-05 — Active cards migration catchup (branch implementation)

Catching the Active cards branch up with Finance institution branding preserves both published
0131 histories and the independent-default migration unchanged. The append-only 0133 expansion
adds missing nullable branding columns for preview databases already past Finance's timestamp;
existing branding, reminder flags and preference revisions remain unchanged. Historical migration
fixtures cover main, the original active-reminder branch and the later independent-default branch.

## 2026-11-02 — Active cards settings (branch implementation)

The Active cards Settings destination now owns independent account creation defaults and real
macOS presentation controls, with an interactive synthetic preview on desktop/mobile. Preferences
use owner/revision or native server/account fencing, serialized patch saves, retained failed drafts
and Sonner error/retry feedback. An append-only migration preserves both legacy default values.
Native placement, grouping, appearance, countdown and Earshot levels respond to stored settings.
Focus waiting is explicitly unavailable in the current build: its required communication capability
is unconfigured, and reminder-only eligibility remains unverified. The guarded public API retains
conservative unknown-state behavior; settings cannot enable waiting or request permission, but can
clear an existing wait preference. Manual pause is the supported control.
General screen-sharing detection is unavailable; manual pause remains explicit. The old editing
surfaces link to the canonical page. Production preview routing includes the service-worker case.
This is unmerged source work; signed installed-client, physical hardware and release acceptance
remain separate from automated source checks.

## 2026-10-22 — Active reminders implemented on a development branch

The `cooper/active-reminders` branch adds a resolved active-reminder flag to tasks and reminders,
a revision-bound account default for new items, and a device pause switch. Historical items remain
off. The separate owner-bound desktop feed pages beyond the daily brief and pet limits. macOS
routes eligible due items to independent compact, draggable and resizable native cards while preserving ordinary system
delivery when away; an incomplete item can appear after return. Completion waits for the existing
API's revision-bound acknowledgement. The October 23 presentation refinement removes the extra
header, follows the task/reminder checkbox, medium-title and overdue-date styling, shares the pet's
16 anchor guides, uses the pet's measured Dock geometry, and preserves an attached anchor during resizing
and Dock changes. The whole card accepts dragging, checkboxes align at the top, and resizing has no
drawn corner grip. The later refinement filters occupied anchors, offers card-sized perimeter and
neighbor drop slots, joins touching cards with flat corners/dividers, and restores corners when
pulled apart. A shared live countdown retains local date/time, the checkbox aligns to the first
baseline, and native menus retain pending/stale completion guards. The completed native port adds pair-edge locks, locked group movement, held-shake gathering using pet sensitivity, footprint slots, partial-join separators and accessible seam controls. Minimum-size reset preserves contact topology and edge docking. Eight stable context commands include durable 15-minute snooze and live AppKit Shift group alternatives. Device-local movement, sounds/volume and reduced-motion settings preserve existing account defaults and notification delivery. Reproducible bundled Earshot audio and shared reicon artwork are used by native cards. Cached interaction
sounds and short feedback animations avoid per-frame and per-tick playback. Arrival and acknowledged
completion use brief pop effects and sounds, with muted and reduced-motion behavior.

Native delivery prepares a delayed OS fallback before presentation and cancels it only after the
card appears and its receipt is persisted. Removed feed items receive authoritative source reads
before retirement or handoff to ordinary delivery. Account/server generations fence refreshes and
actions. Settings explain the away/return behavior and that cards can appear during macOS Focus.

Focused persistence, API, browser and native tests cover the implementation. Development-host
smoke established background presentation, lock-state detection, process-death fallback, actual
full-screen visibility and saved dragging with disposable synthetic items. See the
[native evidence and remaining certification limits](../implementation/specs/2026-10-22-active-reminders-native-evidence.md).
Physical display sleep, the release-signed app, minimum-supported macOS and a real installed-client
API journey still need release certification. This records branch-local implementation, not a
merged or deployed release. The native parity suite passes (77 Rust/147 Swift), as do type checks,
lint and production builds. Browser acceptance records 151 passed, two skipped and one Finance
chat-history failure; the active-reminder desktop/mobile cases pass. The full verifier remains
unsuccessful because of the recorded Finance/database-test failures, so this branch is not release
certified. The native evidence document records exact boundaries and failures.

## 2026-10-22 — Native settings and populated source rows

- Shipping review added audited profile-zone reconciliation, serialized first/last-name edits,
  keyboard Home clearing, optional-time unsetting, dialog focus restoration, retained failed goal
  progress drafts, and explicit retry/discard recovery for unsaved ritual answers. Regression tests
  include a real second-owner attempt against completion with optional reminder creation.
- Desktop Notifications keeps general guidance in its shared subsection header. Its first row
  summarizes macOS permissions and opens a guided setup dialog containing permission instructions,
  presentation checks, recheck/native settings actions, and the authorized-only test action.
  Checks refresh on opening and return; editable preferences remain flat divided rows.
- Calendar Sources groups flat switch rows under account identities. Mail account and rule summaries
  use compact rows instead of nested record cards, preserving navigation, health, and rule actions.
- Native server configuration exposes flat hosted/custom choices with the existing explicit tested
  Connect flow. Pet color rests as a swatch/value and opens a shared picker popover; pet workspace
  switches use their own standard row section. Narrow settings no longer force simple controls below
  their labels solely at a viewport breakpoint.
- Checked populated Calendar/Mail in desktop and mobile browser views, and Notifications, server
  chooser, and color popover in the current-source isolated macOS QA app. Focused native/settings
  and Calendar tests plus web type checking pass. This does not certify OS notification delivery,
  signed widget installation, or production server connectivity.

## 2026-10-20 — Real browser ritual presentation

- Enabled rituals now present the shared checklist over the signed-in browser app with a blurred
  backdrop, preserving the current page and restoring focus on dismissal through ritual actions.
  Sign-in, standalone setup, and native desktop presentation keep their existing ownership.
- Browser answers, completion, optional reminders, snoozes, and skips use the real owner-scoped
  API and revisions. Polling and focus/reconnection refresh cross-client settlements; monotonic
  elapsed time anchored to the server handles snooze/expiry independently of device clock skew.
- Mutations cancel stale polls before adopting accepted state. Owner-scoped ephemeral query caches
  and existing session-denial handling prevent late responses from restoring private state after
  an account change. Read failures use deduplicated Sonner feedback and retry.
- Browser delivery applies only to an open nohmi tab; writes require connectivity and API
  acceptance. This is a source checkpoint, not deployment or a verified native macOS smoke test.

## 2026-10-20 — Ritual streaks, weekly progress, and deliberate skipping

- Main rituals show separate morning/evening streaks from retained completion history, including
  history older than seven days. Optional steps and unscheduled days do not break continuity.
- Added a dated seven-day completion strip alongside the streak, scoped to the current ritual.
  Completed days stay visible across misses or skips; pending, unscheduled, and absent-record days
  remain distinct. Queued completion/skip updates the local strip and discloses synchronization.
  Preview excludes personal progress; native offline advancement clears the previous strip.

- Skip confirmation shows applied skips in the last 72 hours and the streak at risk. A visible
  30-second countdown and progress fill require an uninterrupted pointer or keyboard hold before
  the shared checklist submits a skip. Release, blur, visibility changes, and cancellation reset it.
- Offline cached streaks are labeled and cleared at the next occurrence; unavailable skip history
  is disclosed. The existing durable native action queue still owns skip synchronization.
- Source checkpoint only; no deployment or installed-desktop verification is implied.

## 2026-10-17 — Configurable ritual steps and optional follow-ups

- Added optional step participation and everyday, weekday, weekend, or custom weekday inclusion.
  Daily checklists resolve in the ritual time zone and retain their original snapshots. Empty
  days settle without opening; only required steps gate explicit completion on other days.
- Added separate morning/evening reminder defaults and an unchecked follow-up checkbox with an
  editable time during the ritual. The interface labels next-day times explicitly. Completion
  creates native Reminders only for unfinished optional steps when requested, atomically with
  the ritual and its retry receipt. History records optional not done or follow-up scheduling.
- Desktop offline completion preserves follow-up intent in its existing encrypted queue. Pending
  intent is not a confirmed reminder; conflicts retain existing recovery. Valid delayed requests
  become due at least one minute after acceptance. Preview never writes reminders.
- Focused domain, PostgreSQL integration, UI, and Rust checks cover scheduling, required/optional
  completion, retry deduplication, invalid-request rollback, delayed acceptance, snapshots, and
  offline follow-ups. Desktop/mobile browser coverage exercises settings and preview.
- This is a source implementation checkpoint, not a deployed release or a verified OS notification.
  Existing notification preferences and OS permissions still govern delivery; the native changes
  require a rebuilt desktop app.

## 2026-10-21 — Personal harness exterior (branch implementation)

- The design branch positions nohmi as **a personal harness**: context, tools, and controls
  built around a person. Canonical planning and design guidance use that lens. This is product
  direction, not a claim that the entire target is available.
- The public landing page, about page, getting-started guide, and authentication brand panel
  adopt lowercase copy, restrained proportions, and external light blue. The shared public
  navigation/footer and authentication labels follow the same voice. Product theme tokens and
  policy/consent bodies retain their existing behavior and commitments.
- Public documents and the landing page still use the existing static rendering path and work
  without JavaScript or a session. The public-site page contract records layout and color scope.
- This entry records local branch implementation only; no merge or production publication is
  asserted. The application-wide neutral-theme migration remains a separate implementation task.

## 2026-10-19 — Integrated Finance experience merged

- [PR #270 — Complete the Finance workspace and guarded agent workflows](https://github.com/coopersully/personal-os/pull/270)
  merged at `498f08d4` with resumable setup, Spending, Chat, Automations and Activity, and manual
  workflow surfaces. Setup receipts preserve existing access and separate completion from messaging
  readiness; the conversation and activity trail connect decisions to their supporting records.
- Spending defaults to personal cost while retaining full-outflow inspection, exact transaction
  drill-down, and applicable monthly budget evidence. These distinctions keep expected reimbursements
  and unsupported budget percentages from appearing as confirmed money. See the
  [Finance specification](../design/pages/finances.md) and its owning contracts.
- Every active budget activation or revision requires exact authenticated human approval. Agent
  execution scopes, bypass, prior context and conversation replies do not substitute for that approval;
  historical approval provenance remains evidence, not present authority. See [MCP policy](../mcp.md).
- [PR #274 — Document confirmed Finance costs and goal progress](https://github.com/coopersully/personal-os/pull/274)
  records the current cost and goal-progress distinctions, including current evidence versus expected
  recovery. It does not add a second runtime delivery claim.
- These are merged-source checkpoints. Production revision/controller proof, production-specific
  shutdown evidence, and external-host/provider certification remain unobserved in this maintenance
  run. The narrowed integration acceptance does not complete the broader Finance MVP SMS and host
  acceptance requirements.

## 2026-10-12 — Finance text results and desktop pet refinements merged

- [PR #242 — Fix Finance MCP text responses](https://github.com/coopersully/personal-os/pull/242)
  merged at `2a84761d635792ba6c14273ec53a16713997315e`. Finance text responses now serialize
  the complete versioned result instead of only its headline/question. Text-only hosts can read
  records, pagination, disclosures and recovery information while structured payloads and
  API-owned authorization remain unchanged. See the [MCP result contract](../mcp.md).
- [PR #244 — Refine desktop pet interactions and quick-access cards](https://github.com/coopersully/personal-os/pull/244)
  merged at `c6847a9e3bbbb7bd9687488b8f30a8cf2ed94e18`. Clicks tolerate pointer jitter before
  becoming drags; unpinned quick access consumes outside dismissal clicks, while pinned cards
  preserve multitasking. Shared Calendar, Task and Reminder components, account-scoped calendar
  colors, local-day all-day visibility and section navigation refine the card without changing
  domain ownership. See [desktop behavior](../design/pages/desktop-background.md).
- These are merged-source checkpoints. Source tests do not establish provider journeys, installed
  desktop behavior on every display configuration, or deployment of a particular release.

## 2026-10-11 — Public product, policy, and authentication pages merged

- [PR #237 — Add public product and policy pages](https://github.com/coopersully/personal-os/pull/237)
  merged at `933e5b8cf52abc908711e5910f8c3b161b975f52`. The public landing page and seven
  product/policy documents render without an account or JavaScript. Dedicated authentication
  routes preserve safe return destinations; SMS enrollment retains the consent version accepted
  on its verification challenge.
- Final source head `b4511c839de50a8baadfa79602a865947ed357c7` passed repository contracts,
  lint, Node quality, browser acceptance, both selected desktop jobs, infrastructure checks,
  and required CI. This supersedes the incomplete branch verification state recorded below;
  those earlier failures remain historical evidence, not the final release gate.
- Public-page reachability, deployed enrollment screenshots, actual HELP/STOP/START behavior,
  sender registration, and provider approval require their own evidence. Merge and source
  checks do not satisfy the [messaging submission gates](../engineering/public-documentation.md).

## 2026-10-11 — Explicit workspace agent execution

- Added typed MCP paths for shipped Mail, Tasks/Reminders, Calendar, Finance and shared settings,
  source and host-recovery operations. The [tool dictionary](../engineering/workspace-agent-tools.md)
  is generated from actual discovery; the [execution matrix](../engineering/workspace-agent-execution.md)
  records local MCP-to-API-to-PostgreSQL evidence rather than registration-only claims.
- Explicit opt-in execution scopes plus owner-enabled bypass permit registered Mail send/reconciliation,
  rule activation, Finance execution and settings operations. Existing grants are unchanged; agents
  cannot change bypass, their own permissions, provider login/MFA or owner security settings.
- Agent approvals retain their actor and approval source. Migrations `0110` and `0111`
  add approval provenance and encrypted hosted-bank handoff state after the published history.
- Hosted bank start persists its attempt and receipt before provider work; failures stay inspectable
  and replay never repeats an uncertain provider request. Explicit source sync preserves agent
  initiation in audit and revalidates consent atomically with its claim.
- Hosted bank completion preserves exchange state and commits account attachment with its terminal
  receipt. Provider login/provisioning and live external effects remain unverified by local tests.
- This supersedes historical MCP no-send and actor-only restrictions for the explicitly registered
  operations. Autonomous Mail maintenance still does not compose/send; response briefs remain
  non-transmittable. See [capability boundaries](../engineering/workspace-agent-capabilities.md).
- Implementation evidence does not establish production deployment or exhaustive input-variant coverage.

## 2026-10-12 — Connector capability recovery and monitoring merged

- [PR #241 — Keep connector capabilities recovering and add production monitoring](https://github.com/coopersully/personal-os/pull/241)
  merged at `72ad1841c109b9a40efcfea95a49c0e4083030d8`. This supersedes the branch-only
  delivery label; the earlier candidate's validation counts below remain historical evidence.
- Calendar and Mail now retain independent health, freshness and retry state. Healthy siblings
  continue while failed capabilities wait for recovery; prolonged retries become visible service
  attention. Google quota/permission errors are distinguished, refreshed sync credentials persist
  before subsequent requests, and notification listeners defer account health to the fenced sync.
- Connections display per-service health and last success. Domain source health, reconnect review
  tasks and Calendar stewardship use the relevant capability's state.
- Added read-only Mac production diagnostics and an optional Grafana Cloud Free collector/dashboard
  for container resources, sanitized API/connector events and health probes. A Cloud Free stack was
  created on October 12; production collector installation, live ingestion and alert delivery remain
  operator acceptance, not shipped production claims. See the
  [monitoring runbook](../../deploy/observability/README.md).
- Local validation: 3,779 tests across 359 files pass; coverage is 96.77% statements/lines,
  95.54% functions and 94.01% branches with unchanged thresholds. Type checks and production builds
  pass. Browser acceptance passes 80 tests with two intentional mobile skips; all 42 Mac production
  tests pass. The pinned Alloy configuration and actual log-pipeline privacy checks pass. An unrelated
  UI test's screen-loading waits now match adjacent tests after exposing contention-sensitive failures.
- The branch was updated to current main and its additive migration moved after published history
  as `0112_connector_capability_health`. The validation counts above describe the October 11
  candidate; current-candidate shipping verification is recorded separately.
- On October 12, the operator console confirmed Google OAuth publishing status **In production**
  after completing nohmi branding with the live homepage, privacy and terms links. This removes
  Testing status; it does not establish Google verification, restore expired grants, or prove
  deployment of these application changes. Existing expired grants need one reconnect.

## 2026-10-10 — Finance history, continuations, and settings recovery merged

- [PR #229 — Expose Finance review history and exact evidence](https://github.com/coopersully/personal-os/pull/229)
  merged at `2b45e83f`; [PR #235 — Complete Finance answers and host continuations](https://github.com/coopersully/personal-os/pull/235)
  merged at `11e57410`; [PR #233 — Recover settings saves and modularize review and Finance services](https://github.com/coopersully/personal-os/pull/233)
  merged at `2d957702`. This checkpoint supersedes branch-only delivery status in the October 8
  history and October 9 continuation entries. Their original validation notes remain historical.
- Finance history exposes bounded, owner-scoped case summaries and exact evidence without changing
  active work. Transaction/account deletion retains immutable review evidence; user deletion removes
  the archive. Published migration `0105` remains unchanged and `0109` upgrades deletion snapshots
  additively. See the [Finance page contract](../design/pages/finances.md).
- Canonical questions, exact app/SMS answers, notification discovery, signed prospective context,
  bounded categorization approvals and durable acknowledgments now compose with host setup and
  accepted-answer continuations. Durable receipts distinguish an accepted answer from completed
  maintenance, and uncertain provider or host submissions are not blindly repeated. See
  [Texting](texting-operations.md) and [automation hosts](automation-hosts.md).
- Finance notification links open its scoped Reviews flow. Assistant, Texting recovery and some
  MCP generated links still need migration; the accepted cross-workspace destination remains
  unimplemented. See the [current navigation boundary](../design/pages/reviews.md).
- [Settings recovery](workspace-settings.md) retains attempted changes after conflict or uncertain
  delivery, lets a person inspect current values and explicitly reapply against that exact revision,
  and fences account/session changes. Domain-owned review providers preserve aggregation and scope;
  Finance merchant extraction retains domain and transaction boundaries.
- Merge and source checks do not prove production rollout. Finance SMS remains disabled by default;
  separate real Codex/Claude post-session journeys, latency/usage and authorized SMS delivery remain
  launch acceptance requirements. Detailed verification belongs to each PR's final evidence record.

## 2026-10-08 — Finance review history read (branch implementation)

- Added owner-scoped, bounded keyset history reads for open, deferred, and resolved Finance Inbox
  cases, plus an exact evidence read. A foreign or invalid cursor fails without exposing another
  user's case; missing and foreign exact IDs share the same unavailable result. A new
  owner/time/ID index supports ordered pages; review-case records and answer semantics are unchanged.
- The shared Finance Reviews dialog discloses older case status and exact recorded evidence on demand, with
  bounded continuation and local retry states. Focused PostgreSQL and UI tests cover status,
  timestamp ordering, ownership, pagination, and exact evidence. Source transaction and account
  deletion retain immutable owner-scoped review evidence; the first published archive migration is
  upgraded additively. Full verification on the current base remains pending; this branch does not
  activate SMS, matching, or reusable User Knowledge.

## 2026-10-07 — Workspace layout, Finance configuration, and Mail recovery merge

- [PR #223 — Standardize workspace layouts and Finance configuration](https://github.com/coopersully/personal-os/pull/223)
  merged into `main` at `99ecac3d`. This is the merged-source checkpoint for the October 3–6
  branch entries below. Their original verification notes describe those earlier checkpoints,
  not the final merged verification result.
- Shared workspace navigation, header slots, bounded search, and saved display preferences keep
  controls consistent while domains retain record ownership. The
  [workspace layout contract](../design/workspace-layout-architecture.md) explains intrinsic chrome,
  pane versus page scrolling, and preserving a single control instance across responsive layouts.
- Reviews now opens in a workspace-scoped dialog or mobile drawer from the workspace attention
  alert, workspace Settings header, or workspace search. The underlying page stays in place; domain actions retain
  their authority and revision checks. This supersedes the October 1 Today-owned `/reviews`
  placement: `/reviews` falls back to Account, and the old queue component is retained but not
  routed. Some notification and agent producers still emit legacy links that land on Account;
  generated-link migration remains incomplete. See the
  [Reviews contract](../design/pages/reviews.md) for exact links, this limitation, and recovery.
- [Finance](../design/pages/finances.md) includes editable configuration, partial-read recovery,
  scalar saves on blur or selection, complete collection-row saves on leaving the row, compact
  transaction cards, responsive details, category/context editing,
  and saved display/group preferences. Configuration remains separate from explicit budget
  preparation and record-checking operations; incomplete evidence is not silently filled in.
- [Mail](../design/pages/mail.md) includes authenticated attachment preview/download with bounded
  provider reads and cancellation, maintenance recovery within Reviews, and preservation of
  unresolved questions across scoped runs.
- The PR records a full local verification pass at `7c362cf5` (3,371 unit/integration tests and
  64 desktop/mobile acceptance tests, with two intentional skips) and successful subsequent
  hosted CI. These establish source verification, not production deployment, installed desktop
  acceptance, or live provider attachment access.

## 2026-10-07 — Public landing and authentication routes (branch implementation)

- The browser root is now a public nohmi product landing page with workspace introductions,
  user-control explanations, sign-up/login links, and all seven public documents in its footer.
- Login, sign-up, and password recovery have dedicated `/login`, `/signup`, and `/forgot-password`
  URLs. Protected deep links preserve safe local return paths; normal login opens `/today`.
  Existing email verification/reset URLs remain supported, including when already signed in.
- The installed PWA starts at `/today`; native desktop keeps its application entry point.
- Landing, guide, and policy pages share a shadcn navigation/header and subtle-tone footer.
  Shared gutters and section spacing align the workspace cards and document reading layout.
  The header dissolves at the top and becomes a translucent sticky pill on scroll, with Guide
  and Login links. The footer shows current-year Cooper Sullivan copyright and a decorative
  nohmi wordmark; operator/contact details stay in policy and support content, not the footer.
  Reviewed document content is pre-rendered through the same components to retain no-JavaScript access.
- All 24 desktop/mobile public-documentation and authentication-route browser checks passed,
  including direct sign-up, refresh/back navigation, and protected-page return after login.
- Shared-layout verification also passed 24 focused unit/UI tests, web type checking, and the web
  production build. Final full verification passed lint/infrastructure and workspace type checks,
  then encountered unrelated UI and migration timeouts. UI reruns passed (two used the existing
  CI timeout); the broad run was stopped after migration timeouts and is not a passing gate.

## 2026-10-07 — Public documentation and SMS disclosures (branch implementation)

- Added static, unauthenticated About/mission, product guide, Privacy policy, Terms of use,
  data/agent access, SMS enrollment/terms, and Support pages. Public operator/contact details were
  confirmed by the user. Sign-in and SMS enrollment link to those same documents.
- Public documents render without JavaScript; Vite directory handling and the PWA navigation
  fallback preserve document access. Desktop and mobile public-page browser checks passed.
- SMS consent now discloses message types, frequency, rates, STOP/HELP, optional enrollment,
  and policy links. Number changes reset the checkbox. Verification completion preserves the
  version accepted when the code was requested, including across deployments.
- All 25 focused texting UI/domain/database tests and 18 desktop/mobile public-page checks passed;
  sign-in checks also passed on rerun with visual inspection. Web build and type checks passed.
  `pnpm verify` completed lint/type checks but stopped at coverage tests: 3,370 tests passed and
  the existing Tasks lifecycle/Trash/restore test failed at its cancelled-task lookup. That test
  passed in isolation; the full verification gate is not green.
- Production publication, deployed enrollment
  screenshots, live HELP/STOP/START evidence, and Twilio approval are separate outstanding gates
  in the [submission guide](../engineering/public-documentation.md). No deployment or provider
  configuration was changed by this branch implementation.

## 2026-10-06 — Finance configuration and prerequisites (branch implementation)

- Financial setup loads a read-only, owner-scoped aggregate and shares autosaving fields with
  Finance Settings. Profile, Accounts and records, and Budget can be visited independently.
- Scalar/profile collection edits retain unknown versus explicit zero/None, serialize shared
  revisions, preserve newer drafts, and expose retry/reload beside failed fields. Payroll updates
  support optimistic conflict checks without a storage migration.
- Preparing the first budget and checking records remain explicit operations. Preparation can
  use partial information but retains incomplete/evidence and approval safeguards. Reopening a
  page does not execute the setup protocol.
- The Finance sidebar groups Money, Planning, and Manage. Budget links to a prerequisite screen
  when absent; records and useful cash-flow/wealth surfaces remain available. Settings search
  targets the shared fields directly.
- Focused API/database/UI checks and desktop/mobile setup persistence acceptance passed.
  The full verification command was stopped after 60 seconds in the deployment-drain scenario
  stage; full coverage/build verification is not claimed. This is branch work, not deployment.

## 2026-10-11 — Desktop background setup and pet quick access (merged source)

- [PR #218 — Improve desktop background setup and pet quick access](https://github.com/coopersully/personal-os/pull/218)
  merged at `6c6c4ab936ecc19e43956f6cbf6518f3235a683a`. It includes the shared readiness
  guidance described below and a single-window pet/card scene with cursor-selected anchors,
  pinning/resizing, configurable idle sleep, and optional closed-card shoo. Shoo defaults to
  disabled with Medium sensitivity and does not move an open card.
- Quick access has independent task/reminder windows and optional ritual cards. Finance's
  Next 30 days remains unavailable without scheduled-outflow evidence.
- This supersedes the earlier source/draft status checkpoints, preserving their design history.
  Source implementation and automated tests do not prove signed-installation startup, actual
  OS notification delivery, smooth pointer behavior, cross-application click-through, or every
  Dock/display/Spaces configuration. See [desktop background setup](../design/pages/desktop-background.md)
  for the remaining native acceptance gaps.

## 2026-10-05 — Desktop background setup (historical source checkpoint)

- Tracked by [COO-77 — Guide desktop background setup and macOS permissions](https://linear.app/coopersully/issue/COO-77/guide-desktop-background-setup-and-macos-permissions)
  and [PR #218 — Improve desktop background setup and pet quick access](https://github.com/coopersully/personal-os/pull/218).
- UI refinement removes the application-wide ritual setup offer, promotes Desktop pet to a
  primary Settings destination, groups desktop preferences by decision, and hides login server
  configuration behind a dialog. Ritual background navigation uses a compact, bounded action.
- Desktop and Pet settings now guide login startup, OS notification alerts, pet enablement,
  and morning routine readiness through the shared readiness dialog. Routine settings link
  back to setup. Pending login approval opens macOS Login Items directly.
- Settings refresh OS evidence while visible and on return from System Settings, preserving
  unsaved edits. Setup saves launch-at-login independently of those drafts.
- Local desktop verification after the main catch-up exposed a signed-out startup loop.
  Native updater status now survives API session expiry, keeping login reachable while
  authenticated query data is still cleared. Regression coverage exercises both paths.
- The existing resident runtime remains responsible for close-window operation and wake
  recovery. Explicit Quit still exits; there is no new persistent helper. Already scheduled
  OS notifications may outlive Quit.
- Signed-installation approval, login relaunch, and actual OS delivery still require native
  smoke verification; source checks do not establish those runtime capabilities. See
  [desktop background setup](../design/pages/desktop-background.md).

## 2026-10-05 — Calendar opening and Follow preferences (branch implementation)

- Calendar remembers an explicitly selected view in account-owned Calendar settings. Normal entry
  opens today in that view, following the current time by default; disabling automatic Follow
  opens the day at midnight. Explicit date/view/Follow links retain their navigation intent.
- Snap back to Follow can be disabled independently, with Precise, Balanced, and Generous capture
  ranges. Capture waits for scrolling to settle and uses a wider release range to prevent jitter.
- Migration 0095 adds the Follow preferences. Partial preference updates preserve omitted values;
  read defaults are not applied to PATCH payloads. This is branch implementation, not deployment evidence.

## 2026-10-03 — Workspace discovery (branch implementation)

- Added a shared Calendar, Tasks, Mail, and Finances header finder for domain records, settings
  fields, navigation, creation forms, and the existing review flow. Calendar accepts dates and
  weekdays. Mobile renders inline results inside the shared drawer.
- Server search scopes every source to its owner, searches beyond the current view, excludes
  deleted/trash records, and returns bounded previews with pagination. Mail includes older replies;
  hidden calendars and completed tasks remain discoverable. Review-source outages are disclosed.
- Added four revisioned workspace preference tables with an additive migration. Existing account
  timezone/day hours and domain-owned settings remain authoritative. No provider search or new
  external permissions are introduced.
- Search currently matches owner-scoped PostgreSQL projections using literal terms and full-text
  relevance ranking; it does not create a separate persistent search index. Production-scale
  latency has not been benchmarked. This is branch implementation, not deployment evidence.

## 2026-10-01 — Settings information architecture (branch implementation)

- Regrouped Settings into Account, Personal, Workspaces, and App. Security & access owns password
  actions and links to devices, workspace access, and permission-gated invitations. Connections
  links to connected agents. Secondary pages retain direct URLs, parent context, and field search.
- Moved unified Reviews to Today at `/reviews`; legacy settings links preserve query filters.
  Today and its mobile page list expose the queue. Domain-owned review actions remain unchanged.
- Mail leads with account health and rule configuration; Mail and Tasks expose existing versioned
  guidance. Rule activation still uses its signed-in preview flow, and pause checks rule versions.
  Calendar/Finance editors precede support sections; setup diagnostics are disclosed on demand.
- This records source changes on the UX branch, not a production deployment. No new provider
  capabilities, permissions, or storage model were added.

## 2026-09-29 — Morning and evening rituals

- Added account-owned ritual definitions, immutable daily snapshots, checkbox, short-entry, time, date, number, and multiple-choice
  responses, and an append-only escape history. Settings default to 06:00 and 21:00 in the
  selected time zone; an unfinished ritual remains available until the next enabled boundary.
- Added autosaving schedules and draggable steps in Morning and Evening settings tabs, with
  history filters, export, and deletion in a separate History and data tab. Full-screen previews
  replay today’s saved answers without changing account data. Valid entries save immediately;
  explicit completion requires every configured response.
- Added a resident macOS checklist with native blurred backdrops on connected displays,
  sky colors, sunrise/moonlight gradients, and bundled intro sounds. The shadow-free card
  resolves before the wordmark and supporting text fade in together; completion dismisses it
  upward while the backdrop fades. Delivery
  catches up after sleep and app restart without waking the Mac. Snooze lasts ten minutes; two
  prior confirmed snoozes for the same ritual within 72 hours trigger an explicit count-based
  confirmation. Every press, confirmation, cancellation, and skip is retained.
- Native offline responses use authenticated encryption with a Keychain-held key and are scoped
  to server and account. Restart recovery requires the same retained session credential. Late
  conflicts remain available for export/discard while later valid writes continue syncing.
  A seven-day server-resolved schedule avoids guessing future time-zone rules while offline.
- Tracking writes require a human session; legacy agent tokens gain no new scopes. Account
  invalidation destroys the private checklist window. Deletion removes ritual data and tombstones
  cached replay bodies that could otherwise retain deleted answers.
- Implementation and acceptance evidence are tracked in
  [the ritual plan](../implementation/plans/2026-09-29-morning-night-rituals.md) and
  [COO-62 — Deliver morning and night desktop rituals](https://linear.app/coopersully/issue/COO-62/deliver-morning-and-night-desktop-rituals).
  Source completion does not imply hosted rollout or replacement of the installed desktop app.
- Retry records retain compact operation receipts rather than copied private response histories.
  Replays preserve the original outcome while returning current account state; deletion removes
  legacy private snapshots without invalidating the other ritual’s compact receipts. Redacted
  audits distinguish settings, answers, and each terminal/escape operation.
- Settings exposes redacted native delivery failures and retry timing. Unknown/unavailable
  session state prevents presentation; switching servers clears the prior encrypted ritual store
  and credentials after pending changes are settled.

## 2026-09-25 — Canonical Finance position maintenance checkpoint

- Finance maintenance now consumes the registered canonical position reader for the run's exact
  window or current status month. Target scopes fail closed as unsupported instead of widening to a
  tenant-wide read.
- The projection step durably stores only the position revision, exact scope, and per-fact quality
  and public reason codes. Verification rereads the same exact scope and requires the same revision
  before it and newly published immutable period reviews carry the checkpoint; amounts, source
  references and provider details stay out of maintenance metadata.
- Any unavailable required position fact leaves the maintenance run explicitly blocked, so no
  maintained-period claim is produced from incomplete position evidence. Existing period reviews
  remain readable without the new checkpoint. A retry preserves the blocked run and starts a fresh
  read, direct replays validate the durable checkpoint before challenge or verification, and
  historical placeholder records fail closed and can recover only through a preserved fresh-run
  retry. Period review dates come from that checkpoint rather than the publication date, and
  publication fails closed if current status has advanced to another month.
- This slice does not apply budgets, publish notifications, request host continuation, add a
  migration, activate production behavior, or change legacy status arithmetic.

## 2026-09-23 — Canonical Finance position read registration

- Registered the canonical `PositionEvidence` producer at the authenticated read-only
  `/v1/finances/position` route and exposed the same bounded scope through the typed API client.
  The server derives the owner from the authenticated principal; callers supply only an ordered
  date window and an optional list of at most 100 account IDs.
- The Finance workflow manifest now advertises `readPosition` alongside the existing maintenance
  resume port. Invalid dates, foreign or unknown accounts, excess account scope and missing
  `finances:read` access fail closed.
- This registration does not change maintenance or status arithmetic, enable budget execution,
  publish notifications, activate host continuation, or add provider effects. Those integrations
  remain later Finance MVP slices.

## 2026-09-21 — Contextual Finance question source implementation

- Added the manual transaction-purpose producer, immutable typed answers, exact-reference resolver,
  HTTP route module/client and targeted transaction-context UI. Answers are accepted context and
  leave financial cases and transaction semantics unchanged.
- Migration 0089 adds private parent generations, question identity and immutable answer storage.
  Published migrations 0081–0088 are unchanged. Prospective context in 0085 remains separate.
- Added and registered a revalidated unified Reviews source reader and injected the contextual
  service into the application route composition. No MCP answer availability, SMS, host
  continuation, deployment or production activation is claimed by this source slice.
- Focused local PostgreSQL and UI evidence covers transaction admission, both lock directions,
  SET NULL/ABA, multi-item maintenance, exact replay, caller rollback and retry identity.
  Full verification and browser acceptance remain pending the shared verification slot.

This log records delivered vertical slices against the master plan. It does not imply that an epic is complete until all of its listed completion criteria are met.

## 2026-09-20 — Finance budget-policy management groundwork

- Strict policy contracts require explicit period, timezone, baseline, caps, directions,
  protections, rollover and gross-usage accounting terms. The pure evaluator compares supplied
  profile/plan/policy/evidence revisions and returns an exact hypothetical preview or denial.
- Resource changes, protected releases, missing or unqualified evidence, stale revisions and
  cap violations are denied. Previewing does not change baseline, plan or cumulative usage.
- Migration `0087` and the management service add explicit human-confirmed monthly baselines,
  draft policy versions, inactive revision proposals, immutable saved preview packets, and
  revision-checked disable/withdraw. Database triggers reject history/identity rewrites, composite
  keys bind exact plan and proposal lineage, and strict immutable JSON validators keep stored
  packets readable. Audit and idempotency receipts use owner admission followed by the shared
  profile mutex and sorted dependency key-share locks. No historical policy is inferred.
- Saved packets retain their original evidence; history reads calculate current stale/expired
  and lifecycle status separately; deleted candidate dependencies mark the packet stale. The
  [storage contract](../engineering/finance-budget-policy-management.md) records lock ordering
  and validator scope. Missing position and cumulative usage producers remain
  unavailable, including when a caller supplies plausible evidence or global bypass is enabled.
- Human-session management/read HTTP routes and typed API-client methods are registered. The
  source implementation represented here passed full `pnpm verify`, including 2,469 tests and
  28 desktop/mobile E2E checks. This verification does not establish production activation.
- Every result keeps `executionAvailable:false`. No automatic application, policy activation,
  usage ledger, scheduler, commit-time position fence, MCP capability, user interface, host or
  Texting activation is implemented.

## 2026-09-18 — Progressive Finance first-plan source implementation

- Setup reuses canonical profile facts and records optional planning answers as typed,
  provenance-bearing revisions. Unknown amounts and dates remain unknown; confirmed none and
  revision-bound skips are explicit. Profile edits, Inbox answers, and current legacy profile
  edits share the append-only canonical writer.
- First plans preserve stated obligations, debt minimums, priorities, goal contributions, and
  buffers. They disclose deficits without inventing cash or funding goals. Uncertain income,
  one-time resources, and liquid reserves do not silently become recurring plan resources.
- Migration `0084` adds profile/proposal lineage and skipped-question state without inventing
  evidence for historical rows. Approval checks the authenticated person and exact current
  profile/proposal revisions; global bypass does not grant agent activation authority.
- This is source implementation evidence, not production verification. Generated first plans
  remain incomplete while qualified position evidence is unavailable. Automatic activation and
  goal-aware period reviews remain later work; manual bookkeeping remains available.

## 2026-09-16 — Exact Finance work in unified Reviews

- Unified Reviews now includes pending Finance questions and approvals alongside open/deferred
  cases, account authorization repairs, and unverified historical-effect repairs. Stable IDs reference the existing domain records;
  no second work store or migration is introduced. Notes remain evidence on open cases.
  Historical repairs reuse authoritative effect identity and repair actions, deduplicate identical
  actions, and disappear only when the domain evidence helper confirms exact superseding evidence.
- Case, question, and approval links select exact owned work. Existing bounded question, approval,
  and earlier-review reads accept an optional validated ID before applying their limit. A stale or
  inaccessible destination never falls back to another actionable record. Existing Finance action
  handlers retain authority, evidence validation and idempotency behavior.
- Prospective context, the F0b answer port, matching, User Knowledge, and Texting routing remain
  later milestones. This change provides no production Finance or host-journey proof.

## 2026-09-15 — Finance workflow authority foundation

- Published strict, versioned Finance workflow contracts for position evidence, human work,
  outcomes, continuations, and the seven approved cross-domain ports. Only the existing canonical
  Finance maintenance resume route is registered as available; every other port reports
  `producer_not_registered` until its owning stream supplies a real implementation.
- Replaced two drifting Finance review-bypass controls with one revisioned account execution
  policy. Migration `0083` preserves aligned explicit legacy grants and resolves conflicts or
  missing legacy controls to OFF. Settings is the sole editing
  surface. Finance consumers read the global value; the former Finance endpoint and editor are
  removed.
- The shared evaluator permits direct execution only for exact registered, reversible Finance
  operations that are already policy-authorized and within the caller's scopes. Missing
  capabilities, missing information, blocked work, irreversible actions, and Mail, Calendar,
  Reminders, Tasks, and Goals remain unavailable, blocked, or review-bound as appropriate.
- Money evidence accepts canonical reason codes only, keeping provider messages and private source
  text outside cross-domain payloads. Review bypass never supplies budget activation authority;
  agent self-approval fails closed until an explicit Finance budget policy is registered.

## 2026-09-15 — Canonical Finance maintenance lifecycle

- The live maintenance intent now uses shared durable runs, staged candidates, complete evidence
  challenges, action settlement, verification and immutable period reviews. The old direct
  judgment/audit protocol is retired; existing clients must use the canonical start/resume contract
  and explicitly authorize `finances:maintain` when reconnecting.
- Question-bearing candidates publish a qualified review of the actual ledger after health refresh
  and verification. Unapplied proposals remain excluded, and setup stays incomplete.
- Historical runs, judgments, findings and economic effects remain unverified evidence. In-flight
  adoption preserves exact account/date scope and durable lineage; multiple-account runs receive
  an explicit per-account repair path. Unverified historical effects block maintained claims until
  supported canonical validation or an explicit later user decision.
- Setup completion requires its exact full canonical run, completed verification and the matching
  immutable review. Finance-local recovery handles accepted challenge handoffs and setup settlement
  after a crash. This source change does not establish production or external-host journey proof.

## 2026-09-10 — Complete target product doctrine reconciled

- Reframed nohmi as a user-owned autonomous exoskeleton with four core workspaces: Mail, Tasks,
  Calendar, and Finances; Today is their cross-workspace operating surface.
- Defined the direct UI, API, MCP orientation, maintenance, surgical, review, settings, and recovery
  interfaces for every workspace in [`workspaces.md`](workspaces.md).
- Accepted the target User Knowledge model: typed and versioned personal context, purpose-bound
  retrieval, semantic indexing, reinforcement, manual promotion, safe automatic promotion, and a
  strict separation between knowledge and action authority.
- Documented external scheduling as an invocation boundary: agent platforms own cadence while
  nohmi owns the workflow, knowledge, policy, durable state, questions, recovery, and result.
- Recorded that Tasks imports external provider commitments and becomes the authoritative working
  workspace; bidirectional provider sync remains possible future work, and the final label for the
  long-lived container above Projects remains unresolved.
- This milestone changes target documentation and agent guidance only. It does not claim that User
  Knowledge, unimplemented workspace maintenance tools, task import, or other target behavior has
  shipped.

## 2026-09-09 — Native macOS application and Mac production runtime

- The macOS 14+ app supports hosted and validated custom-server sessions, Keychain credentials,
  resident lifecycle, menu-bar and Dock behavior, launch at login, deep links, native notifications,
  WidgetKit Tasks and Reminders surfaces, an optional desktop pet, and bounded wallpaper work.
- Production moved from AWS application infrastructure to a dedicated Mac runtime with isolated
  containers, internal PostgreSQL, Cloudflare Tunnel, CI-gated continuous deployment, durable
  switching, recovery, and preserved database and encryption identity.
- Public app, API, and MCP health plus normal unattended main deployment were verified. Offsite
  backup and a physical host reboot remain owner-deferred operational evidence.

## 2026-09-07 — Unified workspace experience

- Mail, Calendar, Tasks, Finances, Today, setup, workspace switching, and common responsive states
  were consolidated around shared product interaction patterns.
- This shipped UI consolidation does not imply that every target workspace steward or maintenance
  workflow is complete.

## 2026-09-01 — Task organization foundation

- Tasks now has one protected Inbox, Lists, finite Projects, independently completable Tasks,
  revision-safe movement, lifecycle, planning fields, archive, and recoverable Trash behavior.
- API, typed client, web, MCP, audit, migration, and desktop/mobile acceptance coverage use the same
  canonical records.
- External task import, recurrence, durable maintenance, questions, learning, health, and review
  artifacts remain target work.

## 2026-09-01 — Finance playbook and budget buckets

- Finance gained a versioned server-owned expert playbook with source lineage, explicit
  uncertainty, and a hierarchy spanning cash-flow stability, reserves, obligations, debt,
  retirement, diversified investing, and a sustainable life.
- Budget buckets provide stable planning identities across plan revisions while preserving exact
  allocations and evidence.

## 2026-08-31 — Receipt-aware merchant review

- Ambiguous merchant review can perform an opt-in, bounded Mail evidence lookup for one Finance
  transaction without returning message bodies.
- Missing, partial, conflicting, disabled, or degraded evidence becomes a focused question rather
  than an invented categorization or merchant rule.

## 2026-08-30 — Agent texting lifecycle

- Account-linked agent texting supports verified US and Canadian numbers through one shared Twilio
  sender, encrypted phone identity, bounded conversation reads, revision-bound sends, delivery
  state, and authoritative provider opt-out behavior.
- Verification, consent ordering, duplicate callbacks, pagination, phone reassignment, uncertain
  sends, and webhook bounds have durable recovery and test coverage; real carrier and production
  callback behavior remain external operational dependencies.

## 2026-08-29 — Unified Mail and human-confirmed compose

- Made the combined Inbox the direct default, added unified Unread, Starred, Snoozed, Sent, and
  Drafts destinations, and moved individual provider mailboxes behind a collapsed Accounts control.
- Kept cached conversations usable while placing reconnect state directly above the message list.
- Added an end-justified floating plain-text composer, Reply and Forward entry points, durable
  autosave, exact-revision confirmation, and a Drafts recovery surface for uncertain delivery.
- Restored explicit Google `gmail.send` and bounded iCloud STARTTLS SMTP delivery with matching
  production egress. Provider ambiguity is never automatically retried.
- Kept delivery human-only: no MCP or autonomous stewardship send capability was added.

## 2026-08-25 — Mail workspace stewardship

- Added the owner-scoped Mail stewardship ledger for obligations, versioned dispositions,
  deduplicated questions, explicit rule proposals, durable feedback, and immutable reviews.
- Added `mail-playbook-v1` with six bounded professional roles, a renewable research registry,
  explicit authority tiers, a deterministic assessment engine, and status that reports Clean,
  Needs work, Needs your input, or Blocked without inferring intent from message prose.
- Added a recoverable seven-step maintenance turn on the shared lease/checkpoint substrate. The
  domain/API owns snapshots, assessment, reconciliation, approved-rule dispatch, review
  publication, verification, retry, and settlement; no external client automation was added.
- Added first-party status, maintenance, exact-thread surgical operations, learning feedback, and
  private response-brief APIs plus a typed client. Response briefs are permanently
  `transmittable: false`.
- Added the `/mail/review` workspace and exact-thread ledger controls, including immutable review
  evidence and honest revision-conflict refresh. The UI has no recipient/body composition,
  copy-to-send, `mailto:`, reply, forward, or send action.
- Added only two complete-workspace MCP intents—`get_mail_status` and `maintain_mail`. MCP remains a
  stateless one-call intent surface and owns no playbook, maintenance loop, retry, approval,
  learning, or completion judgment.
- Shared Integration changes were kept separate: owner-fenced connector rule-work dispatch,
  application route/navigation composition, deterministic QA states, and redacted Mail
  question/blocker projection into Today-owned Reviews. Shared Reviews never owns Mail mutation.
- At the time of this slice, Mail transmission was unavailable. This boundary was superseded by
  the 2026-08-29 human-confirmed compose slice; autonomous maintenance transmission remains unavailable. The later explicit MCP execution
  contract is recorded in the 2026-10-11 entry.

## 2026-08-25 — Mail no-send boundary

- Removed Gmail send authority, iCloud SMTP delivery, application TCP 587 egress, and every typed
  client, MCP, and web compose/send affordance. This historical contraction was superseded for the
  signed-in human Mail surface on 2026-08-29 and for explicitly authorized MCP execution on
  2026-10-11. Autonomous maintenance retains its no-send boundary.
- Retained an authenticated compatibility window for historical setup drafts: owners can list,
  export locally, or permanently delete them, while former mutation endpoints return a permanent
  `410 feature_unavailable` response.
- This contraction establishes the safety boundary for the approved Mail steward design; it does
  not claim that the stewardship ledger, maintenance turn, learning loop, or review artifact have
  shipped.

## 2026-08-27 — Trustworthy Finance account semantics

- Persisted provider account evidence separately from user-owned kind, planning inclusion, and
  ownership decisions, preserving explicit overrides across refreshes.
- Added filtered account discovery with ownership-weighted totals, exclusion and unresolved-owner
  disclosures, and normalized possible-duplicate warnings through the API client and MCP.
- Updated wealth reporting to apply those authoritative semantics and expose their trust state.

## 2026-08-28 — Honest, selective MCP previews

- Removed the generic nohmi MCP work surface and its scrollable JSON result panel from context,
  setup, ordinary reads, and uncurated previews.
- Added four typed, read-only Finance presentations for snapshot, budget, the current Inbox
  decision, and immutable period verification. Each retains the normal text and structured result
  for hosts that do not render MCP Apps.
- Kept financial meaning in the Finance API, preserved unavailable values instead of converting
  them to zero, bounded every rendered collection, and made malformed or mismatched results fail
  closed without financial values.
- Added light/dark host context, responsive semantic markup, keyboard-safe first-party links,
  size reporting, teardown acknowledgement, and focused JSDOM plus MCP discovery coverage.
- Interactive approval, universal dashboards, budget buckets, the opinionated Finance playbook,
  and receipt lookup remain separate approved work and are not claimed by this slice.

## 2026-08-23 — Provider-aware event conferencing

- Added unique Google Meet generation for events created on writable Google calendars using the
  provider's conference-data contract, while preserving pasted meeting links for local, iCloud,
  Zoom, Teams, Webex, Jitsi, Whereby, GoTo Meeting, Around, and Riverside workflows.
- Kept generation capability honest: Zoom and Teams generation require future dedicated provider
  connections and are not presented as connected merely because a URL can be attached.

## 2026-08-23 — Calendar stewardship foundations

- Added a server-owned Calendar playbook release and research registry, with a fixed 30-day prior
  and 90-day future assessment horizon and a 15-minute connected-source freshness boundary.
- Added stable, evidence-bound findings for source readiness, unsupported recurrence, direct timed
  busy-event overlap, active-profile buffer shortfall, and tentative holds. Private event prose,
  attendees, locations, raw provider payloads, and credentials do not enter the review envelope.
- Added owner-scoped durable findings, immutable Calendar reviews, input-fingerprint invalidation,
  and multidimensional status that blocks or reports unknown instead of turning partial evidence
  into a healthy zero.
- Added an authenticated Calendar schedule-health page and read-scoped typed API. It can assess and
  advise, but it cannot change events or provider state.
- This is slice 1 of the approved nohmi Calendar target. Durable maintenance runs, `maintain_calendar`,
  MCP wiring, questions, reusable rules, collaboration stewardship, and travel routing are not
  claimed as shipped.

## 2026-08-21 — Finance agent ledger stewardship

- Added one default-off, signed-in-user-controlled Finance setting that lets a
  scoped agent apply confident ledger changes without individual review. The
  same calls otherwise produce review; missing evidence always produces a
  bounded question.
- Added exact apply-or-review operations for profile, income, budgets,
  transactions, categorization, merchant learning, alerts, mixed purchase
  allocations, and internal reimbursement tracking.
- Added durable maintenance candidates, resumable paged preparation, the
  twelve-check ledger challenge, one-turn settlement, same-run verification,
  and immutable period reviews. Migrations `0060`–`0065` hold action reviews,
  allocations/reimbursements, candidates, challenges, and reviews.
- Added `get_finance_status`, `maintain_finances`,
  `get_finance_ledger_challenge`, `submit_finance_ledger_challenge`, and
  `get_finance_period_review` as the complete-workspace MCP flow while retaining
  granular surgical tools.
- Simplified the web workspace around Overview, Review, Transactions, Cash
  flow, Budgets, Subscriptions, Accounts, and Ledger health. Review shows
  questions first and one maintenance approval; cash flow exposes reimbursement
  progress; transactions support exact-cent mixed breakdowns.
- Kept provider connection/import, account administration, ambiguous transfer
  confirmation, review approval/dismissal, and the bypass setting outside MCP
  authority. MCP cannot move money, trade, pay bills, or file taxes.
- Remaining production evidence: final deployment and provider behavior still
  require production-equivalent observation; green local fixtures do not prove
  external provider availability.

## 2026-08-06 — Recoverable connector authorization and durable initial sync

- Replaced raw Google/X callback errors with no-store `303` redirects and owner-only, allowlisted
  authorization outcomes. Settings and Setup now show one plain-language result and one recovery
  action without provider payloads, codes, scopes, or identities.
- Added S256 PKCE for Google, durable thirty-minute authorization attempts, idempotent replay,
  issuer validation, exact granted-capability checks, and fail-closed partial consent that leaves
  existing accounts unchanged.
- Moved Google and iCloud initial synchronization onto coalesced database triggers. The one-minute
  scheduler drains those triggers through the existing fenced sync engine, while successful
  accounts retain the five-minute reconciliation backstop and bounded retry policy.
- Confirmed the production SSM Google client ID matches the authorized OAuth client and the client
  secret remains a secure runtime parameter. Provider push remains an optional latency layer; it is
  not required for correctness and must not be enabled without external watch/identity evidence.

## 2026-08-06 — Notification-driven connector convergence

- Added incremental Gmail history and capability-discovered iCloud CalDAV collection sync, with
  bounded pagination/multiget, explicit deletion evidence, opaque cursor fencing, and controlled
  full-reset fallback when a provider cursor is invalid or unsupported.
- Added durable Gmail and Calendar watch renewal, authenticated/deduplicated public notifications,
  and bounded iCloud IMAP IDLE change signals. Every signal coalesces into the same fenced sync
  engine; five-minute reconciliation remains authoritative.
- Added independent disabled-by-default production gates, exact-path WAF rate boundaries, privacy-
  bounded operational events, and alarms for subscription health, renewal lag, rejected delivery,
  trigger age, and sync freshness.
- Kept Gmail/Calendar push disabled pending non-secret evidence of the external GCP topic IAM,
  subscription OIDC authority/audience, Google publishing/verification, and production-equivalent
  delivery/reconciliation/renewal checks. Repository configuration alone is not marked as proof.

## 2026-08-05 — Actionable connected-account health

- Replaced raw Google/X response handling and blanket iCloud credential errors with a whitelisted,
  provider-neutral failure contract. Only positive authorization evidence asks a person to
  reconnect; unknown/provider transport text is never persisted or returned.
- Added durable failure category, recovery owner, attempt count, last-attempt time, and next-due
  time. Existing external-account errors migrate to safe automatic recovery without copying legacy
  text.
- Scheduled Calendar-only and Mail-enabled accounts every five minutes with bounded concurrency,
  fenced stale-claim recovery, 1/5/15/60-minute backoff, structured redacted observations, and
  CloudWatch failure/configuration alarms.
- Added Ready, Syncing, Retrying automatically, Reconnect required, and nohmi-owned service-attention
  states to Connections, plus direct Google/iCloud reconnect actions and Mail/Calendar callouts.
- Made SSM Parameter Store authoritative for both Google OAuth values and made production startup
  fail closed when either is absent.
- Hardened production deployment preflight and recovery so a rollout validates and pins the exact
  task definition whose unique Google secret references were inspected, proves a complete API drain
  before recovery, and cannot launch a stale or ambiguously configured candidate.
- Proved the hardened release on production task definition revision 64: API, MCP, web, secret
  references, execution-role authority, rollback, autoscaling, and iCloud scheduled sync were
  healthy. Existing Google grants were truthfully classified as revoked and reached Google's
  reconnect boundary without exposing raw provider responses.
- Kept Google availability incomplete for general users after live reconnect exposed Google's
  unverified-app warning. Provider publishing, restricted-scope verification, and the Gmail
  security-assessment gate are tracked in [issue #84](https://github.com/coopersully/personal-os/issues/84)
  and remain production release requirements rather than being inferred from valid credentials.
- Closed the infrastructure-evidence gap found during rollout: production deploy and hourly health
  now fail closed unless the exact live connector failure/configuration filters and alarms match
  their redacted patterns, metrics, thresholds, periods, missing-data policy, and notification
  routes. A separate inline policy gives the deployment role only read access to metric-filter
  metadata without coupling its apply to task-definition or edge-resource changes.

## 2026-08-02 — Agent-owned setup protocol

- Added one authenticated, server-owned setup plan with stable semantic steps,
  observed connection evidence, exact domain scope, required tools, approval
  ownership, and honest current/blocked/complete state.
- Exposed the plan through the MCP setup tool so a connected agent can inspect nohmi,
  ask only unresolved questions, save a draft, preserve signed-in approval
  boundaries, and re-read the plan after every state change.
- Split agent controls into Connected agents and Workspace access, with the unavoidable connection handoff plus supervised
  agent-owned setup. Skill installation and copied procedural prompts are now
  optional protocol details rather than required user work.
- Published the optional compatibility reference as v0.2.0 on the product's immutable
  website path and added narrow migration from the prior v0.1.0 website release
  and recognized official GitHub sources.

## 2026-07-29 — Reproducible agent handoff and core-domain readiness

- Pinned the official guided setup skill v0.1.0 source to one Git commit and added a
  checked release manifest plus version/revision/source contract for
  configurable self-hosted releases. The exact former official `main` URL
  migrates idempotently; custom mutable sources still fail validation.
- Made Agent Access readiness follow the selected Mail, Finance, Calendar, or
  Reminder domain through domain-owned adapters using existing APIs for
  material, profile, workflow, and bounded open attention state.
- Kept Mail first-class with rule review and durable-work detail while making
  Calendar preview-only, Reminder notification limits, and Finance signed-in
  review boundaries explicit.
- Separated successful empty state from loading and unavailable reads, disabled
  missing/unsupported guide domains, and derived agent authority from active
  connected-host scopes rather than the signed-in browser session.
- Reframed the recommended sequence as a host-agnostic copy handoff for Claude,
  Codex, and other compatible MCP hosts; nohmi did not claim one-click host
  installation.

## 2026-07-29 — Durable and recoverable Mail retention rules

- Added a durable work ledger keyed by account, provider thread, accepted rule revision, and action
  fingerprint. It records source/profile revisions, due and retry time, claim lease, attempt count,
  provider-effect certainty, terminal state, and only redacted failure details.
- Activation enqueues matching observed conversations and synchronization enqueues future matches.
  Gmail's bounded newest-thread page remains positive evidence only: previously observed older
  conversations are retained and stay eligible.
- Scheduled execution claims at most six conversations with two workers, revalidates the active
  rule, profile, retention preference, source, condition, and label destination, and coalesces
  compatible actions into one provider call. One-day recoverable Trash uses Gmail's dedicated
  Trash operation; no permanent-delete capability exists.
- Stale claims, timeouts, credential-persistence failures, and provider-success/local-commit
  failures enter exact thread reconciliation before any replay. Rate limits back off; rejected or
  exhausted work fails closed and creates visible account attention.
- Mail setup and Workspace access now expose pending, in-progress, reconciliation, failed, oldest-due,
  and last-completed automation state without credentials or message bodies.

## 2026-07-28 — Finance agent-guided setup and safe review workflows

- Added a Finance-owned guided context that combines owned account sources, ledger and review
  readiness, cash-flow context, human-only boundaries, and trustworthy suggested workflows with
  the shared durable Finance profile.
- Added a short Finance interview reference with explicit preference units, user terminology,
  source meanings, review cadence, thresholds, and safety constraints.
- Made categorization preview read-scoped and revision-guarded. Each accepted decision now commits
  its ledger change, evidence, review resolution, optional human merchant rule, and audit record
  atomically; below-threshold reviews are audited, proposal pages are cursor-paginated, and
  four-worker batches retain structured per-decision partial-result reporting without exhausting
  the database pool.
- Kept account/provider/import/profile/budget administration, permanent merchant rules, and
  ambiguous transfers behind interactive human review. The MCP surface is now proposal/read-only
  for ledger decisions, while the API retains actor attribution and defensive stale/policy checks.
- Agents can save Finance guidance drafts; only the signed-in Finance profile surface can activate
  one, with an owned source and exact profile version.
- Added Finance-owned readiness and activation presentation without expanding the shared Settings
  handoff.

## 2026-07-28 — Mail guided-setup expansion

- Added a credential-free Mail setup context that preserves account identity, mailbox roles and
  counts, freshness/error state, and Google-versus-iCloud automatic-rule capability.
- Added typed inbox-style, important-email, and safe noise-retention preferences. Noise defaults to
  review-only; recoverable Trash may use a user-chosen delay as short as one day.
- Preserved previously observed threads when provider sync returns a capped recent page. Archive and
  recoverable Trash rules remain preview-only until Mail has a durable due-work queue.
- Added source-derived important-email attention items with same-thread serialization and shared
  profile/attention/audit envelopes.
- Made the rule lifecycle explicit: proposed previews disclose their dated 200-thread window and
  truncation state, saved rules re-preview before signed-in Settings activation, fingerprint drift
  conflicts, and active matching behavior must be paused before editing.
- Audited Mail MCP annotations and descriptions, preserved structured results, and added
  per-conversation partial-failure reporting for bulk provider writes.

## 2026-07-29 — Shared attention ownership and concurrency

- Restricted generic attention creation to unlinked notes; Mail, Calendar, Reminder, and Finance
  material references now come only from domain-owned paths that validate ownership and derive
  source identity server-side.
- Added Finance transaction attention and source-linked categorization proposals without expanding
  the agent's categorization authority.
- Added integer attention versions and expected-version status updates so stale agents cannot
  overwrite newer refresh, resolution, or reopening state.
- Made delayed Mail run-summary create, refresh, and resolution emit redacted connector audits in
  the same transaction as the attention mutation.

## 2026-07-28 — Calendar agent-guided setup and evidence proposals

- Added a dedicated Calendar setup interview for source meanings, default writable destination,
  hard/flexible commitments, time zone, busy-block privacy, buffers, and automatic-creation
  evidence.
- Added a Calendar-owned strong-evidence candidate and preview contract with payload fingerprints,
  possible exact-match hints, profile-alignment checks, provider-effect disclosure, and explicit
  unverified-source status.
- Calendar MCP discovery now exposes source capability and sync state, clarifies external provider
  effects for every mutation, and routes ticket, booking, registration, and explicit-acceptance
  evidence through proposal-first tools.
- Direct mutations require source and independent block revisions, report completed,
  indeterminate, and pending provider effects through API, MCP, and redacted server observations,
  and direct the caller to synchronize before retrying.
- Calendar-owned attention derives and refreshes event provenance without copying notes. Active
  profiles return to draft when a referenced source disappears or the default loses write access.
- The bounded proposal path does not apply caller-supplied evidence, scan Mail, send invitations,
  create recurrence or buffer events, or rearrange existing commitments. Durable verified intake,
  idempotent apply/repair, and Mail-to-Calendar ingestion remain integration work.

## 2026-07-29 — Mail-to-Calendar intake prerequisite

- Added a durable, idempotent source handoff for provider-projected calendar MIME attachment
  metadata with exact account/message/part identity, cached-source fingerprint, and redacted audit
  provenance.
- All current intake remains `provider_projected_unverified` and `preview_only`; cached prose,
  attachment metadata, caller classification, and setup preferences cannot authorize Calendar
  creation. Mail setup explicitly reports automatic creation disabled.
- Reserved server-owned evidence kinds and durable lifecycle states for a follow-up authenticated
  paired-iTIP verifier and Calendar executor. Per-message provider labels/revision, explicit MIME
  part versus attachment-body identity, and a deliberately non-authoritative OAuth account-address
  hint preserve the Google SENT-reply verification seam; the verifier must fetch Gmail profile
  identity. No event creation, provider write, rule preset activation, or MCP task machinery is
  included.
- Bound iCloud identities to mailbox UIDVALIDITY plus UID, reconcile Gmail message disappearance
  only from explicit complete-thread responses, and fence projection with persisted connector sync
  generations, including inline rule effects and their local/audit projection. Mailbox reset, source
  deletion, capability transitions, and reordered old sync responses therefore demote, serialize,
  or fail closed instead of preserving stale authority.

## 2026-07-28 — Agent-guided setup and shared assistant contracts

- Added versioned domain profiles for durable preferences, source meanings, user-defined categories,
  and operating instructions across mail, calendar, reminders, tasks, finances, and goals.
- Added one cross-domain attention-item structure for important information, upcoming commitments,
  follow-ups, and post-run summaries, with source attribution and audit history.
- Established a common rule envelope while leaving conditions, actions, and execution inside each
  domain. Mail is the first executable rule slice, with exact previews, delayed actions, scoped
  accounts, optimistic updates, and explicit activation policy.
- Migrated existing Mail rules through an expand/dual-read transition so older instances and
  existing rows remain safe during rollout; legacy columns can be contracted in a later release.
- Added matching API-client and MCP verbs plus the installable guided setup skill. Its short adaptive
  interview saves drafts first, previews exact candidates, and requires explicit acceptance before
  automatic behavior becomes active.
- Added a deployment-aware agent connection handoff to account setup and Settings:
  users can copy the remote MCP URL, install the guided-setup skill, choose a
  domain starter prompt, inspect Mail readiness, and manage connected hosts.

- Made remote OAuth the primary host connection with named, plain-language
  consent and the complete supported scope set, including `mail:write`; retained
  purpose-built personal-token presets as an advanced local fallback.

## 2026-07-27 — Immediate, resumable account setup

- New accounts enter a persistent guided setup immediately after registration,
  while established accounts remain uninterrupted.
- Added workspace-driven progressive disclosure for Google, Apple, and Finance
  connections, with a durable Exit setup action available throughout.
- Reused the production iCloud and Plaid connection paths and limited Google
  OAuth scopes to the Calendar and Mail services selected by the person.
- Preserved setup progress and the safe return destination through provider
  OAuth, then rendered the real connected account data on return.
- Documented setup as progressive configuration rather than a product-tour
  carousel in the design system and page contract.

## 2026-07-20 — Finance wealth and budget grounding

- Added a typed wealth summary to the API, client, and MCP: net worth splits cash, investments, debt, and other assets; annual income excludes transfers.
- Added account-kind persistence and a budget setup context that presents monthly income, planned limits, and remaining capacity instead of guessing from transfers.

## 2026-07-21 — Finance intelligence, cash flow, and accountable automation

- Added effective-dated financial profiles, stated-versus-observed income provenance, inferred income streams and recurring obligations, in-app alerts, and conservative cash-flow forecasts.
- Kept categorization, recurring detection, and transfer reconciliation evidence-led: uncertain candidates are visible in the review queue, and repeated user confirmation—not a single agent guess—builds automation confidence.
- Added the shared finance API-client and MCP surfaces for ledger health, transactions, categories, budgets, merchants, review decisions, wealth, cash flow, recurring payments, and alerts. The MCP adapter contains no independent finance policy.
- Added budget pace data and the overview contribution-style graph with complete calendar cells, muted blanks, week/month/year views, and restrained ahead/behind colors.
- Consolidated the branch-only Finance migrations 0016–0020 into `0016_finance_intelligence.sql`, retaining the confidence and transfer-review backfills before the migration chain reaches a shared branch.
- Documented the feature boundaries, ledger invariants, income provenance, forecast ordering, agent limits, and migration rule in [ADR 0003](../architecture/0003-finance-intelligence.md).

## 2026-07-20 — Finance transaction ledger clarity

- Replaced transaction cards with a sortable TanStack table: one transaction per row, localized dates, readable direction and amount labels, and an inline review action.
- Established server-side ledger sorting and opaque cursor pagination across the typed API and web client. The default is newest first, sorting resets the page, and table rows stay single-line until their details are explicitly opened.
- Added unambiguous signed amount treatment: income is green with a plus sign, expenses are red with a minus sign, and transfers remain neutral.
- Added a visible merchant-entity cue: a check means the transaction is linked to a canonical merchant, and a question mark means it still needs an entity match.
- Translated provider category codes to human labels in the ledger; raw values such as `TRANSFER_OUT` no longer reach the user-facing table.
- Corrected confidence storage to basis points, added a migration for the prior percentage-point rows, and kept the typed client contract at a safe 0–1 value. A 9,500-basis-point provider signal now appears as 95%.
- Recorded these ledger behaviors in the experience standards and added API/UI coverage for the conversion and the new table cues.
- Verification includes lint, type checks, focused Finance/API/UI coverage, and desktop/mobile E2E. The repository uses its documented 95% statements/functions/lines and 94% branch coverage floor, supplemented by targeted tests for Finance safety paths.

## 2026-07-18 — Today clarity and completed-work integrity

- Reworked Today around a single glanceable flow: current activity, immediate next event, remaining commitments, then later schedule details.
- Moved completed reminders into a collapsed **Done today** history and kept the open-work count limited to actionable reminders.
- Enforced the same rule in the Daily Brief service: completed reminders cannot appear in `overdue`, `today`, or `anytime` automation output.
- Added API integration coverage for the completion exclusion and UI coverage for expanding completed history/reopening an item.
- Verified with the local runtime and the focused API/web regression suite. Generated shadcn primitives are excluded from product coverage; shared product compositions remain covered by the repository floor and focused behavior tests.
- 2026-08-30: Added receipt-aware ambiguous-merchant review. Amazon, Walmart,
  CVS, and other mixed retailers remain transaction-specific; optional bounded
  Mail evidence is sanitized and review-only, with a person question when it
  is absent or ambiguous.

### Finance context capture foundation

- Added the internal zero-link context adapter: immutable capture revisions, exact historical
  receipts, revision-checked replacement/cancellation, and synchronous expiry on current read.
- Migration 0085 enforces same-tenant pointer/snapshot integrity and snapshot update rejection.
  Capture provenance identifies a server-owned snapshot; expected amounts do not create money.
- The opt-in user admission fence preserves standalone failure receipts and caller-owned transaction
  atomicity. Existing Finance writers retain their previous helper behavior.
- This source slice does not register HTTP/MCP/SMS operations or ship matching, work answers,
  disputes, reopening, connector evidence intake or production activation. See the
  [capture contract](../engineering/finance-context-capture.md) for exact authority and transaction rules.

## Desktop distribution and updates — source implementation (2026-09-30)

The desktop distribution branch adds a launch-time update gate, background
checks on reopen, explicit restart confirmation, and a shared Downloads surface
using validated GitHub release metadata. Release tooling creates separate signed
Mac architecture artifacts and a stable updater feed only from final notarized
bundles. The production API default and account identities remain unchanged.
See [release operations](../releasing.md) and the
[specification](../implementation/specs/2026-09-30-desktop-updates-design.md).
This source implementation is not evidence of a published installer: signing
credentials and an installed old-to-new upgrade smoke remain required.

## Contextual review flow — source implementation (2026-10-02)

Workspace alerts and workspace Settings headers now open one shared responsive
dialog/drawer. Decisions retain domain-specific actions and version checks; progress
advances only after the open-work source confirms resolution. Later leaves work
outstanding. Duplicate navigation entries are removed and legacy review links
redirect into the flow. The earlier review grid remains in source but is not routed.
Source repairs that require their original editor keep an explicit source link.
See [review interaction standards](../design/pages/reviews.md).

## 2026-10-07 — Workspace settings consolidation

- Isolated typed settings contracts and API/web modules from workspace search; resolved defaults
  consistently without read-time writes and unified preference mutation/cache behavior.
- Added Calendar week-start and event-duration defaults, Task capture-list and completed visibility,
  and durable Finance display-account selections with owner validation.
- Exposed existing Mail and Calendar profile controls without duplicating domain records or
  bypassing rule approval; added Finance notification inheritance and audited override reset.
- Preserved account-wide policy, versioned Finance facts/budgets, source semantics, and transient
  URL/device state boundaries. Validation evidence is recorded with the change, not implied by this
  entry as a production deployment claim.

## Finance answers and host continuation — source implementation (2026-10-09)

The consolidated completion branch adds immutable case-owned maintenance question issuance,
shared app/SMS answer consumption, exact question and answer retention, and a durable accepted-answer
continuation outbox. Automatic Finance notification discovery uses bounded owner-scoped pages,
current-work checks, existing consent/disclosure/quiet-hour policy, and at most three reply bindings.
Rediscovery repairs publication failures without reissuing consumed question authority.

Finance settings prepares tenant-bound Codex or Claude setup and shows waiting answers, observed
host health, revoked connections, and unconfirmed delivery. Hosts use the original live maintenance
grant to read accepted evidence and resume one case-scoped canonical run. Claude routine session
creation is recorded separately from maintenance completion; uncertain fires are not repeated.
Migration `0106` owns issuance and answer invariants; `0107` preserves OAuth connection identity and
adds isolated encrypted host credentials and continuation bindings. Source deletion retains exact
questions and answers; account deletion is distinct from the user purge that erases their archive.

This entry records the completion implementation and its limits. The pull request records exact
integrated verification and merge evidence. Production SMS activation and separate real
Codex/Claude unattended latency, usage, and completion trials are not certified by this source.

The same completion branch adds explicit signed `Finance:` prospective context capture,
receipt-confirmed durable SMS acknowledgments and a narrow reversible categorization approval
port. Migration `0108` preserves the immutable inbound claim and adds a separate completion ledger
with owner-scoped message/context provenance. The real existing categorization writer, Finance
mutation receipt and Texting binding consumption share one transaction. Stronger decisions remain
in the authenticated app. Source tests cover no inferred financial fields, restart/uncertain-send
deduplication, exact approve/reject replay and stale or stronger proposal refusal; integrated release
verification is recorded in the pull request. Host delivery serializes case answers and checks the original
schedule-bound grant on resumed runs and challenge submission.

Independent edge review repaired terminal continuation projection after resume, dispatch
revalidation during concurrent polling, stale submitting delivery visibility, per-routine credential
failure isolation, and cursor pagination. Explicit audited human recovery can release an uncertain
pending delivery or move a nonexecuting waiting run to a live polling Codex host; execution leases and
original binding/timestamp fences prevent silent adoption. Focused host regression tests exercise
these transitions. Receipt-confirmed acknowledgments also distinguish accepted replies from stale
approvals for which no decision was applied.

The completion branch also recovers a host-accepted session that never invokes nohmi: after the
routine's declared maximum latency (at least two minutes), a person who checked the host can
release each still-pending answer without a maintenance run. Coalesced sibling answers retain
independent fences; an observed run or unreleased pending sibling prevents a replacement fire.
Original session identity remains in the audit. Handoff diagnostics record only correlation ID,
claim count, duration and a safe outcome code; logging failure cannot undo a committed handoff.
The migration journal contract includes the separate SMS completion ledger, and disabled
notification publication has an explicit typed unavailable result.

A saved contextual answer's exact app link can reopen its owner-scoped read-only result after it
leaves outstanding work. Browser acceptance creates a real manual transaction and context question,
checks answer replay and unchanged ledger values, and checks another owner's access is refused.
Full integrated verification remains required before release.

Final integration repairs isolate the ordered context, acknowledgment, host and notification phases:
a failed phase does not starve the others, and the pass still reports failure. SMS context scanning
excludes revoked/old-epoch admissions and processes healthy owners despite transient lock failures;
invalid admission never produces an acknowledgment. Ending a host schedule erases its encrypted
trigger credential. Routine fires claim one exact case answer, leave sibling cases pending, and
allow a new answer to wake only the same original idle waiting case. Moving an existing waiting
run is limited to a polling Codex schedule; event-only Claude routines need a fresh answer event
and are not offered as silent recovery targets. Source links preserve the exact case identity.

The consolidated Finance completion branch also gates pending question reply admission with the default-off Finance SMS switch. Verified disabled-rollout app composition leaves contextual and canonical replies pending without receipts, answers or continuations. Terminal admission results preserve policy/authority/delivery reasons, and ordered reconciliation reports fixed stage identifiers and validated failure counts without provider text. Focused regression evidence covers these behaviors; the pull request records the exact-main full verifier.

Final host binding validates the Claude API trigger identity before activation. Successive replyable Finance notifications preserve the existing live reply namespace and direct additional work to app review, preventing duplicate item numbers without retargeting delayed replies. Focused regression verification covers both repairs; integrated full verification is recorded in the pull request.

### Ritual history filtering and outcomes

History now offers inactive dashed filter triggers, active chips first, and distinct
filter/sort icons. Entry summaries separate required/optional completion, show applied
snoozes and written answers, and put interaction telemetry behind disclosure.
`GET /v1/rituals/history` accepts optional `status`, `search` (literal, up to 200
characters), and `sort=newest|oldest`, returning `total` alongside stable cursor pages.
Ownership/scopes are unchanged; search and sort occur before pagination, including
for All Time. No new persistence schema or external service is involved.

### Configurable history data view and shared filter treatment

Ritual History now composes a shared TanStack/shadcn table with optional answer,
outcome, scheduling, and timezone columns; required/optional counts and confirmed
snoozes remain independently readable. Users can configure visibility, order, width,
density, and wrapping on this device, inspect details, select the current page, and
export the page or selected rows as CSV. Mobile renders labelled records. Server
search/filter/sort remains ahead of bounded cursor pagination with selectable page
sizes. Shared filter/sort triggers now cover Tasks, Finances, Reviews, Today, workspace
search, and Calendar/Mail account sources, retaining their domain query behavior.
These are source implementation claims, not a production deployment claim.

### Settings acceptance repairs

Inline planning-time validation now associates errors with the visible editor and retains a
rejected choice through popup closure, blur, and refocus. Ritual settings search opens an
existing step editor and falls back to its visible controlling setting without creating steps.
Wallpaper compound choices adapt to their actual column width beside the sticky preview;
ritual cloud canvases remain viewport-sized while scrolling their repeated texture internally.
Acceptance scenarios use the visible shadcn controls and verify persisted optional/day rules,
recovery, internal option containment, and card/footer bounds after the entrance animation.
These are source changes; production acceptance remains part of delivery verification.

Ritual progress-load failures now use Sonner with an explicit retry and show an unavailable
value rather than a false zero. A recovered ritual-settings conflict dispatches autosave
with the latest authoritative revision, including when refreshed fields are unchanged;
server compare-and-swap and local draft rebasing remain in force. Added regression cases
cover failed refresh recovery, reduced-motion clouds, data-view controls and form editors.

## 2026-10-29 — Public campaign integration candidate

- Reconciled the figure-led company landing page, independent workspace guide routes, screenshot walkthroughs and static product UI examples with current app/session routing. Existing account controls, auth forms and signed-in workspace behavior remain owned by their current implementations.
- Retained the adapted cursor and vivid solid workspace identity treatment. Campaign nature scenes, figure silhouettes and device screenshots are locally hosted.
- Excluded the historical optional premiere capture fixture: current Finance demo enrichment invalidates its fixed category assumptions. The original source remains in `b397f08f`; campaign captures do not certify live actions or provider behavior.
- This is a review candidate, not a claim of merge or production deployment. Current-candidate independent review, verification and release evidence remain required.

## 2026-11-07 — Native Finance implementation candidate

COO-210 — Mobile Finance adds the approved five native destinations: Overview,
Spending, Plan, Accounts, and Assistant. The Expo client now reads Finance through
the shared typed API: monthly spending, expected occurrences, account balances and
details, scoped/paginated transactions, budget allocations/resources, wealth/goals,
existing review cases, conversation history, and recorded activity. Category and
notes edits retain the original transaction revision and distinguish applied,
review-required, and needs-input responses. The floating Save primitive is shared
with Tasks, and entity selection uses a searchable native sheet.

This is a local implementation candidate, not a production or TestFlight release.
Account/manual transaction/goal creation, budget proposal/approval interactions,
conversation sending, automation/profile setup editing, imports and correction
workflows, alternate spending visualizations, and preference parity remain tracked
under the same issue. No live financial records were modified for acceptance.

## 2026-11-09 — Native Today briefing (local implementation)

- Today now reads authenticated Tasks and Finance APIs instead of the sample briefing. It shows
  up to three attention items, chronologically ordered upcoming work/payments, and confirmed applied
  Finance agent actions. Task Auto ranking, owner-scoped queries, user-local dates, bounded previews,
  refresh feedback, partial coverage and canonical detail links are preserved.
- Shared record rows place descriptions below the entire heading/value line; Finance Activity,
  What changed and other Finance rows reuse that structure. Task container descriptions likewise
  use the width below their trailing actions. Settings rows retain centered label/value alignment.
- Focused tests and mobile types passed; the iPhone simulator verified live local demo reads,
  reminder and transaction navigation, refresh feedback, and Finance description wrapping. This
  does not establish production/TestFlight acceptance or live Mail/Calendar/monitoring coverage.

## 2026-11-09 — Native Finance fixture refinements (local implementation)

- Local Finance fixtures include realistic named institutions and full-color institution artwork,
  plus illustrative user/agent conversation history linked to an actual seeded transaction.
  Provider-shaped branding projections contain no usable credentials and schedule no provider sync.
- These fixtures demonstrate account recognition and conversation/attachment rendering. They do
  not establish a live provider connection, dispatch agent work, or change personal financial data.
  Production and TestFlight acceptance remain release-owner checks.

## 2026-11-09 — Native Today atmospheric sky candidate

COO-32 — Deliver the native Today workspace and connection health now includes the selected
Atmospheric wash hero. Desktop and mobile share solar/weather interpretation; mobile uses smooth
pastel gradients and haze above the opaque rounded briefing drawer. Foreground location is opt-in,
coarsened for weather requests, and never tracked in the background. Saved-location weather and an
honest time-only sky cover denied permissions, unavailable fixes, stale observations and outages.
See `docs/engineering/mobile-today-sky.md` for lifecycle, privacy and verification boundaries.
This is a local candidate, not a production or TestFlight release.

## 2026-11-13 — Native Finance account management (local implementation)

COO-221 — Manage Finance accounts on iPhone. Accounts opens a manual account form; account details
offer Edit account, Sync account, Review duplicate and Stop tracking account, and duplicate review
runs in the app instead of handing off to the browser. Every action uses existing Finance
endpoints, one toast from loading to the confirmed result, and a native confirmation before
tracking stops. Unknown outcomes never claim success: edits, stop tracking and duplicate
resolution retry under the same idempotency key, and an unconfirmed add looks for the earlier
attempt before writing again. Connecting a bank is not part of this change.

Focused Finance tests, mobile types and lint passed. This is a local candidate: it was not run on
a simulator or device, and it does not establish production or TestFlight acceptance.

## 2026-11-13 — Native Mail reading candidate

COO-230 — Read and search Mail threads on iPhone replaces the title-only Inbox and Mailboxes
screens with a unified inbox, a per-account mailbox list, an in-memory conversation reader and
server search.

- `GET /v1/mail/thread-summaries` returns thread rows without body text, recipient lists or the
  provider thread identifier, is `no-store`, requires `mail:read`, and pages after the last row's
  `(receivedAt, id)`. `GET /v1/mail/threads` and the web client are unchanged.
- The native lists cache summaries only. Message bodies are detail reads held while the reader is
  open and dropped when it closes.
- Search is typed in the shared workspace header, which writes the `mailSearch` route parameter
  on Mail and shows no sample results there; the list reads that parameter and searches the server.
- Further pages load as the list reaches its end. "Load more messages" appears only after a page
  fails to load.
- Triage, compose, reply, attachments downloads and rules are not included. This is a local
  candidate covered by focused tests; it is not a production or TestFlight release.

## 2026-11-15 — Native Mail read state and archive (local candidate)

COO-236 — Mark read or unread and archive Mail on iPhone adds those actions to each conversation
row and to the open conversation, through the existing `PATCH /v1/mail/threads/:id`. No route or
server code changed.

- Archive sends the conversation's mailboxes without its inboxes, as web does, and is offered only
  for a conversation in an inbox. Each write sends the displayed `updatedAt` as
  `expectedUpdatedAt`, which web does not.
- The change shows at once as an overlay and reaches cached summaries only after the API confirms
  it. A rejection or an unconfirmed outcome drops the overlay, raises one Sonner error and re-reads
  Mail. A response carrying `partialEffect`, a timeout, a lost connection and a 5xx are all
  unconfirmed.
- A confirmed Archive of a Gmail conversation offers a ten-second Undo that restores the previous
  mailboxes. iCloud offers none: the thread update moves the message to Archive but keeps the
  thread's provider identifier pointing at the inbox, so a restore returns success without moving
  anything. Restoring an archived iCloud conversation needs an API change and is not in this work.
- A confirmed Undo puts the conversation back in the loaded inbox without waiting for the read
  that follows, and an outcome is dropped if the session changes while pending reads are cancelled.
- After an unconfirmed outcome Mail is read at once and again five seconds later.
- Snooze, bulk triage, deletion, drafts and sending are not included. This is a local candidate
  covered by focused tests; it was not run on a simulator or device or against a live Gmail or
  iCloud mailbox, and it is not a production or TestFlight release.

## 2026-11-16 — Native Mail drafts, reply and send (local candidate)

- COO-237 — On iPhone, Mailboxes lists unsent nohmi drafts, including agent-prepared ones. A person
  can write a new message, reply to or forward a conversation opened from Mail, edit and save a
  draft, discard it, and send it. Only existing API routes are used; no server change.
- Sending needs an explicit review of the saved draft (sender, recipients, subject, message) and a
  second tap on Send message. It is reported as sent only when the API confirms it. After a failed
  or interrupted send the draft is read again; an unconfirmed message locks and is never re-sent
  automatically, and a draft the API marks for review can be recorded as sent or not sent.
- An interrupted draft create is not repeated blindly: the next save looks for the draft first.
- Not included: attachments. The draft API has no attachment field, so a file cannot be attached
  or forwarded from iPhone until the API supports it. Reply all and rich text are also not included.
- Focused Mail tests, mobile type checking and lint passed. Not observed in the iPhone simulator,
  and no message was sent through a real provider. This is not a production or TestFlight release.

## 2026-11-14 — Native task filters by List, Project and due shortcuts (local candidate)

COO-218 — The iPhone task filter sheet narrows global views (To-do, All, Upcoming, History,
Trash and search) by List and by Project, and adds Today, Tomorrow and Next 7 days due shortcuts
above the date pickers. Active choices show as removable chips with the list or project name; a
shortcut range is one chip.

- The query matches the web filters: a list or project sends `listId`/`projectId` with
  `kind: "task"`, choosing a list drops a project, and a shortcut sends whole-day `dueAfter` and
  `dueBefore` bounds in the planning timezone in place of a `due` state. A due date picked by
  hand also replaces the `due` state.
- A list or project browser and the Reminders view do not offer List or Project.
- No API, schema or shared-component change. The shortcut bounds are a mobile copy of the web
  preset maths; moving both to the shared domain package is a follow-up.
- A failed lists or projects read shows both rows as Unavailable with a retry, and a selected
  list or project that is no longer offered stays in its row, named as its chip names it, so it
  can be cleared.
- This is a local candidate covered by focused tests. The simulator check on To-do and All is
  outstanding, so the List and Project pickers opening over the filter sheet have not been seen
  on a device or simulator. It is not a production or TestFlight release.

## 2026-11-15 — Native header search across workspaces (local candidate)

COO-232 — The iPhone header search no longer shows sample results. Outside the pages that filter
their own list (Tasks, Mail, Finances Accounts), it lists real matches from the workspace search
route: Today searches Tasks, Mail, Finances and Calendar, grouped by workspace; Calendar and
Finances pages search their own workspace.

- No API, schema or client change. The mobile app calls `GET /v1/workspaces/:workspace/search`
  with `kind: "content"`, one workspace after another because the API admits one search per
  account and replaces a queued one.
- Failed workspaces are named in one Sonner error per search and the other groups stay; the list
  offers a retry and carries no failure copy. Empty results name the workspaces that answered.
- Include archive starts from each workspace's search preference and can be overridden per search.
- Results open existing screens. Mail has no conversation route, so a conversation opens Mail
  searched for its subject (cut to 200 characters), an archived conversation opens the mailbox
  list, and a snoozed conversation or one only in Sent or Drafts is not reachable from its
  result; a mailbox opens the mailbox list, not that mailbox. COO-259 tracks the conversation
  route.
- The sample detail route (`/detail/[id]`), the sample briefing and sample workspace screens and
  their fixtures are removed. The unlinked preview settings and monitoring screens remain.
- This is a local candidate covered by focused tests. It has not been run on a simulator or
  device against a live API, and it is not a production or TestFlight release.

## 2026-11-15 — Native task row details and archived search (local candidate)

COO-219 — iPhone task rows show reserved time and the owning List / Project, and honor the saved
row-detail preference for estimate, notes and tags. A task search honors "Include archived in
search".

- Row lines: title, urgency scan line (unchanged), a context line (reserved time,
  estimate), the List / Project on its own line, up to two lines of notes, then tag chips (five, then a count). Absent values render
  nothing. A row does not repeat a container its screen is scoped or filtered to.
- Search: with the preference on, a search without a fixed or chosen status sends `status: "all"`
  and, outside a list or project, a second read with `status: "archived"` whose matches are
  listed last under their own heading. A failed search raises one Sonner error; a failed
  archived read beside other matches offers its own retry. Cancelled tasks say Cancelled. To-do (fixed open status), History and Trash are unchanged.
- The preference notes no longer say the row-detail toggles configure only the web app.
- No API, schema or shared-component change.
- Verified by presentation and screen tests only. Not checked on a simulator or device.

## 2026-11-15 — Native task select-all, navigation counts and project header (local candidate)

COO-220 — iPhone bulk selection can select every loaded item that can change; Browse, Lists,
Projects and Archive show item counts; a project page shows the project's why and target date.

- Select all sits in the selection bar, takes the loaded changeable items up to the existing
  limit of 100 and drops a read-only pick. The selected count and the actions cover only
  selected items still listed. Bulk feedback stays one Sonner toast.
- Counts are the `total` of the query each destination opens, read with `limit: 1` through the
  existing task workspace route: seven reads for Browse, and one per list or project row or
  pinned card that the directory has drawn. Browse's Archive row counts containers from the
  loaded directories. An unread or failed total shows no count; failed totals raise one Sonner
  error. Counts re-read after a Tasks action, without holding it open, and on returning to a
  directory.
- The project header sits under the title, above filters and tasks.
- No API, schema or shared-component change. The Browse rows use a Tasks-owned row because the
  shared navigation row has no trailing value.
- Verified by presentation and screen tests only. The simulator check of bulk complete and trash
  after Select all is outstanding, and row virtualization bounding the count reads is a property
  of the device list that jsdom does not exercise. Not a production or TestFlight release.

## 2026-11-15 — Native Today includes Calendar and Mail (local candidate)

COO-240 — The iPhone Today briefing adds Today’s events and Mail beside Needs you, Coming up
and Handled for you.

- Today’s events reads the account’s local day from `GET /v1/events` and shows up to three
  events that are still running or ahead, then all-day events. A row opens the event detail.
- Mail reads open Mail attention items from `GET /v1/assistant/attention` and shows the three
  most important. A row tied to a conversation opens it in the Mail reader; other rows open Mail.
  Unread inbox mail is not listed; its count is a chip that opens Mail.
- Calendar and Mail join the existing refresh, focus and foreground reads and the one Today
  refresh toast. Each section states its own loading, empty, not-set-up and unavailable state, so
  one failed source leaves the rest of the briefing in place.
- No API, schema or shared-component change. Coming up still combines tasks, reminders and
  expected Finance occurrences only; events on later days are not in it.
- This is a local candidate covered by focused tests. It is not a production or TestFlight release.

## 2026-11-15 — Native Calendar event create, edit and delete (local candidate)

COO-239 — On iPhone a person can create an event from the agenda, edit it and delete it from its
details, and restore a deleted event from the delete toast's Undo.

- The app calls the existing event routes (`POST /v1/events`, `PATCH /v1/events/:id`,
  `POST /v1/events/:id/trash`, `POST /v1/events/:id/restore`). No API, schema or shared-component
  change; the root stack registers the new `calendar-event-edit` route inside the signed-in guard.
- Edit and Delete appear only for an event on a writable calendar that is not a mirrored busy
  block. Edits and deletes carry the event and busy-block revisions the person reviewed.
- Times are entered and saved in the account planning timezone. All-day events are sent as whole
  calendar days in the form each provider reads back.
- A write is reported as done only after the API confirms it. An unconfirmed result re-reads the
  calendar and is never shown as saved; an unconfirmed create is not retried without the person's
  confirmation because event creation is not yet idempotent on the server (COO-27).
- Undo after delete is offered only when restoring returns the same event; provider events with
  guests, a repeat rule or a meeting link are deleted without Undo and the confirmation says so.
- Guests, reminders, repeat rules, meeting links, blocking time and conflict review (COO-242) are
  not included. This is a local candidate covered by focused tests; the simulator check and a
  write against a real Google or iCloud calendar are outstanding. It is not a production or
  TestFlight release.

## 2026-11-17 — nohmi web links open in the iPhone app (local candidate)

COO-233 — The iPhone app can claim nohmi web links to a task, reminder, transaction, calendar
event or mail conversation and open the matching screen (Universal Links).

- The app validates a handed-over link against the configured web origin and a fixed list of
  record links, queues it, and opens it once signed in; a conversation opens in the shared Mail
  reader. Unknown links are rejected with one Sonner error. No API or schema change.
- Production configuration: the web app now ships
  `/.well-known/apple-app-site-association`, nginx serves it as JSON, and signed builds carry the
  `applinks:` associated-domains entitlement for their HTTPS web origin.
- `/plaid/return` is reserved in the association file as the bank sign-in return link for
  COO-234. The app drops it without reading its parameters; nothing uses it yet.
- Not in effect until three things happen outside the repository: the web change is deployed, a
  new signed build is installed, and the Apple App ID has the Associated Domains capability. See
  "iPhone Universal Links" in `docs/engineering/external-boundary-reliability.md`.
- This is a local candidate covered by parsing, opener, nginx and build-output tests. No link has
  been opened on a device or simulator; Apple's fetch of the file and the signed entitlement are
  unverified. It is not a production or TestFlight release.

## 2026-11-16 — Native Calendar blocks, conflicts and free-time check (local candidate)

COO-242 — On iPhone a person can block an event's time on their other calendars as Busy or
Details, change that or remove the block, see which events conflict with an event, and see
whether a proposed time is free while creating or editing.

- The app calls the existing block routes (`POST /v1/events/:id/blocks`,
  `PATCH /v1/events/:id/blocks/:blockId`, `POST /v1/events/:id/blocks/:blockId/trash`) and
  `GET /v1/events`. No API, schema or shared-component change; the root stack registers the new
  `calendar-event-blocks` route inside the signed-in guard.
- A new block starts from the saved busy-block privacy. Each change is reported as done only
  after the API confirms it, with the event and block revisions the person saw.
- After an unconfirmed block attempt the next one reads the event and the destination calendar
  first, and sends nothing when the block is already there, an unlinked copy would be
  duplicated, the calendar is hidden, or a read fails.
- Conflicts and the free-time check are computed on the phone from shown calendars with the
  Calendar review's overlap rule. The API has no free/busy read, so hidden calendars are not
  counted and repeating series are not compared. The Calendar review stays read-only and is not
  shown on iPhone.
- This is a local candidate covered by focused tests. The simulator check and a block written to
  a real Google or iCloud calendar are outstanding. It is not a production or TestFlight release.

## 2026-11-17 — Native Mail snooze and selection (local candidate)

- COO-241 — On iPhone, a conversation can be snoozed until a common time or any chosen day and
  time, Mailboxes lists Snoozed conversations, and a snooze can be ended from there. Touching and
  holding a conversation starts a selection of up to 50 that can be marked read or unread,
  archived, snoozed or, under Snoozed, unsnoozed together. Only existing API routes are used.
- A selection's action confirms each conversation separately. A partial failure says how many
  changed, keeps the unconfirmed conversations selected and offers Undo only for confirmed changes.
- Limits that need an API change: there is no route to end a snooze, so ending one records a
  snooze that has already passed; thread summaries do not carry when a snooze ends, so Snoozed
  shows no return time and an ended snooze cannot be undone.
- Changed on 2026-11-18 (see the refinement entry at the top): a selection holds up to 100,
  `DELETE /v1/mail/threads/:id/snooze` ends a snooze, snoozed conversations carry
  `snoozedUntil`, Snoozed shows return times and an ended snooze offers Undo. The two limits
  above no longer apply.
- Focused Mail tests, mobile type checking and lint passed. Observed in the iPhone simulator on
  the demo fixture: snooze from a row and from an open conversation, the Snoozed list, End
  snooze, selection, and a selection snoozed and undone. The fixture mailbox refuses provider
  writes, so a selection marked read or archived was seen only as a refusal. This is not a
  production or TestFlight release.
