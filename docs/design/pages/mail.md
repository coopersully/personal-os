# Mail

## Immediate job

Read and act on one unified mailbox while retaining clear source-account and provider authority.

The combined Inbox is the default and visually primary destination. Individual provider accounts
remain available as an app-bar visibility filter for troubleshooting and deliberate single-source
review, not as sidebar destinations or the normal way to use Mail.

Signed-in people may compose, reply, forward, and send plain-text messages. Every message is an
nohmi-owned durable draft, autosaved before an explicit final confirmation. Explicitly authorized
MCP callers may send an exact saved draft under the execution boundary below; autonomous
Mail maintenance has no send capability.

The current draft and provider-delivery contracts do not preserve rich text or outbound
attachments. Mail does not expose formatting or attachment controls until those capabilities are
durable from draft creation through provider acceptance.

## Delivery confirmation contract (simulated checkpoint)

The internal [delivery confirmation module](../../../apps/api/src/mail/delivery-confirmation.ts)
is a tested adapter seam for M5/M6, not a shipped composer, durable outbox or live sending path.
Existing plain-text draft/provider capability remains as described above. The module adds no route,
schema, provider connection, recurring schedule, rich-text control or outbound attachment support.

`confirmMailDelivery` freezes the owner, account, verified sending alias and authority revisions,
original parent, expanded To/Cc/Bcc, plain/HTML content, completed file byte hashes and metadata,
and server-side hold/expiry. The confirmation ID, confirmed-at, hold and expiry timestamps all
participate in the digest, including a separately declared immediate Undo duration when present. A future hold requires complete reviewed schedule terms or an explicit matching Undo duration of at most ten seconds. Numeric-only delayed holds fail closed at construction and hydrated pickup. Hydration checks finite timestamps and confirmed-at ≤ hold < expiry;
changed metadata requires fresh confirmation. Its ordered hash representation survives JSONB key reordering.
When supplied, `parent.transport` validates and binds the provider revision, RFC parent Message-ID,
ordered reference chain and remote thread ID into the detached snapshot and digest. A reply adapter
must load complete trusted transport evidence under the pickup fence and render only that confirmed
snapshot; a changed RFC parent or remote thread holds for new review. Legacy internal-parent fixture
seams may omit transport, so the type alone is not proof that reply dispatch is ready to activate.
Callers must authorize the principal, validate recipients/content, establish the verified identity,
finish uploads and show this exact snapshot before confirmation. The type alone grants no authority.

`MailDeliveryPort.transact` must supply the owner-scoped record and freshly validated draft,
identity, original-parent access and server time within the same transactional authority fence.
`pickupMailDelivery` verifies both stored and current snapshot hashes, keeps changed/revoked/unknown
material held for review and never replaces the sender or parent. Verified-but-unsupported sending
has a distinct `unsupported` hold reason. Cancellation verifies stored integrity before returning
any draft restoration identity. Cancellation and pickup serialize:
a successful cancellation returns the existing draft identity once, while successful pickup records
submitted and removes cancellation before provider I/O. The store adapter must actually restore
that editable draft, commit atomically and release the transaction before crossing the provider boundary.

`settleMailDelivery` distinguishes human confirmation from provider receipts. Proven acceptance
stores a provider receipt; proven absence of an effect may be failed; timeout or ambiguous acceptance
is uncertain. An uncertain delivery cannot be picked up again. A late accepted receipt may reconcile
the same claim without submission; a different claim cannot settle it. Crash detection and real
provider reconciliation remain required integration work. Before rollback disable the new dispatch
adapter and retain submitted/uncertain records rather than replaying them through the old sender.

The 32 simulated fixture tests cover exact-snapshot drift, file-byte changes, owner isolation,
revocation, unknown/unsupported evidence, hold/expiry metadata integrity, JSON key reordering,
cancellation restoration identity, cancellation races and receipt fencing.
They do not prove verified alias discovery, durable locking, upload authorization, Bcc MIME privacy,
plain/HTML MIME rendering, provider limits, scheduled delivery, cross-device restoration or real
one-delivery behavior. Keep live activation gated on those capabilities and the
[M5/M6 checklist](../../issues/master-plan/04-communication.md#m5--finish-a-reply).

## Connection health

- Mail uses the shared connected-account health contract; it does not interpret provider errors.
- A Mail-enabled account in `reconnect` produces one warning that names the affected account and
  links directly to Settings → Connections.
- Automatic retry and nohmi-owned service attention keep the last synchronized material available.
  They do not claim the password is wrong and do not display raw provider responses.
- Connector health refreshes every 30 seconds while Mail is visible. Provider synchronization is
  owned by the server's five-minute scheduler, not browser polling.

## Persistent expert steward

Mail’s default objective is to keep known obligations explicit, current, and reviewable. An
approved user profile may replace that objective; otherwise nohmi does not invent goals from message
prose. The durable ledger contains owner-scoped obligations, versioned thread dispositions,
deduplicated questions, explicit rule proposals, review feedback, and immutable reviews. Provider
messages remain source material rather than becoming another mutable ledger.

The `mail-playbook-v1` release combines six bounded professional perspectives:

- chief of staff for explicit goals, commitments, dependencies, deadlines, and opportunity cost;
- correspondence triager for materiality, routing, ownership, urgency, and follow-up candidates;
- executive assistant for candidate dates, commitments, and waiting-for relationships;
- records clerk for provenance, retrieval, attachments, and approved retention meaning;
- security reviewer for observed suspicious signals and unsafe requests; and
- communications adviser for a private response checklist that is always `transmittable: false`.

Its research registry records review dates and renewal intervals for UK correspondence guidance,
NARA electronic-message records guidance, NIST email-security guidance, CISA phishing guidance,
and Gmail label semantics. Those sources bound the rubric; they do not override the user’s goals or
grant nohmi legal, security, relationship, retention, or transmission authority.

## Maintenance turn and status

One server-owned maintenance turn executes a fixed, checkpointed sequence: refresh sources,
capture a repeatable-read snapshot, assess it, reconcile the nohmi ledger, dispatch only already
approved exact rule work, publish an immutable review, and verify the result. Durable leases,
idempotent step records, retry timing, and honest failure states allow recovery without replaying a
completed snapshot. The in-app server scheduler may resume work; there is no external client
automation.

The API owns the four display states:

- **Clean:** current evidence, a current review fingerprint, and no material question or unsettled
  provider effect.
- **Needs work:** known obligations/effects remain or a current review must be published.
- **Needs your input:** material ambiguity is preserved as an open bounded question.
- **Blocked:** stale, partial, unavailable, failed, or indeterminate evidence prevents settlement.

`/mail/review` redirects to the unified Mail review dialog. Mail run blockers embed the
workspace stewardship controls, including recovery when there is no open question, with freshness cutoff, objective/profile version,
ledger counts, health dimensions, questions, effects, active maintenance, and the latest immutable
review. “Maintain Mail” makes one request and refreshes status and the shared review queue after
a confirmed mutation; the browser does not
poll, sequence steps, retry effects, or decide completion.

## Authority and learning

| Boundary | Authority |
| --- | --- |
| Automatic | Inspect; refresh/snapshot; reconcile nohmi-owned state; deduplicate questions; calculate status; publish reviews |
| Approved rule | Mark read/unread, star/unstar, archive, or move only through an active exact rule |
| Individual approval | Trash and rule activation |
| Signed-in person | Compose, edit drafts, reply, forward, explicitly confirm send, and reconcile uncertain delivery |
| Explicit agent execution | Exact-draft send, uncertain-delivery reconciliation, and rule activation require `mail:write`, opt-in `mail:execute`, and owner-enabled review bypass |
| Unavailable | Email composition or transmission by autonomous Mail maintenance; response briefs remain non-transmittable |

The [workspace execution contract](../../engineering/workspace-agent-capabilities.md) supersedes
the earlier blanket MCP no-send restriction. Existing grants are not widened. Explicit agent
operations preserve owner isolation, exact draft revisions or rule previews, provider capability,
and audit attribution; bypass cannot supply missing scopes or evidence. Uncertain delivery must
be reconciled from provider evidence before any resend.

One-off question answers resolve only the exact record. Reusable learning requires an explicit
generalization proposal with examples, counterexamples, and exceptions, followed by separate rule
approval. Correct, incorrect, outdated, and exception feedback remains durable evidence; it never
silently widens authority. Revision conflicts refresh the owning read model before retry.

## Review artifact and integration boundaries

Every published review records its evidence cutoff, ledger fingerprint, playbook/rulebook/profile
versions, source freshness, obligation/question/effect counts, multidimensional health, settlement
state, and next maintenance time. Reviews retain IDs, revisions, counts, and bounded source
references—not credentials, raw provider payloads, complete message bodies, addresses, or private
chain-of-thought. Changed evidence produces a successor; a published review is never edited.

Mail owns all judgments and mutations in its domain/API. Shared Integration changes are limited to
owner-fenced connector work dispatch, application composition and routing, deterministic QA data,
and privacy-minimized projection of open Mail questions or a represented blocked run into the
[workspace Reviews flow](reviews.md), opened from Mail’s attention alert, Settings header, or
workspace search.
The flow composes Mail-owned APIs and retains their exact question/rule revisions and approval
bindings; it never duplicates or bypasses domain mutation authority.

MCP exposes only `get_mail_status` and `maintain_mail` for complete-workspace stewardship. It is a
stateless intent surface: it validates input, makes one authenticated API call, and returns the API
result. It owns no playbook, memory, batching, confidence threshold, sequencing, retry, polling,
approval, learning, status inference, or completion decision. Existing surgical read/update and
approved-rule preview tools remain typed API adapters.

In v1, nohmi does not infer intent from prose and does not use model judgment for assessment. It asks
a bounded question when explicit evidence is absent. Maintenance does not initiate delivery;
the signed-in Mail surface and separately authorized exact-draft MCP calls use the delivery service.

### Agent setup

Copy calls the external automation “your agent” or “your Mail agent”. The inbox menu, the
Mail chat notice and the Expo chat queue offer **Add an agent** when none is registered.
Disconnecting reads “Disconnect this agent”. “Manage Mail”, “inbox upkeep” and “host” are
internal names only; `copy-contract.test.ts` fails if one appears in Mail screen text.

Setup is connect, check, one question:

1. **Add an agent.** Explains what the agent does and shares its setup instructions. The step
   polls for the agent's registration and advances by itself with a Sonner confirmation. Its
   primary button reads “Waiting for your agent” and stays disabled until then; there is no
   connection-check button.
2. **Check its calls.** Up to ten cards from the person's inbox of the last two weeks, one per
   sender, mostly ones the plain rules would flag and a few they would let wait. Each asks “I
   would have flagged this. Right?” or “I would have let this wait. Right?” with Yes and No.
   Back undoes the last answer. “Skip the rest” leaves the step early.
3. **Interruptions.** One radio question, “How often should I interrupt you?”: Only when it
   can't wait (default), Once a day, As it happens.

Finish saves the interrupt setting and the answers, marks setup complete and opens Decisions.
Mail settings keep the interrupt question, inbox goal, instructions, list switches and learned
preferences. The calibration read is owner-only (`GET /v1/mail/managed/calibration`); agents
read the saved answers in `get_managed_mail_state` and cannot answer on the person's behalf.

### Plain inbox rules

The main inbox is sorted by rules that need no agent, so a new account is already calmer:

- **Main and Updates.** Mail from a machine-style sender or a Gmail Promotions/Updates category leaves the
  Main view and shows under Updates. Account and security notices and mail that asks for an action stay. A sign-in code
  leaves an hour after it arrives. **All** comes first and leaves nothing out: Main and Updates
  together, newest first, from every sender, screened out or not. Starred conversations and ones still
  waiting on a reply stay in All after they are archived. Only Spam, Trash and snoozed mail are elsewhere.
- **Waiting on.** A conversation the person wrote last in is listed there for fourteen days and never
  returns to the inbox by itself. Swiping its row, or **Not expecting a reply** in the conversation,
  takes it off until someone writes again. A toast with a six-second Undo.
- **Needs a reply.** Unread, starred or ongoing conversations from people, never from a machine
  address, received in the last thirty days. A star keeps an older one counted. A single mass email,
  whose text offers a way to unsubscribe, never counts.
- **Got it.** The main button at the bottom right of an open inbox conversation, beside Reply. It
  archives and opens the next conversation in the same sheet, or closes after the last. Forward,
  Reply all and Ask agent are behind Reply's chevron.
- **What it says first.** An open conversation starts on a short summary when an agent has written one
  about its newest message, with **Show full email** under it. With no agent, a conversation that needs
  the person starts on its own first lines when there is more to read; other mail opens in full. The
  choice is made once and never swaps under the reader; a summary slower than 1.5 seconds is skipped.
- **Add to calendar.** An email about one event shows when and where it is. An attached invitation is
  read first, then the agent's reading, then a date and time in the text. An email listing several
  days, a deadline, a delivery or a sale offers nothing. The event editor opens over the email with
  the details filled in, and nothing is saved until the person presses **Add to calendar** there. An
  event already on a calendar reads "On your calendar".
- **The main button follows the email.** It is filled and last: **Add to calendar** for an invitation or
  an event, **Reply** when a person asked something, otherwise **Got it**.
- **Status line.** One line under the inbox heading: “3 need a reply”, “2 waiting on others”, “41
  handled today”, leaving out zero parts. Each part is its own button. With nothing outstanding it reads “Nothing needs you right now”.
  It is hidden in a list, Updates and search results. iPhone has the Overview page instead.
- **Move to Main.** In Updates each conversation offers Move to Main. The result is one
  Sonner toast with a six-second Undo; the rules never file that conversation again.

Rules change only nohmi's view. The provider's labels and folders, search, other mailboxes and
clients that do not ask for rules see the provider inbox unchanged.

### New-sender card

- **When.** The newest inbox conversation from a person (not a machine-style address) whose first
  message arrived in the last fourteen days, whom the person has never written to from any
  connected account, and who has not been answered. One question at a time, at the
  top of Overview after everything else Mail asks. Nothing is asked in the inbox.
- **Card.** The [shared card](../decisions.md): “Let Pat in?” with their first words as the picture, then
  **Screen out** and **Let in**. Tapping the picture opens the message.
- **Feedback.** A toast with a six-second Undo that clears the answer and brings the card
  back. Screening out says the mail stays out of Main and is still in All.
- **Settings.** Settings → Mail → New senders lists every answer with the opposite action (Let in
  or Screen out), each with Undo.

### Handled for you

- **Status line.** “45 handled today” is the last part of the status line. Handled counts
  what the rules filed plus what an agent archived, snoozed or drafted since local midnight, less
  anything undone.
- **Recap.** That part opens a drawing with one envelope for each email handled (up to 24), titled
  “43 handled today”, with one count line (“41 filed, 2 archived”), then In Updates, Archived, Snoozed and Drafted groups. A row opens its
  conversation; Undo moves a filed or archived conversation back to the inbox, ends a snooze or
  deletes an unsent draft. Each undo is one Sonner toast; an item already undone reads “Undone”.
- **Learned.** Under the recap, each habit Mail learned from the person has its own Undo.
- **Updates this week.** Overview groups the last seven days of filed mail into Receipts,
  Builds and testing, Newsletters and updates, and Sign-in codes, each with its newest senders and
  a count. A row opens that kind on the Inbox page; a kind with nothing in it is left out.
- **You decided** is the last category on Overview. The latest five senders let in or screened out
  each have Undo, which asks about them again.
- **Handled today** is a category on Overview too, with its count. **See everything handled today**
  inside it opens the same recap.
- **Empty day.** With nothing handled that part is left out and there is no recap.

### What needs you

- **Learned silently.** Mail counts, per sender over 180 days, replies and reply speed, stars,
  setup and decision-card answers, conversations opened then archived without a reply, and mail
  left unread for three days. Two replies, or three signs of engagement, make a sender one who
  usually needs you; five ignored conversations or two “no” answers with no engagement make one who
  usually doesn't. These habits change the status line's “need a reply” count with no question.
- **Learned from your mail.** Mail settings list each habit as “Remove: Mail from … usually needs
  you.” Removing is a toast with a six-second Undo.
- **Asked first.** When three senders at one company share the “doesn't need you” habit, Mail
  settings ask once: “Mail from anyone at shop.example usually doesn't need you.” with **Yes, use
  this rule** and **No**. Only a yes applies it, and either answer has Undo. Shared mail domains
  such as gmail.com are never suggested.
- **Not this kind.** In a decision card's menu, **Not this kind** dismisses the card
  and keeps that kind of decision from that sender out. The toast says where to change it: Mail
  settings, Learned preferences.
- Learning never sends mail or changes anything at the provider, and calls no model.

### Widgets and Siri

- **Needs you** (Mac small, medium and large; iPhone Home Screen and Lock Screen). Names first, then
  subject, then how long. The longest-waiting person is listed first. There is no unread count and
  no red. The footer reads "2 waiting · 45 handled today · Checked 9:40". An empty widget says
  "Nothing needs you.", which is the success state. Each row opens its conversation. Lock Screen
  widgets show names only unless **Show subjects on the Lock Screen** is on. An account filter is a
  widget setting.
- **New sender** (Mac and iPhone medium). The inbox card's question on the widget: "New sender" (or
  "New sender · 3 waiting"), the name and address, the subject, then "Let them into your inbox?"
  with No and Yes. After an answer, the widget shows "Let Jacob in" or "Screened out Jacob" with
  Undo for ten minutes. Screening out deletes nothing. With nobody waiting it says
  "No new senders."
- **Waiting on** (Mac and iPhone small and medium). People the person wrote to and is waiting to
  hear back from, longest wait first: name, subject, how long. Tapping a row opens that
  conversation with a reply started, so a nudge is one tap away. Nothing is sent from the widget.
  An empty widget says "You're not waiting on anyone."
- **Siri.** "What needs me in nohmi?" answers with names and how long, without opening the app.
  "Draft a reply to … in nohmi" is Mail's only other phrase. It saves a nohmi draft on that
  conversation, reusing an unsent one if there is one, and opens it for review. When an agent can
  write drafts, it fills this one in. Siri never sends mail. Before Mail's first sync, Siri never
  says that nothing needs the person.
- **Focus.** On iPhone, a Mail Focus filter can choose which accounts Mail's widgets and Siri show
  and how often Mail may interrupt during that Focus, using the same three answers as the interrupt
  setting. Only when it can't wait holds back "You have new mail"; Once a day also holds back agent
  replies and keeps only the inbox summary; As it happens holds nothing back. iOS applies this on
  the device, and Finance notifications are never held back. A widget's own account choice wins
  over the Focus. The account choice follows the Focus even while nohmi isn't running.
- **Shortcuts actions.** Get mail that needs me, Check mail now and Snooze thread are plain
  actions for people's own shortcuts. They have no Siri phrase of their own. Check mail now reads
  nohmi's latest Mail state and refreshes the widgets; it does not make the mail provider sync.
- **Not for now.** No Spotlight or Siri indexing of mail, no "watch this thread" Live Activity and
  no unread-count widget. A Mac menu bar item comes later.

### Recurring Manage Mail

The owner shares setup instructions with their external agent. Codex registers its actual routine ID,
interval, timezone and next slot. Claude registers its actual routine ID and local scheduled times.
The authenticated API binds that registration to its owner and durable connection. It uses the
existing Mail read/write HTTPS API and MCP transport. The scheduler runs outside nohmi.

At each invocation the original connection loads fresh instructions, including the saved schedule
ID and version. nohmi records the load time. Codex supplies its next slot and nohmi calculates
Claude's next slot from the declared local cadence. These observations describe host activity.
The durable Mail run provides evidence of maintenance progress, pending effects and settlement.

The host passes its binding to `maintain_mail` on start and resume. A retry can supply the exact
run ID and scope. A blocked retry retains the binding in its successor. Unfinished bound runs wait
for the host's next invocation. An authorized replacement can retire an abandoned run when its
original grant becomes unavailable and its lease has expired. Completed steps and provider-effect
records remain available for reconciliation. The owner can disconnect a deleted external schedule
in Mail settings, which revokes its nohmi registration and retires its abandoned work. The external
scheduler owns changes to the routine itself.

Mail read and write access permit filing and preparing reply choices. The owner reviews the exact
reply and recipients before sending. The host receives suggestions from repeated dismissals, and
the person can adopt or remove those preferences.

## Acceptance

- Mail uses the full workspace body: the conversation list and reader fill the
  available shell height like Calendar, rather than sitting in a capped card or
  narrow page column.
- Inbox, Unread, Starred, Snoozed, Sent, and Drafts are direct unified destinations.
- The sidebar contains destinations only. A compact shared app-bar account icon/count control filters the unified view
  by source account, defaults to every account, preserves at least one visible account, and exposes
  account health plus a direct Settings repair path.
- Mail keeps workspace identity, search, and Sync together at the start of the primary app bar.
  Search remains available while reading and changing it returns to the conversation list. The
  account filter occupies the far edge of the same bar.
- On desktop, the Mail sidebar and the conversation-list/reader boundary are independently
  resizable by pointer or keyboard. Reader width persists in account-owned Mail settings; sidebar
  width remains device-local. The navigation rail
  also collapses into a standard icon-only rail with accessible tooltips; double-clicking its
  boundary restores the default width.
- Mail layout preferences are now account-owned workspace settings. Earlier browser-only density
  and pane-width values are not imported automatically because they contain no account identity
  and survive logout. Untouched account settings start from defaults; subsequent edits persist
  across devices without assigning unowned browser values to the current account.
- Conversation count, list density, and reader actions share one full-workspace
  `WorkspaceSecondaryAppBar`: Archive retains its label; Snooze, Star, and read state are icon
  controls; Delete stays in the More menu. List density is a stable icon action with a standard
  radio menu rather than a labelled control that competes with message actions. The bar uses the
  shared neutral surface rather than a Mail-specific color.
- The conversation list defaults to Comfortable and offers Compact and Expanded account-owned
  layouts. Comfortable and Expanded show a sender avatar before the sender name; Compact minimizes
  vertical detail without removing the sender, subject, or received time.
- At narrow widths, Mail presents one focused surface at a time. Selecting a
  conversation opens the reader, Back to inbox restores the list, and compact
  actions move into More rather than overflowing horizontally.
- In the Mac window with native glass, use the actual Mail pane width after
  sidebar and chat changes. Below 641 px the split becomes a single pane.
  Opening a row that disappears moves focus to Back to conversations.
  Back restores focus to the original row when it is still available.
  Restore the saved split when there is room, without saving a temporary resize.
- Unified navigation and account visibility filters remain usable with stale synchronized material.
- A reconnect warning is scoped only to Mail-enabled accounts.
- The reconnect warning is visible on the account control and beside its affected account so cached
  mail stays visible and useful.
- The end-justified floating plus opens a top-level modal composer with From, To, optional Cc,
  Subject, and Message. Only accounts with current send capability appear as senders; when none are
  eligible, the composer shows a direct Connections recovery action instead of an unusable field.
  Drafts autosave and expose an explicit Save draft action, Escape restores focus, and the final
  send confirmation names the sender and recipients.
- Reply and Forward live with the reader controls. Drafts exposes editable drafts and explicit
  reconciliation for delivery whose provider acceptance is uncertain.
- Each message header toggles that message between its expanded and collapsed state. Sender and
  recipient names expose their available identity details on hover or keyboard focus; the reader
  does not duplicate From, To, or Date metadata in a separate disclosure.
- Manual sync gives transient toast feedback and refreshes durable health after success or failure.
- No provider response body, token-shaped value, socket message, or exception reaches the Mail UI.
- The exact-thread stewardship panel exposes disposition, obligation state, question answers,
  explicit feedback, Calendar evidence handoff, and a private non-transmittable response brief.
- Upkeep may suggest private wording. It cannot create a provider draft or send on its own. Separately invoked MCP draft/send tools
  follow the explicit execution boundary above; they do not turn a response brief into a message.

Floating action sizing, colors, and labels use the shared
[floating workspace actions contract](../system.md#floating-workspace-actions).
Workspace placement and opened-workflow behavior remain owned by this page.


## Received attachments

Message attachment tiles expose filename, MIME type, size, and a labelled Download action.
Raster images (PNG, JPEG, GIF, WebP) and plain text, CSV, and calendar files also expose
Preview using the shared responsive dialog/drawer. Text is rendered literally using its declared
charset (UTF-8 when omitted); unsupported charset labels fall back to download. HTML, SVG,
PDFs, documents, archives, and other file types are download-only. Show loading per file,
disable duplicate requests, and keep an inline error with Retry when retrieval fails.
Release preview object URLs when closed and never persist attachment bodies in browser storage.
Downloads are user-initiated, except small previews on iPhone and pictures elsewhere.

Each tile shows an icon for the kind of file and a plain label such as "PDF, 53 KB". Up to six files
of each message shown in full, 12 MB together, are read one at a time to show their first page. The
bytes stay in memory only while the conversation is open and are reused when the person taps the file.
Reading stops when the conversation closes.

The Mail API verifies message ownership and attachment membership before asking the connected
account's provider for bytes. Gmail uses the attachment endpoint or inline MIME-part data;
iCloud verifies mailbox UIDVALIDITY, retrieves a bounded source message by UID, and selects the
stored attachment index. This read uses existing Gmail/IMAP authority and network paths, with
no background handoff or provider mutation. The interactive gateway deadline is 20 seconds;
iCloud rejects the request and closes its socket after 15 seconds or caller cancellation. Downloads cap decoded files at 10 MiB; Gmail JSON is
bounded to 15 MiB and iCloud raw source to 10 MiB before MIME parsing. Responses are private
`no-store` JSON; file bytes are not logged. Provider failures expose retry/connection recovery,
not credentials or raw provider errors. Missing files return 404, provider throttling returns 429,
and reconnection requirements return 403 with a Connections recovery message. Redacted boundary
events identify the account and failure category. Admission allows two active downloads per
process, one per user, and 30 per user per minute before provider I/O. No download success is
claimed before retrieval succeeds.

Local adapter, authorization, and UI tests do not prove live-provider access. Revoked scopes,
moved/deleted messages, expired credentials, provider throttling, and disconnected accounts can
still prevent retrieval. Demo fixtures contain attachment metadata, not live provider bytes;
exercise downloads with a connected account or explicit mocked file bytes in browser tests.

Provider reference: [Gmail attachment retrieval](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages.attachments/get).

Mail guidance exposes the typed inbox style, important-email handling, low-priority disposition,
and retention period beside the existing objective and instructions. Saving preserves the profile
version guard and unrelated preference keys. Changing these preferences does not activate rules;
existing previews and approval remain required. Review-only disposition clears the retention period.

### Shared workspace header

Mail uses the shared title row for its mailbox view selector, preserving account and search filters when changing views. Search and accounts stay in the mobile utility row; sync and list layout are under View options. The conversation toolbar appears only when a conversation is selected. See [shared header rows](../system.md#shared-workspace-header-rows) for sizing and responsive placement.

Header Sync is an icon action after layout options; mobile keeps it last inside
the shared View options surface. Search yields width before icon actions clip.


All mailbox destinations display complete conversation totals via the owner-scoped
Mail navigation-count read, including zero. Counts follow Inbox/Unread/Starred/Snoozed/
Sent filters and selected accounts; Drafts mirrors the owner-wide unsent draft view.
The counts use shared sidebar metadata and refresh with conversation/draft changes.

Mobile Mail uses a Mailboxes section landing page for Inbox, Unread, Starred, Snoozed, Sent, and Drafts, reusing sidebar rows/counts and preserving selected accounts. Compose stays in a bottom-right floating action above the section app bar.

One row of chips above the inbox picks what shows, on iPhone and in the browser. nohmi's own come first: All, Unread, Starred, Main, Updates, Snoozed, Sent, Drafts, Scheduled, Archive, Spam and Trash. The person's lists follow, then **New list**. One chip is on at a time. There is no second menu and no account picker: every connected inbox always shows. Scheduled displays the provider's synchronized scheduled folders. Drafts includes editable nohmi drafts and synchronized provider conversations.

The dock has Overview, Inbox and Chat, with a separate compose button above it. Without an agent it has Overview and Inbox. Mail opens on **Overview** on iPhone, in the browser and on the Mac. It is one page, in this order: the Decisions stack, then Needs a reply, Waiting on, Account notices, Updates this week, Handled today and **You decided**. Every category starts folded to its title and count, and opens and folds like “Handled for you” on Today; the device remembers which ones are open. The Decisions stack never folds, and with nothing to ask it is not there. A category with nothing in it is left out. `/mail` stays the address of the inbox, so notifications, widgets and saved links open what they did. `/mail/decisions` stays for links to one decision and keeps Overview selected. **Inbox** is the drawing of the letter waiting longest and the plain list of conversations. “Show all” and a kind of filed mail open on the Inbox page. Swipe right on an inbox row to toggle its read status or left to archive it. A trailing star updates the conversation. Pulling down refreshes Mail with a pulsing nohmi mark. The composer offers recipients from known correspondents and has one Send at the bottom right. Send saves the message, then holds it for ten seconds with Undo; leaving the app sends it at once. Undo leaves it in Drafts. Closing the composer keeps what was typed as a draft. An unsent draft waiting on a conversation shows under it with Edit and Review and send, and that review is kept, because the person may not have written it. The browser keeps its review before send. On iPhone the reader displays the original email layout in an ephemeral WebKit view. Sender styles, tables and HTTPS images render inside the message. Page scripts and automatic navigation are disabled. The HTML canvas has 12-point continuous corners. Back, conversation actions, Reply and Forward float above the scrollable conversation on Liquid Glass. Opening a linked message from a review list or decision brings that message into view beneath the toolbar.

iPhone conversation avatars use the connected account photo when the sender address matches.
Organization senders can use a cached site icon. The lookup sends only the public registrable
domain to DuckDuckGo, excluding personal mailbox providers. An unavailable image falls back to
the sender’s initial. The iPhone status overlay samples the scrolling inbox through a native
blur with a feathered lower edge and a light Mail tint.

A reply waits on the [card every workspace uses](../decisions.md): the letter, who it goes to, **Not now**
and **Send**. Tapping the letter opens a sheet with all of it, the other drafts and **Write my own**.
**Save draft** there keeps the wording on the open decision. It creates no separate entry in Drafts or at
the provider. A reply with a blank says **Finish** and opens that sheet instead of sending.

Only a decision with words to send asks about a reply. The rest ask what would finish them:

- **A reminder**: “Set a reminder for Wednesday, January 27 at 6:00 PM?” with **No reminder** and **Set
  reminder**. For something to do before a deadline or an appointment.
- **A task**: “Add “Renew the policy” to your tasks?” with **Don't add** and **Add task**.
- **An event**: “Add “Intro call” to your calendar?” with **Don't add** and **Add event**, which opens the
  event to check before it is saved.
- **Something to do now**: the decision's own title, with **Hide until tomorrow** and **Mark done**. An
  offered reminder whose time has passed asks this instead.

A yes makes the reminder or task and settles the decision in one step. Undo takes both back, unless the
reminder or task changed since. Tapping the picture opens the conversation.

**Send**, or a swipe right, saves the exact words shown and holds them for ten seconds with Undo; leaving
the app sends them at once. Undo leaves the reply in Decisions. Sending an agent's draft keeps words the
person had written themselves as **Your earlier draft**. **Not now**, or a swipe left, hides it until
tomorrow. **In a week**, **Already handled** and **Dismiss** are in the menu. Today offers the same card
for a reply whose words are all written. If the reply changes meanwhile, nothing is sent. When
delivery is uncertain, open **Check Sent Mail and Drafts**. Look in Sent, then open
the matching draft marked **Needs review**. Record **It was sent** or **It was not sent**
only after checking. Return to the card and choose **Check again** to read Mail’s latest
record. This check sends nothing. A conflict can arrive after the provider accepted a reply.

The device records an unresolved send by account, thread and revision, without message
text or recipients. A missing draft alone cannot confirm that a timed-out request failed.
If the app closed before Mail started sending or an unchanged draft remains after a
refusal, choose **Cancel send and review**. Mail checks the attempt again and saves the
same wording as a new revision. This prevents the earlier request from sending later.
Review the new revision before pressing **Send**. If Mail already started sending, a
different device changed the reply or cancellation cannot be verified, check delivery in
Mail. A failed or stalled refresh leaves a confirmed save, Undo or send intact.
The card uses Mail’s confirmed revision immediately after saving, undoing or cancelling
so review can continue. A late response cannot restore a removed card or replace newer
Mail information. A confirmed send stays closed to further sending.

When a server still exposes Mail stewardship but lacks managed reply cards, Decisions shows
available rules or stewardship questions and offers manual inbox review. Keeping a conversation
advances locally. Archiving requires an explicit action on the conversation.

On iPhone, the Inbox badge counts unread mail in the selected inboxes. Each conversation with an
open decision has a white hand on a Mail-colored badge beside its timestamp. The summary
lies over the list: one sentence, up to two lines from the agent, when it was written and one
button, **Reply to Dana**. The list is blurred behind it and holds still. The drawing, the header and
the dock stay as they are. The header's “…” is an X while it is open. The X, or a tap on the blur,
dismisses it, and “…” starts with **Show summary**. A new summary opens by itself once, and never over
a list being read; the device remembers the last one dismissed. Without an agent the sentence alone
opens once a day while someone is waiting. The browser and the Mac show the agent's words over the
list, with the X in the place of the Inbox options button. Holding a row opens its menu, which has Select
([press and hold](../press-and-hold.md)). The selection bar provides
select all, read, unread, archive, snooze, and cancel.

Mail settings store left and right swipe actions independently. A new account starts with archive
on the left and read or unread on the right. Either gesture can also star, snooze, or do nothing.
With nothing to ask, Decisions says “All decided”, or how many questions were left for later with
**Answer now**.

Mail push is opt-in on each iPhone. New inbox messages, agent replies (Mail chat or a confirmed
decision reply), and published summaries each have their own account preference, initially off.
Mail uses the native APNs delivery queue and global notification quiet hours. Lock-screen copy
omits senders, subjects, bodies, and summary text. A tap resolves the event against the signed-in
session and opens the conversation, chat, or summary history.

The simulated pickup boundary uses complete server-owned upload descriptors (object revision, size, digest) under the authority lock. Exact bytes are retrieved and verified afterward before simulated provider submission; returned bytes use immutable base64 strings. Hydrated pickup envelopes are detached and deeply frozen. Retrieval failure or mismatch never releases pickup for automatic replay. A same-claim uncertain result may become failed only with explicit runtime-validated no-provider-effect proof; accepted results remain terminal.


## Local composition and scheduling checkpoint (disabled)

Google and SMTP plain delivery share the allowlisted connector MIME composer. It disables file/URL access, accepts only verified in-memory bytes/metadata and checks declared aggregate plus conservative encoded size before decoding; raw rendering checks the actual MIME size too. Extended HTML/files/Bcc are disabled in both live adapters. The capable local SMTP compositor keeps Bcc only in its separate envelope; raw transports without such an envelope reject it. SMTP local validation occurs before credential pinning or transport construction and is mapped to known pre-acceptance, not uncertain delivery.

The existing confirmation contract now binds optional schedule date/time/zone/instant and a bounded late window, including validation at the base constructor and hydration. Explicit local gaps/overlaps require another choice. Reply preview and atomic approval share these validations and bind exact date/time/zone, lateness and expiry; changed or elapsed terms require another review. Immediate Undo is an explicit optional duration up to ten seconds from actual confirmation; it cannot masquerade as an arbitrary future hold. The full detached review is frozen. The tightened digest requires fresh review for older simulated confirmations; no automatic conversion grants authority. Missed scheduled windows hold for review. Cancellation retains one original draft snapshot in the isolated port. These are reusable logic seams with local fixture evidence, not shipped scheduler, upload storage, editable-draft restoration or composer controls. Activation still requires provider/device round trips and durable authorized adapters.
