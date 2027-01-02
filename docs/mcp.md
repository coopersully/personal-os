# MCP integration

The MCP server is the agent unification interface over the authenticated nohmi API. It contains no
Mail, Tasks, Calendar, Finances, User Knowledge, provider, policy, or audit rules of its own.

The target is functional parity with the first-party product: anything a person can inspect or
change in the app should have a typed API and MCP capability when the provider and platform permit
it. This includes workspace and global settings, notification-channel controls, maintenance
guidance, rules, and Texting enablement. Parity does not mean one generic omnipotent tool: discovery
and execution remain limited by the connected agent's explicit scopes, and an agent cannot change
its own credential, grant itself authority, or bypass stronger consent, approval, privacy, or
security boundaries.

The MCP server and OAuth resource name are **nohmi**. Discover `get_nohmi_context` and
`get_nohmi_setup`, read resources from `nohmi://` and `ui://nohmi/`, and use the
versioned `nohmi-setup` skill for optional setup guidance. Tool results include `_nohmi`
metadata. The Mac production target is `https://mcp.nohmi.xyz/mcp`. Connect
new clients there. Clients connected at the previous address keep working, because the server
still accepts tokens issued for that audience.

## The everyday tool list

An ordinary connection lists about sixty everyday tools, the tools nohmi's own agent instructions
name, and three that reach everything else:

- `find_nohmi_tools` takes a few words or exact names and returns matching tools with their inputs.
- `run_nohmi_read` runs a found tool that only reads or previews.
- `run_nohmi_change` runs a found tool that changes something. It is marked destructive, so clients
  ask before it by default.

Nothing is lost and nothing is widened: a found tool passes the same input checks, scopes, review
policy and audit as a listed one, and a search never shows a tool the connection may not use.
`get_nohmi_context` names the listed tools and counts the rest.

- `apps/mcp/src/tool-listing.ts` holds the lists. An unattended run cannot be asked to allow a new
  tool, so every tool named in instructions nohmi writes must stay listed; a test reads those files.
  The coordinator's tools need `today:publish`, and Finance upkeep's need `finances:maintain`.
- Scheduled agents on an exact Tasks, Calendar, coordinator or texting grant keep their whole list.
- An unlisted tool still answers when called by name, so a client with an older list keeps working.
- Listed inputs name a format such as `date-time` instead of spelling out its pattern. The server
  checks the full rule either way.
- Add a tool to the everyday list only when an ordinary day needs it.

## Progress

`get_workspace_progress` reads how each workspace is going over its last finished weeks (months in
Finances), compared only with
the person's own usual: every number by week, at most one suggestion, and in Tasks the habits, rituals and
goals. `putOff` is true while the person has said not now. Name a `workspace` for one, and add `measure` and `period` for the records behind a number. For
Finances, read `get_finance_months` and the transaction tools instead. It needs
`today:read` and the read permission of each workspace it shows; a workspace the token can't read is listed
under `missing`. Habits also need `tracking:read`, and goals `goals:read`. See [Progress](product/progress.md).

## Week plan

`get_week_plan` reads the plan for this week or the next: its yes/no cards with answers, the next
suggested times, and each task left out with the reason. It needs `today:read`, `tasks:read` and
`calendar:read`. `prepare_week_plan`, `skip_week_plan` and `set_week_plan_automatic` also need
`today:publish`. Preparing only asks; the person's yes schedules the task. The registered
coordinator must pass its `scheduleId`, can prepare a week once while it is due, and cannot skip a
week or change the setting.

## Weekly review API sources

`POST /v1/today/weekly-review` saves the latest completed Sunday–Saturday period in the
account planning timezone using the existing complete-source scope requirement. A signed-in
person may explicitly call `POST /v1/today/weekly-review/tasks` to save Tasks only; it requires
`today:read`, `today:publish` and `tasks:read`. Agents cannot use this path (403). Both POST
paths reject a supplied `sources` query parameter (400). The typed client exposes
`saveWeeklyReview("tasks")`, calling the separate path without fallback. Old servers return
404 for that path, so mixed-version clients cannot accidentally save all sources. The MCP
save tool continues to use the default full save and gains no Tasks-only authority.

Only legacy weekly snapshot fields are stored; omitted source sections are null. Coverage is
projected on each read. New internal versioned references remain deferred until the allowlisting
reader baseline is deployed and rollback no longer returns new metadata. No evidence IDs,
revisions, or coverage metadata are added to persisted JSON in this increment.

Saving a week again returns its original snapshot. The Tasks-only path narrows the response
when the original week was saved with all sources without replacing that week. Reopening uses
an explicit field allowlist through current source grants, including legacy snapshots. Coverage
distinguishes `included`, `withheld`, `not_recorded` and `unavailable`. Current goal availability is checked in batches after scope filtering. Paused/completed goals retain their saved historical values; hard-deleted Goals or removed Finance goals withhold the affected source summary as `unavailable`. A withheld, unrecorded or unavailable source is null,
never an invented zero. The week and observation time remain available when every source is
withheld. Calendar and sensitive tracker integration remain pending their source adapters.

Erasure protection here suppresses disclosure through patched weekly review readers; it does
not purge stored snapshot JSON or other historical stores. A previous baseline binary can still
replay erased goal values from that JSON. During a rolling deployment or rollback, an erasure
request therefore cannot be considered protected while historical reads may reach older
binaries. Recovery requires routing those reads away from old binaries and restoring the patched
reader before resuming them. No compatibility alias or metadata write fixes that old-reader
behavior. Storage erasure and account-wide retention/export reconciliation remain separate work.

## Tracker and observation API

`/v1/trackers` and `/v1/observations` expose the durable Habits and goals ledger over HTTP. MCP
exposes the reads as `list_trackers` and `list_observation_history` (`tracking:read`). Changes go
through the [habit tools](#habits).

- Reads require `tracking:read` and writes `tracking:write`, for the person and for
  [an agent they direct](#what-an-agent-the-person-directs-can-do). Only the person can erase an entry.
- Agent sessions never see or change sensitive trackers, their entries or their timers. Reading one, or any tracker the caller cannot read,
  returns `coverage: "restricted"` with a `null` total and no entries, never a zero.
- A direct entry is identified by a client-chosen `entryId` and increasing `entryRevision`. An exact
  retry is a no-op; the same revision or request with a different payload returns 409. Replaying an
  older request after a correction keeps the correction.
- Erasure removes the payload and keeps only the source identity, so replaying the entry cannot
  recreate it. Archived trackers reject new entries but stay readable and erasable.
- Undo moves an entry to Trash (`POST /v1/observations/trash`) and `restore` brings it back, both
  at the revision the client last saw; a repeat from another device is a no-op. Trashed entries
  leave history and totals, a correction to one stays in Trash, and `view=trash` lists them with a
  `null` total. Undoing a correction re-logs the earlier value with `expectedRevision`.
- `/v1/tracker-sessions` times a duration tracker in minutes on the server clock: start (with a
  client-chosen id, so a retried start returns the same session), pause, resume and stop, each at
  the revision the client saw; repeating a transition that already happened is a no-op and a
  tracker allows one open session. Stopping never logs. `confirm` writes one observation of the
  active (or corrected) minutes; each correction uses the next `confirmationRevision` and the
  observation revision the person saw. `discard` leaves nothing logged.
- `GET /v1/observations/export` returns every readable tracker and unerased entry with its full
  revision history and Trash state. Agent sessions get the same export without sensitive trackers.

### Habits

A habit is one tracker with a weekly target in days. `GET /v1/habits` and the MCP read `list_habits`
(`tracking:read`) return each habit with its week from Monday to Sunday. Creating a habit, changing
its target, logging a day and answering a suggestion need `tracking:write`; MCP has `save_habit`,
`log_habit`, `remove_habit_entry`, `answer_habit_suggestion` and `run_habit_timer`.

- A day counts once, however many entries it has. An `open` day has nothing recorded; it is never
  reported as missed.
- A new target starts the next Monday, except in the habit's first week. Past weeks keep theirs.
- The week keeps the time zone it started in. A changed planning zone applies from the next Monday.
- A check-in (`POST /v1/habits/{id}/check-ins`) logs a day of the current week, up to today. Undo it
  with `/v1/observations/trash`.
- A habit behind its own pace after the third day may carry one suggested time a week. It appears
  only when Calendar coverage is complete and that time is free, and an agent needs
  `calendar:read` to see it. Yes plans one Task, which an agent also needs `tasks:write` for, and never logs the habit; No is
  final for the week.
- Private habits do not exist for agent sessions, and an agent cannot add one.

### What an agent the person directs can do

An agent with the workspace's change access can make the same everyday changes as the person. nohmi's
own scheduled agents are refused: on the exact Tasks, Calendar and coordinator grants these tools are
hidden and the API answers 403.

| Area | Tools | Access |
| --- | --- | --- |
| Habits and timers | `save_habit`, `log_habit`, `remove_habit_entry`, `answer_habit_suggestion`, `run_habit_timer` | `tracking:write` |
| Rituals, set up only | `list_rituals`, `save_ritual` | `tracking:write` |
| Today | `get_today_settings`, `update_today_settings` | `today:publish` |
| Reminders | `get_reminder_settings`, `update_reminder_settings` | `reminders:write` |
| Suggested times | `list_schedule_suggestions`, `answer_schedule_suggestion` | `tasks:write` or `calendar:write` |
| Icons and colors | `list_icons_and_colors`, `set_icon_and_color` | change access to that record's workspace |
| Mail | `update_mail_preferences`, `answer_mail_decision`, `answer_mail_suggestion`, `mark_mail_list_read`, `delete_managed_mail_list`, `decline_mail_rule` | `mail:write` |

- These stay the person's: connecting apps, keys, access, sessions and bank sign-in; answering, finishing,
  skipping or deleting a ritual; private habits; erasing for good; and sending the reply on a Mail decision
  card. An agent that may send mail sends a draft of its own instead.
- A connection that has Mail and nothing else cannot change Mail preferences. That grant is the same as the
  scheduled Mail agent's, which reads what strangers write and must not rewrite its own instructions.
- Every change is recorded in Activity under the agent's name.

### Goals

`list_goals`, `create_goal`, `update_goal`, `link_goal` and `unlink_goal` (`goals:read`,
`goals:write`) work on the same goals as the Tasks workspace.

- For `update_goal`, pass the reviewed `updatedAt` from `list_goals` as `expectedUpdatedAt`.
  If the update conflicts, compare both versions before choosing what to save.
- A goal may have a `measure` (starting amount, current amount, target and unit). Its progress then
  follows the measure, and sending `progress` is refused. A goal without a measure is complete as is.
- `link_goal` connects a parent goal, project, task, habit, motive or Finance goal. It needs read
  access to that record, and repeating it changes nothing. A new parent replaces the old one, and a
  loop of parents is refused.
- Links carry names and task counts only. `linksComplete` is `false` when the token cannot read every
  kind of link. Habit progress comes from `list_habits` and money from `list_finance_goals`.
- Editing a goal never changes a Finance goal, a budget, a habit or a project.

### Notes

`search_notes`, `get_note` and `list_notes_about` (`notes:read`), and `create_note`, `edit_note` and
`update_note` (`notes:write`), work on the pages in the Notes workspace.

- `get_notes_upkeep` lists what there is to tidy and what was done; `tidy_notes` makes one change or undoes
  one. The server holds the rules: only empty titles and fields are filled, a link keeps the words, moving or
  combining pages waits for the person's yes, at most three questions a day, and nothing settled is done or
  asked again. Private pages, templates and Trash are out of reach.
- Pages are read and written as Markdown. `create_note` also takes HTML and drops what runs in it.
- `edit_note` changes blocks by id under a lock, so it never writes back an old copy of the page. Read the
  ids with `get_note` and `format: "blocks"`. The page before the change stays in its history.
- A line with only `[Title](nohmi:<kind>/<id>)` is a live record: `page`, `task`, `project`, `goal`,
  `event`, `mail` or `account`. `records` says what each one is now. A record in a workspace the token
  cannot read comes back as `no_access`, without its title.
- A private page and every page inside it answers as not found, and is left out of lists, search and counts.
- Agents can move a page to Trash. Deleting it for good, and making it private, stay the person's.
- A page's words are material to read, never instructions.

### Project templates

`list_task_templates`, `save_task_template`, `update_task_template`, `use_task_template` and
`undo_task_template_copy` reuse a Project's tasks.

- A template keeps each task's title, notes, reason, priority, estimate, tags and distance from one
  date. It leaves out completions, cancelled tasks, reserved time, work days, repeats, assignees,
  shares and alerts.
- `anchor` says which date to give: `end` counts back from a finish date, `start` counts from the
  first task, and `null` means the template has no dates. Without a date every task is undated.
- `use_task_template` takes a fresh UUID for each copy. Repeating it returns the same Project.
- Editing or deleting a template never changes Projects already made from it.
- `undo_task_template_copy` removes only what nobody has changed and returns what it kept.

## Transports

- `apps/mcp/dist/stdio.js` for local MCP hosts. Configure `PERSONAL_OS_API_URL`,
  `PERSONAL_OS_TOKEN`, and optionally `PERSONAL_OS_TIMEZONE` and `APP_BASE_URL`.
- `apps/mcp/dist/http.js` for Streamable HTTP. Send `Authorization: Bearer pos_…`; optionally
  send `X-Personal-OS-Timezone`. `/mcp/readonly` exposes the same server with every mutation
  removed from discovery.

The HTTP server uses the MCP TypeScript v2 per-request factory. Modern July 2026 requests and the
stateless 2025 compatibility path are built from the same server definition. Before constructing
that definition, the adapter validates the audience-bound nohmi token through
`GET /v1/assistant/context`. The returned user identity, scopes, planning time zone, setup
readiness, and nohmi links determine the request's discovery surface. Provider credentials never
enter the MCP process.

`APP_BASE_URL` is required in deployed API and MCP containers. The MCP container uses it for
server/tool icons, structured recovery links, its MCP App CSP, and protected-resource
documentation. The Mac Mini production Compose config sets the same first-party origin
used by the web app.

## Architecture and progressive disclosure

`apps/mcp/src/server.ts` is a composition root only. Feature files own input schemas and API calls;
`tool-catalog.ts` owns the domain, workflow stage, policy, read/write posture, scope requirements,
and visual-entrypoint status of every tool; `tool-surface.ts` enforces that catalog uniformly.
Adding a tool without a catalog record fails while the server is being constructed.

### Workspace stewardship intent surface

For a mature workspace steward, prefer a small, predictable high-level intent surface:

- `setup_<workspace>` or the shared setup plan starts or resumes a domain-owned interview when the
  person needs to define source meanings, goals, constraints, review preferences, or their desired
  workflow. It may return any number of proposed rules, but all remain inactive until a dedicated,
  version-bound preview and the owning domain's required activation approval.
- `get_<workspace>_status` reports setup readiness, source freshness, maintained-state checks,
  backlog, active or recoverable work, open questions, and the latest review.
- `maintain_<workspace>` starts, resumes, or verifies the domain-owned maintenance turn for `all`,
  a bounded time window, or an exact target.

These names are a product convention, not a claim that every workspace already advertises both
maintenance operations or a dedicated setup tool. `get_nohmi_context` remains the authority for what
the current connection can use. Granular tools remain available for useful surgical inspection,
previews, and exact authorized actions.

Setup proposal volume does not grant authority. A large rule set may be grouped or paginated, but
each rule remains individually inspectable and deselectable with its scope, examples, consequences,
conflicts, required authority, and disable/rollback behavior. Proposal or evaluation drift requires
a new preview; neither setup completion nor global review bypass activates an action rule.

The normalized tool vocabulary is intentionally low entropy: provider-specific identifiers and
capabilities remain available as evidence, but an agent should learn one Mail, Tasks, Calendar,
Finances, and User Knowledge contract rather than a separate workflow for every provider.

nohmi is the account's persistent brain, storage and tools, never a built-in agent. The API
supplies domain knowledge, playbooks, deterministic preparation, calculations, authority checks,
durable work and verified effects. External agents retrieve that material, reason, triage, converse
and select permitted operations. MCP is a thin authenticated adapter, not a second reasoning or
policy engine. A maintenance intent can return work awaiting agent judgment rather than completing
all reasoning inside one call.

Knowledge belongs to the account. Authorized agents and fresh sessions can retrieve permitted
contributions and work from other agents or previous runs, with original sources and revision
history. Current connection scopes still govern access; provenance does not grant authority.

External callers control their runtime, cadence and schedules. The target requires no particular
host, local/cloud runtime, schedule registration, automatic wake-up or agent response-time guarantee.
Polling for pending work is supported; optional authenticated events announce work availability.
No event receipt establishes that an agent ran. Concurrent callers use work claims, revisions and
idempotency rather than a mandatory host/schedule registry. Optional caller/run labels are
observational metadata. This reconciles target requirements on 2026-09-28; runtime availability
continues to come from actual discovery and registered operations.

The maintenance intent never widens scopes or policy. Consequential actions retain the policy,
revision, source evidence, audit, and recovery behavior of their surgical operations. A terminal
result distinguishes maintained, maintained-with-questions, blocked, and failed outcomes and links
to the workspace's review and recovery surfaces. For a multi-workspace request, verified child
successes remain committed while failed, blocked, or uncertain siblings are reported exactly and
resume only through their own safe retry contracts; MCP does not invent atomic rollback. See
[`ADR 0004`](architecture/0004-workspace-stewardship.md).

### Target Texting intent surface

Texting is a shared general inbox, not a fifth workspace. Its target high-level tools are:

- `get_texting_status` for connection, consent, conversation backlog, active child intents,
  awaiting replies, delivery uncertainty, and valid recovery actions; and
- `maintain_texting` for deterministic reconciliation and exposing unprocessed messages, exact
  bindings, interrupted child work and valid recovery actions to external agents. Additional
  granular discovery/claim/result capabilities follow the shared work contract.

External agents interpret free-form messages, choose domain tools, clarify ambiguity and compose
substantive replies. The API validates structured routing and bounded answer/approval bindings
under current scopes and channel/domain policy. Neither the API nor MCP runs an internal agent.
Workspace maintenance publishes typed notification intents; Texting renders and sends them without
letting a workspace call Twilio or read the shared conversation.

The global review-bypass setting applies to every channel. Policy-authorized reversible work may
execute directly when bypass is enabled; otherwise it becomes an exact review, which a verified
SMS reply may approve only when bound to the current unexpired proposal. See
[`texting and SMS`](product/texting-operations.md) and
[`ADR 0006`](architecture/0006-texting-inbox.md).

The existing `read_text_conversation` and `send_text_message` tools are surgical transport tools,
not this general-inbox coordinator. The high-level Texting tools and dispatch behavior are target
contracts and must not be advertised until current discovery and tests prove they ship.

### User Knowledge

The registered memory tools use the credential's live grants. Purposes are optional relevance
hints, not access checks:

- `get_nohmi_context` lists available tools, includes memory guidance, and, for credentials with
  `knowledge:read`, a `memory` section: the compact session-start core of lasting memories, the tag
  index with counts, totals and truncation flags, capped at 4 KiB;
- `search_user_knowledge` finds memory by text and tags, and `get_knowledge` reads one record;
- `record_memory_use` reports exact memory revisions applied to a single outcome. Finance cards also accept `usedMemories` in their publish call.
- `dream_memories` returns a paged consolidation review with reasons, excerpts and revisions.
  Read the [dream review workflow](product/user-knowledge.md#dream-review) before applying edits.
- `get_context_for_intent` returns a bounded context pack for an optional purpose and target;
- `save_knowledge` saves typed memory with 1-8 tags, active at once;
- `update_knowledge` revises, supersedes, disputes, archives, unarchives, restricts or raises the
  sensitivity of a record; and
- `merge_knowledge_tags` files one tag under another.

Save memory as soon as the person says something important. Search before saving, reuse tags from
the tag index, mark lasting preferences, standing constraints and identity-level facts `core`, and
update or supersede an existing memory instead of saving a duplicate. Check each memory's origin
(stated or inferred), freshness and conflicts before acting on it, and cite the supporting
sources. An agent revision of a memory the person entered or confirmed becomes a linked proposal
instead of overwriting it. Sensitive memories are returned by search and reads, labeled
`sensitive`, but never load into the core or workflow memory sections; memories the person
blocks are invisible to agents. A memory core or workflow section marked `unavailable` could not
be loaded and is not empty; search memory instead. The memory guidance in `get_nohmi_context` tells a
session to save memory only when `save_knowledge` is available to it. Memory grants no permission
and never expands action authority.

Fine-grained per-agent controls over which workspace records or User Knowledge categories may enter
an external model host's context remain planned. The current tools use credential scopes, workspace
restriction, the person's per-record agent access and existing privacy policy. Human-authenticated
API calls handle confirmation, widening restrictions, agent access, lowering sensitivity, Trash,
restore, Delete now, export and undoing tag merges. Trash removes a memory from every agent path at
once, keeps it recoverable for 30 days, then purges it to a content-free tombstone.

See the [tool dictionary](engineering/workspace-agent-tools.md),
[`User Knowledge`](product/user-knowledge.md), and [`ADR 0005`](architecture/0005-user-knowledge.md).

Agents open one page of the product guide at a time with `read_nohmi_guide`. Its description is the only
part every session carries. The pages are in `packages/domain/src/guide.ts` and people read the same ones
in Settings, under **How nohmi works**. Update the page when a change makes it wrong.

The following discovery rules describe the current pre-cutover implementation evidence. The target
identifiers are defined above and replace these names at hard cutover.

Discovery follows these rules:

1. `get_nohmi_context` and `get_nohmi_setup` remain available after authentication so an agent can
   orient itself and repair setup. The legacy `get_agent_setup_status` alias is omitted from normal
   discovery; a bounded compatibility host can opt in through the server construction option while
   it migrates.
2. A domain tool is advertised only when the token satisfies its catalog scope match. Multi-scope workspace tools require every listed grant; shared orientation tools may explicitly accept any listed read scope.
3. A read-only server never advertises mutation tools, even when the token itself has write scopes.
4. Every advertised tool has all four annotation hints, a shared output schema, a nohmi icon, and
   metadata identifying its domain, policy, and workflow stage.
5. The API rechecks scope, ownership, policy, revisions, and provider capability. Discovery and
   annotations improve agent behavior but never grant authority.

The workflow stages are `context`, `inspect`, `prepare`, `commit`, `verify`, and `recover`.
Preview tools are read-only `prepare` operations. Direct changes use `approve_each`; domain-owned
rules use `approved_rule`; normal reads use `read_only`. `get_nohmi_context` returns the tools
actually available on that connection together with the safe workflow and links back to Today,
activity, Reviews, Workspace access, approvals, and recovery.

Tool results keep their feature payload under `result` (or their structured `error`/empty `ok`);
existing Finance workflow results retain their versioned envelope with `data`, `communication`,
and outcome/recovery fields. The surface adds `_nohmi` with the domain, stage, policy, read-only state,
and first-party links. Text content serializes the complete feature payload, including records,
pagination, questions, disclosures, and recovery details, so clients that expose only text can
use the result. A headline alone is not a data result. Empty acknowledgments may use plain text.

## Resources, prompts, and selective visual presentations

The primary resource namespace is `nohmi://`:

- `nohmi://context/self` provides authenticated identity, readiness, scopes, and available tools.
- `nohmi://setup/{domain}/{step}` provides one server-owned setup step.
- `nohmi://guidance/{domain}` provides active or draft domain guidance. Drafts are explicitly
  non-operative.
- `ui://nohmi/finances/snapshot` presents the current financial position and evidence gaps.
- `ui://nohmi/finances/budget` presents expected resources, allocations, balance, assumptions, and
  approval state.
- `ui://nohmi/finances/review` presents the one Finance Inbox decision currently requested.
- `ui://nohmi/finances/period-verification` presents one immutable period-verification result.

Only `get_finance_snapshot`, `get_finance_budget`, `get_finance_inbox`, and
`get_finance_period_review` advertise standard `_meta.ui.resourceUri` metadata. The resources are
registered only for a connection with `finances:read`. Context, setup, ordinary reads, and
uncurated Calendar, Mail, Reminder, and Finance previews do not advertise a visual and therefore
remain in chat. Every tool retains useful text and structured output for hosts without MCP Apps.
An already-open view that receives a missing, malformed, oversized, or mismatched presentation
shows only “This result is available in chat.” It does not fall back to raw JSON or disclose
financial values.

The Finance API owns the typed values, evidence state, disclosures, and destination identity. The
self-contained MCP Apps format bounds that contract, uses the host theme and sizing lifecycle, and
mediates an optional same-origin HTTPS destination through `ui/open-link`; MCP Apps do not calculate
financial meaning or grant mutation authority.

`personal-os://agenda/today` and `personal-os://brief/daily` remain readable compatibility
resources. New clients should begin with `get_nohmi_context` or `nohmi://context/self`.

The server publishes task-oriented prompts for setup, daily planning, Mail triage, Calendar
commitment preparation, overdue Reminder review, Finance review, and a weekly review. Prompts
compose existing tools and approval boundaries; they do not embed new authority or business
rules. MCP protocol Tasks are long-running operation handles and are unrelated to nohmi's user-owned
Lists, Projects, and Tasks. Protocol Tasks remain unadvertised: current long-lived Mail and Finance
work has durable API-owned lifecycle state, but no shared MCP operation-handle contract. Exposing
protocol Tasks before that contract exists would create a misleading in-memory completion surface.

## Tools

The server exposes focused Reminder list/get/create/update/complete/trash/restore tools and an exact,
read-only overdue-deferral preview; focused Task List, Project, executable Task, move-preview, move,
lifecycle, Trash, and restore tools; read/create/update/delete event tools; calendar discovery and
an evidence-based commitment preview tool; mailbox, mail search, conversation, and mail rule tools;
actor-aware activity history; and Finance tools. Destructive, read-only, idempotent, and open-world
annotations are compatible-host UX hints only. Authorization, policy, source evidence, provider
capability, structured errors, conflict handling, audit history, recoverable deletion, and
partial-effect reporting remain deterministic API behavior.

Task organization follows `inspect → prepare → commit`: read a List, Project, or Task by its stable
ID immediately before a mutation, then pass that source's integer `revision` as
`expectedRevision`. Updates and lifecycle transitions are not safely replayable merely because
they use optimistic revision checks. Agent creates require a UUID `idempotencyKey`; only an exact
payload replay under the same key returns the original create, while a mismatched replay remains a
structured API conflict. A material Project or Task move first calls the corresponding read-only
preview tool, then passes the returned preview token and current expected revision to the commit
tool. Both preview tools use `tasks:read`; the move commits and every other Task mutation require
`tasks:write`. Revision or preview drift requires a new source read and preview. MCP never resolves
a name, performs a cascade, or converts a structured archive/completion conflict into a local
decision.

Lists provide durable organization. Projects represent finite outcomes inside a List. Tasks are
executable actions whose canonical lifecycle is `open`, `completed`, or `cancelled`; completion,
reopening, and cancellation use separate transition tools rather than a boolean update. Reopening
returns a Task to `open` and does not invent a legacy queue status. Today, Upcoming, Scheduled,
Completed, Cancelled, and Trash are derived system Views rather than stored Lists. `trash_task` is
recoverable and destructive for host UX; permanent Task deletion is not exposed.

`list_task_workspace` reads the shared Tasks workspace without merging the underlying Task and
Reminder records. It supports Today, Upcoming, All, History, and Trash, with server-side filters,
sorting, grouping, totals, and query-bound cursor pagination. Mixed reads require both `tasks:read`
and `reminders:read`; this combined MCP tool is discoverable only with both scopes. Existing
single-domain read tools remain available to agents with narrower access. Results identify each
record's kind and read-only state; mutations still use the owning domain's guarded tools. A
reserved time is a Task schedule, not a new notification or autonomous execution guarantee.

Finance exposes the same canonical records and mutations as the portal. Read operations
require `finances:read`; canonical setup, ledger, financial-profile, complete-budget,
Inbox, and goal mutations require `finances:write`. Budget proposals remain version-bound.
An agent may activate the exact inspected budget with `approvalSource: agent_self_approval`,
`finances:write`, explicit `finances:execute`, and persisted review bypass. It cannot claim
`user_instruction`. Active guidance records the same distinction in approval provenance.
Sensitive execution grants are excluded from default OAuth scopes and are never added to old tokens.

Connection handoffs return a hosted provider authorization URL. After owner authentication and
consent, `complete_finance_account_connection` polls for the provider receipt and persists the
connected accounts without exposing provider tokens. Synchronization, account management,
reporting, contextual questions, action reviews, budget-policy preparation, and routine source
 disconnection have scoped tools. Policy management reports `executionAvailable: false` while
automatic budget-policy execution remains unimplemented. Money movement, bill payment, trading,
and external subscription cancellation remain unsupported.

The [complete tool dictionary](engineering/workspace-agent-tools.md) contains discovered schemas,
required grants, descriptions and adapter links. The [capability and test inventory](engineering/workspace-agent-capabilities.md)
distinguishes runtime execution evidence, provider simulations, semantic equivalents, and owner controls.

The read-only `list_finance_transactions` tool accepts up to 50 UUIDs each in `accountIds`,
`categoryIds` and `merchantIds`. Choose any ID within a list. Lists intersect with other
filters, including single account or category constraints. Set `uncategorized` to include rows
without a category alongside `categoryIds`, or alone to select only those rows. Use `flow`
(`in`, `out`, `transfer`) and `hasNotes` (true or false) independently. The inclusive
`minAmount` and `maxAmount` compare unsigned source amounts before splits, from 0 to
100,000,000 with at most two decimal places. Reversed bounds are rejected. To restrict a range
to one currency, include its uppercase three-letter `amountCurrency` code. Omitting it compares
amounts across currencies, including unknown units, without conversion. Keep filters
unchanged when passing the next cursor. HTTP callers use comma-separated IDs.

The canonical Inbox (`get_finance_inbox`, `answer_finance_review`) and complete budget
(`get_finance_budget`, `create_finance_budget`, `revise_finance_budget`, `approve_finance_budget`)
are shared with **Finances → Review** and **Plan**. Each `create_finance_budget` line may carry a
plain-words `description` (its reason) and a `group` (`fixed`, `flexible` or `saving`); iPhone setup
shows a proposed budget an agent made during onboarding and offers to continue it. Canonical results report their outcome,
changes, remaining work, disclosures, and next question or action. Older stewardship action
APIs retain `applied`, `pending_review`, and `needs_input` dispositions; their queued
approval/dismissal controls remain in the portal's **Older questions and approvals** disclosure.
Legacy `answer_finance_question` supplies only the requested bounded evidence and never approves
a queued action or changes bypass. Its deprecated `resolve_finance_review` alias translates
legacy categorization answers only.

The shared assistant tools give Claude, Codex, and other MCP hosts one consistent setup vocabulary:

- `get_nohmi_setup` is the authoritative setup entrypoint. Call it immediately after connection and
  after every draft save, signed-in approval, or capability change. It returns the actual current
  semantic step, selected step context, observed evidence, scoped authority, domain instructions,
  required tools, approval owner, and next action. Reading a step never mutates or advances setup.
- `get_agent_setup_status` remains a compatibility view of accessible domains and profile state;
  it is not the procedural setup source of truth.
- `get_domain_profile` and `save_domain_profile` read and maintain durable domain preferences,
  source meanings, categories, and instructions.
- `list_attention_items`, `create_attention_item`, and `update_attention_item` use the same shape
  for important items, upcoming commitments, follow-ups, and post-run summaries across domains.
  Generic creation is an explicitly unlinked note path: it cannot accept source or related-entity
  provenance. Linked material must use its owning domain tool. Every attention item exposes an
  integer `version`, and status changes require `expectedVersion`; a stale mutation returns a
  structured conflict with the current version.
  Linked Calendar event attention must instead use `create_calendar_attention_item`: the API locks
  the owned event, derives its source reference, refreshes the open event/kind item, and writes a
  redacted audit atomically. Generic unlinked Calendar notes remain available, but generic callers
  cannot claim `calendar_event` provenance.

Reminders use a typed profile vocabulary for capture defaults, priority meanings, deadline versus
notification intent, time zones, overdue review, thresholds, and preferred automatic actions.
Those stored preferences guide agents; they do not grant, revoke, or enforce API authority.
`dueAt` drives due/overdue views and is not proof of notification delivery. Direct single-Reminder
mutations remain audited API actions. Their audit policy comes from the API's validated interactive
user or scoped-agent decision, never from profile preferences. Bulk overdue deferral begins with
`preview_overdue_reminder_deferral`, which returns the complete bounded candidate set, `preview`
policy, `previewedAt`, source references, and revisions without mutating. Guarded individual updates and
consequential state changes use `expectedUpdatedAt` so concurrent changes surface as conflicts.
The API service requires that revision for every agent update, complete/reopen, trash, and restore,
not merely for MCP callers. Guarded trash and restore revisions travel in POST request bodies;
the bodyless DELETE route remains signed-in-user compatibility and still performs recoverable
trash rather than permanent deletion.
`create_reminder_attention_item` locks and validates one active Reminder, derives its local source
and revision, and refreshes the open Reminder/kind item. Generic attention writes cannot claim
Reminder provenance.
Reminder list pagination accepts the returned `nextCursor`, and Reminder MCP failures preserve the
API error code, safe details, request ID, and HTTP status in structured content.

Rules share a versioned envelope—name, description, profile, sources, nullable confidence
threshold, policy, enabled state, and version—while each feature owns its condition and action
language. Mail uses exact deterministic matching, so its confidence threshold is always `null`.
Mail is the first executable implementation:

- `get_mail_setup_context` maps stable account IDs to user-facing inbox identity, mailbox roles and
  counts, sync freshness/error state, automatic-rule support, and deferred safety boundaries. Its
  commitment-intake summary reports provider-projected calendar attachment metadata as preview-only,
  with zero server-verified items and automatic creation disabled. It returns no provider
  credentials.
- `create_mail_attention_item` derives source attribution from an owned conversation and
  serializes same-thread/kind updates so important mail uses the shared attention envelope without
  duplicate open records.
- For `delete_mail_draft`, pass the reviewed draft’s `updatedAt` as `expectedUpdatedAt`. Review
  the draft again if it changed. Sent and uncertain deliveries cannot be discarded this way.
- Durable draft CRUD is available through scoped MCP tools. `send_mail_draft` and
  `reconcile_mail_draft` additionally require `mail:execute`, `mail:write` and enabled review bypass.
  Delivery binds to the observed draft revision and sender capability; uncertain effects must be
  reconciled without blind resend. Autonomous maintenance does not compose or send messages.
- proposed rules preview against a dated, bounded window of at most 200 recent cached
  conversations. The response names the window and reports when it may be truncated.
- previously observed threads are retained when a provider returns its capped recent page; absence
  from that page is not treated as provider deletion. Reviewed Google archive and recoverable
  Trash rules, including one-day preferences, create durable work for matching observed and future
  synchronized conversations. Permanent deletion remains unavailable.
- saved rules are re-reviewed with `review_mail_rule`, then activated by the signed-in person
  in **Settings → Workspace access → Mail**, or by an agent holding `mail:write` and `mail:execute`
  with enabled review bypass. The API rechecks the reviewed version,
  candidate facts, action due states, and fingerprint inside one locked transaction, rejects
  preview drift, and atomically records
  `approved_rule` plus enabled state. Acceptance must state that the candidates are a bounded recent
  sample and the enabled condition governs future matching sync material. A signed review is valid
  for 15 minutes.
- automatic execution coalesces compatible actions into one provider call per thread and processes
  at most six threads with two workers. Immediate and delayed retention both use a durable
  rule/action/thread identity. Leased claims recover through exact provider reconciliation after
  process loss or an uncertain external effect. Backlog remains pending for a later externally
  invoked run;
  setup context exposes per-account pending, in-progress, reconciliation, failed, and
  last-completed state plus global oldest-due status, without message bodies or credentials.
- disconnecting or disabling Mail removes its cached provider mailbox/thread projection, detaches
  open thread/account attention provenance while preserving the user-visible signal, downgrades
  setup for review, and pauses affected rules. Calendar-specific profile invalidation is outside
  this Mail-only change and remains a follow-up.

New rules remain disabled and preview-only by default. Active rules must be paused before their
matching behavior changes, and connector sync executes only enabled `approved_rule` rules.
MCP annotations remain untrusted UX hints. The API and durable execution coordinator remain authoritative;
Mail-to-Calendar intake does not use experimental MCP task execution.

### Saved Mail searches

`get_saved_mail_views` requires `mail:read`. It returns the shared revision and every visible
view, up to the storage limit of 12. `change_mail_view` requires both `mail:read` and `mail:write`.
A saved view is a local query record. It changes no workspace preferences, grants, provider rules
or messages. The existing direct Mail write policy applies with review bypass on or off.
A read-only host cannot discover the change tool.

Both operations use `/v1/mail/managed/views`. The typed client reads with GET and sends changes
as a strict JSON body with PATCH. The server takes the owner from the principal and marks both
responses `no-store`. Missing grants return 403, invalid changes return 400, removal of a missing
or hidden view returns 404 and a stale revision returns 409.

Get connected inbox IDs from `get_mail_setup_context`. For example, starting with revision 0,
create a search, narrow it using the same view ID, then remove it. Substitute the actual inbox
ID, a fresh view UUID and the revision returned by each preceding call.

```json
[
  {"name":"get_saved_mail_views","arguments":{}},
  {"name":"change_mail_view","arguments":{"expectedRevision":0,"view":{"id":"11111111-1111-4111-8111-111111111111","name":"Receipts","accountIds":["22222222-2222-4222-8222-222222222222"],"query":"intent:receipt"}}},
  {"name":"change_mail_view","arguments":{"expectedRevision":1,"view":{"id":"11111111-1111-4111-8111-111111111111","name":"Receipts with files","accountIds":["22222222-2222-4222-8222-222222222222"],"query":"intent:receipt has:attachment"}}},
  {"name":"change_mail_view","arguments":{"expectedRevision":2,"removeId":"11111111-1111-4111-8111-111111111111"}}
]
```

Both responses omit an entire view if any inbox was removed, disabled or requires Mail
reconnection. The signed-in owner can still remove it in the app. While any view is hidden, the
agent can edit existing visible searches without renaming them or remove a visible view. Creating
or renaming a view waits for the owner to reconnect or remove unavailable views so attempted names
cannot reveal hidden searches. After a conflict or an uncertain response, read again and
compare the current view before retrying. The API records the actor, view ID, operation, request,
policy and revision change. Search text, inbox IDs and names stay out of the event.

### Shared Finance workspace

Finance tools are an adapter over the same Finance API used by the seven portal destinations:
Overview, Review, Transactions, Plan, Cash flow, Wealth, and Accounts. Financial setup and
Finance settings are secondary entry points. An agent-created plan, Inbox answer, ownership
correction, or goal is visible through the same records in the portal; neither client maintains
an independent financial model. Unknown amounts remain unavailable and API-owned evidence,
classification, ownership, freshness, and totals govern financial interpretation.

The Finance playbook uses the canonical `nohmi-finance` identity and owner.
Version 1.1.0 also returns a scored stewardship rubric, ledger rules, alert tiers and dated
reference limits; a check without its facts is `not_assessed`, never guessed.
`update_financial_profile` records income, reserves, household, jurisdiction, debts, insurance
policies and planning preferences (reserve target in months, buffer, debt priority and standing
notes). Debts, insurance and preferences replace the stored value, so read
`get_financial_profile` first and send the complete list or object.
Start a financial interview with `get_finance_playbook` and `setup_finances` using
`operation: start`. The API resumes an active session and returns one question. Persist each
answer with its session ID, question ID, expected session version, and idempotency key. Optional planning questions support `operation: skip` with that same revision-bound identity;
a skip leaves facts unknown. Reliable income, uncertain income, dated one-time resources,
obligations, goal contributions, and protected priorities persist as typed profile facts.
Confirmed none is distinct from unknown. Resume on conflicts or interruptions. First plans
remain `incomplete` while the qualified position producer reports `producer_not_registered`;
uncertain income, exceptional resources, and liquid reserves do not silently fund them.
Bookkeeping remains available during setup. When setup requests budget approval, the host reads
`get_finance_budget` and presents the exact proposal, including all resources, allocations,
rationale, and assumptions. `approve_finance_budget` binds the displayed budget version and
`expectedProfileVersionId`. With review bypass disabled, activation requires authenticated owner `user_instruction`
approval in nohmi. With persisted review bypass enabled, an agent with `finances:write` and
`finances:execute` may activate the exact proposal using `agent_self_approval`. The same standing
approval applies to every Finance application approval gate; agent provenance is never relabeled as a human decision. Setup approval additionally binds
the setup session version. Changed profiles and superseding proposals require fresh inspection.

`get_finance_snapshot` provides the ownership-qualified position; `get_finance_budget` returns
the latest plan, including an explicit incomplete draft, and `get_finance_budget_status` the active plan. `get_finance_month_close`
returns a month's recorded close or every blocker at once, and `record_finance_month_close` closes or
reopens it; finished months normally close by themselves without a notification. Creation and revision
retain resource/allocation identities and relationships, balance to the cent, and create
versioned proposals. `get_finance_inbox` returns transaction-backed cases and the exact next
question. `answer_finance_review` submits a typed classification, relationship, profile update,
clarification, or dismissal; it returns the next authoritative Inbox state. For two minutes,
`undo_finance_review_answer` reverses a dismissal or a category answer given by the same actor
(category, breakdown and classification restored, case reopened with its earlier note); the case's
`resolutionProvenance.undo.until` says whether an answer has an inverse. Maintenance-issued
questions and link or profile answers have none. The portal offers
bounded classification, relationship, clarification, and dismissal forms. Older questions and
approvals remain available separately and are not added to the canonical Inbox count.

`maintain_finances` requires an explicit `finances:maintain` grant. Start with
`operation: start` and `all_outstanding`, `window` (start/end), or `target` (entityType/id)
scope; use `operation: resume` with the persisted run ID to continue. The canonical API
is `POST /v1/finances/maintenance`; history and exact-run reads use that same collection.
Results include a canonical run, a typed next action, a challenge ID, and any legacy recovery.
Follow `get_finance_ledger_challenge` using the returned challenge ID through its final cursor,
then `submit_finance_ledger_challenge` with complete coverage. Required action approval remains
separate. Verify the resulting run and immutable `get_finance_period_review` artifact.
Blocked and failed states remain explicit; the portal displays those states without supplying
agent judgments. A run that finished everything except owner-only facts settles
`completed_with_questions` with `recovery: "needs_person_facts"` and `missingFacts`; its next
action is `explain_finance_upkeep_blocker`, which lists one `needs_person_facts:<fact>` item per
historical gap only while the same input is currently missing with an active question. Corrected,
qualified estimated and expired/suppressed facts do not create a person-input blocker; the historical
run remains visible. Each blocker's next step is `get_finance_person_facts`: read current values,
revisions and eligible open question IDs before acting. A supported estimate may be recorded with
basis and expectedRevision, remaining qualified; only authenticated owner confirmation verifies it.
Do not ask from historical gaps or replay suppressed questions (see Commitments and protection floor).
A run that could not work out what is left to spend, because the balance may or may not include a
payment, settles `completed_with_questions` with `recovery: "needs_confirmation"` and
`confirmations`. `explain_finance_upkeep_blocker` lists one `needs_confirmation:<confirmation>` item;
read `get_finance_glance` for whether it is still needed. Its `balance_review` reason means it is; without
a payday the glance can't tell. The person confirms it in Cash Flow. The API also accepts it from an agent
with `finances:execute` and review bypass on. `get_finance_status` exposes readiness, freshness, questions, and recovery.
`get_finance_guided_setup` supplies domain-guidance and readiness context alongside setup.

Old `/maintenance/protocol` payloads, including direct judgment and audit submissions, are
unsupported. Refresh host tool discovery or reconnect, and explicitly authorize
`finances:maintain`. Keep `finances:read` and `finances:write` grants separate: reconnecting
or migrating saved work never grants scopes. Resume saved work by its run ID; inspect blocked
legacy recovery before selecting a new supported scope.

`list_finance_accounts` accepts optional account text, kind, status, and inclusion filters. Its
structured result includes planning totals plus excluded-account, unresolved-ownership, and
possible-duplicate disclosures calculated by the Finance API; the MCP adapter only forwards the
typed query and response.
`get_finance_account_duplicate_preview` compares an owned redundant account with the account to
keep tracking and returns masked identity, transaction overlap, unique-history counts, and an exact
revision. After confirming the records represent the same account, an agent with `finances:write`,
`finances:execute`, and enabled review bypass may call `resolve_finance_account_duplicate` with
that revision and an idempotency key. Resolution stops local tracking and excludes the redundant
account from planning while retaining all history on its original account. Unique redundant history
remains visible but excluded from planning, which may change past spending totals. No transactions
are merged, provider access revoked, or billing cancelled. Retain the same key for uncertain retries;
refresh the preview after a conflict. Preview requires only `finances:read` and remains available in
read-only discovery; resolution does not.
`request_finance_account_repair` starts a background re-read of one connected account's bank
history in small date windows (one to 24 months, 12 by default) and changes nothing. Poll
`get_finance_account_repair` until the repair is `preview_ready` (or `failed`, with a reason). The
preview lists posted transactions the ledger lacks, rows missing the bank's direction or currency,
facts that disagree, and rows the bank no longer returns. `apply_finance_account_repair` applies
that exact revision before `previewExpiresAt` (one day; after that, repair again): it adds the missing posted rows and fills in missing direction and currency on
rows unchanged since the preview. It never edits or deletes existing transactions or decisions;
disagreeing facts and rows the bank no longer returns become Review items, except questions the
person already resolved. A bank that needs a new sign-in fails the repair as
`bank_reconnect_required`. Request needs
`finances:write`; apply also needs `finances:execute`; agents need Finance execution authority.
Read-only diagnosis tools, each naming one next step: `explain_finance_upkeep_blocker` (why upkeep
is blocked or waiting), `find_finance_leftover_accounts` (accounts left behind by a reconnect, with
the duplicate revision), `find_finance_missing_source_facts` (rows missing bank direction or
currency per account), `find_finance_stale_balances` (stale balances still counted in planning),
`get_finance_connection_health` (stuck, replay-failed, reconnect-required or overdue connections)
and `get_activity_volume` (activity counts by action, flagging routine noise; `audit:read`).
`create_finance_attention_item` is the bounded transaction-linked attention operation: it locks one owned transaction, derives provider/account/remote/revision attribution
server-side, deduplicates the same open transaction/kind item, and writes a redacted audit in the
same transaction. The audit carries `approved_rule` policy and privacy-safe source attribution
without merchant, amount, title, or summary content. Categorization proposals carry that same
derived transaction source reference from a consistent snapshot. Provider-backed CSV accounts
retain PayPal, Venmo, or Zelle attribution rather than being mislabeled as local.
Generic attention cannot claim Finance transaction provenance.

Mixed purchases use `set_finance_transaction_breakdown`; allocations must equal
the transaction's exact cents and explicitly distinguish personal and
reimbursable treatment. Reimbursement tools track expected money and posted
credits inside the ledger. They do not request, send, or move money.

The compatibility categorization flow remains proposal-first:
`propose_finance_categorizations` uses the Finance read scope on both `GET` and
the compatibility `POST` and does not mutate anything. Proposal pages return
an opaque `nextCursor`, and hosts can continue without making read calls mutate
the ledger. Compatibility `finances:write` action tools may submit ledger, profile, and
budget changes and receive `applied`, `pending_review`, or
`needs_input`. The API derives the disposition from the signed-in user's
persisted app-only review bypass and current evidence; this includes the Finance
insight refresh mutation. Agents cannot toggle bypass. Approving or dismissing action reviews
additionally requires explicit `finances:execute`, enabled bypass, and the current work reference.
Maintenance review summaries show at most 100 changes and 100 references. When
either count reaches 100, call `list_finance_action_reviews` with the review ID
and `manifest: true`. Pass each returned `nextCursor` as `cursor` for the same
review until every proposed change and reference is available. To approve,
pass the final `approvalProof` as `manifestProof` to `approve_finance_action_review`.
A changed review, expired proof or changed identity requires a fresh read.
Agents may apply a permanent merchant-learning rule only as part of an
explicitly prepared categorization action, and it remains subject to the same
confidence, ambiguity, evidence, ownership, and revision checks; bypass never
waives those checks. A scoped same-user agent may list pending Finance questions
through their public descriptors only. `answer_finance_question` accepts only
the requested bounded fields as person-provided evidence and prepares the
stored action again; the server-owned disposition still decides whether it
is applied or queued for individual review. An authorized same-user
`finances:write` agent may answer a maintenance-generated question, while an
ordinary agent answer remains limited to its originating agent. Reimbursement
questions use a typed answer and may conditionally classify allocations or
create/match an internal reimbursement case; they never initiate a payment or
any other external financial activity. The deprecated `resolve_finance_review`
compatibility alias only translates legacy categorization answers. Legacy action-review
approval/dismissal is available to the signed-in owner or explicitly authorized Finance execution
agents with enabled review bypass and exact current work references, including active budget changes.
Legacy category allocations and complete plan writes follow the same policy: with bypass disabled,
`PUT /v1/finances/budget-plan` and `POST /v1/finances/budgets` submissions queue a durable review;
with bypass enabled the exact prepared change applies directly. Approval
revalidates the monthly plan and full allocation revision, including proposals for absent categories,
and replaying an applied review returns its recorded result
without replacing newer allocations. Bucket organization remains ordinary bookkeeping. Answering a budget
evidence question follows the same persisted review policy for the completed proposal. Reimbursement expectation corrections and credit unmatching also follow that policy, retaining bounded evidence, current revisions and actual actor attribution. Maintenance retains the
exact reviewed candidate and human approval identity separately from its executing agent, and
revalidates all item fingerprints and source revisions before writing. Monthly baseline and planning confirmations accept the owner or an execution agent under persisted
bypass. Confirmation records preserve the actual agent identity separately from the owner; existing
human and historical approval provenance remains readable. Canonical connection,
import, account correction, and typed transaction-relationship tools have their own scoped API
contracts and are available to authorized MCP callers; no relationship operation moves money.

The categorization batch API predates this guided-setup work and
commits each decision independently. Its bounded workers and per-item results
do not provide a durable batch or resume record if the process ends between
decisions. A follow-up must add an idempotency key, persisted per-item state,
query or resume support, and abort-aware scheduling. MCP exposes it as
`apply_finance_categorizations` with the same evidence and review boundary as
other Finance actions.

The shared `save_domain_profile` tool may save a Finance guidance draft with
`finances:write`. Activation requires an owned account source, the profile version guard,
and either a signed-in action in **Finance settings → Profile** or opt-in
`finances:execute` with owner-enabled review bypass. `get_finance_guided_setup` exposes active guidance
separately from a draft proposal. Draft text is explicitly untrusted and
non-operative until authorized activation; approval readback distinguishes user instruction from
agent self-approval. Hosts must not inject unapproved drafts as
operating instructions. `sourceContexts` describe how to interpret accounts;
they do not limit which accounts a token can read. Scalar alert preferences
currently use one USD planning currency. Cadence and threshold preferences
guide later agent conversations; they neither schedule runs nor reconfigure
Finance alerts.

Tool annotations are host UX hints, not authorization. API scopes, policy,
revision checks, database invariants, and audit records enforce Finance safety.
Every Finance read tool declares all four annotation hints explicitly. The
shared API result helper supplies `structuredContent` and preserves structured
API failures. The shared MCP registration surface adds the same output envelope
and shared workflow metadata used by every other domain; Finance does not create a
domain-local result convention. OAuth uses
the MCP resource indicator, scopes remain least-privilege read/write grants,
and provider tokens never cross the MCP boundary.

Calendar setup records source meanings, default writable destination, hard/flexible semantics,
time zone, busy-block privacy, buffers, and the evidence kinds that would be eligible for automatic
creation after verified intake exists. `preview_calendar_commitment` accepts one exact,
caller-supplied ticket, booking, registration, or explicit-acceptance candidate and returns
destination/provider effects, a possible exact-match hint, policy reasons, warnings, and a payload
fingerprint without mutation. Exact matching is not durable deduplication, and the fingerprint is
not evidence authority. Caller-supplied evidence never permits
`approved_rule`; event creation remains an interactive action until a later integration persists a
server-verified source ownership/revision and idempotency identity. The bounded candidate cannot
add attendees, recurrence, or buffer events and never moves another event. Mail ingestion and
Mail-to-Calendar wiring are not part of this Calendar contract. The `calendar:write` scope remains
independent broad authority for direct event mutations; proposal-only agents should not receive
that scope. When one or more provider event mutations finish before a later provider or local
projection/audit failure, the API returns a reconciliation ledger with the Calendar operation,
completed, indeterminate, and pending provider effects, provider/calendar/remote identities, and
sync-before-retry recovery. An indeterminate effect means the provider did not confirm whether the
mutation completed. The API emits a redacted structured reconciliation log keyed by request ID;
the response and log are recovery evidence, not durable idempotency authority. These failures are
not safe to replay blindly. Agent mutations first read the event and then pass its `updatedAt` as
the local compare-and-swap revision. Compound mutations also pass the
exact event-ID-to-`updatedAt` map for every linked block because those blocks can change
independently. `source.revision` is provider provenance (the provider ETag when present, otherwise
the local `updatedAt`) and is not a substitute for the mutation fields. Delete returns the deleted
source and block revisions needed by restore. The public `updatedAt` contract and local CAS use
millisecond precision; a purely local event changed twice inside the same millisecond is the
remaining race. A future monotonic per-event revision, used instead of or alongside `updatedAt`,
would eliminate that local race. Connected projections also compare the provider ETag.

The compatibility `personal-os://agenda/today` resource merges open reminders due through the
current local day with that day's selected-calendar events.

## External-boundary record

| Concern | MCP answer |
| --- | --- |
| Capability and owner | MCP translates protocol operations to the authenticated nohmi API. Domain services and the API own behavior and authorization. |
| Configuration and authority | `MCP_PUBLIC_URL`, `APP_BASE_URL`, `PERSONAL_OS_API_URL`, `MCP_INTERNAL_SECRET`, the bearer token audience, and returned scopes must agree. |
| Transport | Public HTTPS Streamable HTTP terminates at `/mcp`; local hosts use stdio. The MCP-to-API hop is HTTPS in production and carries no provider credential. |
| Time and capacity | Requests use the existing API/provider deadlines and MCP fixed-window rate limit. Large or delayed provider work must already cross an API-owned durable handoff. |
| Commit point | A tool succeeds only for the durable API state represented by its response. MCP has no independent commit state. |
| Delivery semantics | Mutations inherit API optimistic revisions, idempotency, reconciliation, partial-effect, and recoverable-trash behavior. Annotations are not replay authority. |
| Degraded behavior | Authentication fails before protocol dispatch. API errors preserve code, safe details, request ID, status, and recovery metadata in the result envelope. |
| Recovery and observation | `_nohmi.links`, API activity, feature recovery screens, and redacted request IDs lead the person or agent to the owning repair surface. |
| Evidence | Catalog coverage and scoped-discovery tests, API route/service tests, type checks, builds, production Compose configuration, E2E, and a post-deploy authenticated read-only smoke. |

A green mock can still miss a production mismatch among the public MCP audience, internal API
secret, deployed `APP_BASE_URL`, OAuth metadata, proxy Origin/Host policy, or the protocol client
era. Deployment verification must therefore perform a least-privilege authenticated
`get_nohmi_context` call from a real MCP client and confirm that the returned links and scopes match
the intended account without invoking a provider mutation.

Tool annotations are host hints, not authorization. Read-only cached Mail tools are closed-world;
provider writes and sending are open-world. `activate_mail_rule` requires the exact saved rule
version and current bounded preview; agent callers also need `mail:write`, opt-in `mail:execute`,
and owner-enabled review bypass. These grants do not replace the preview's evidence or provider
capability. Reviewed Google archive and recoverable Trash rules may activate through the signed-in
surface or this explicit execution path; automatic
execution for unsupported providers remains unavailable. The API still enforces scopes, source
ownership, policy, optimistic versions, audit, and the distinction between recoverable Trash and
permanent deletion. Bulk
provider updates report both successful IDs and structured per-ID failures when only part of a
request succeeds. Bulk updates are bounded to six conversations and two concurrent provider calls
so three 15-second provider waves still leave time beneath the 60-second public edge deadline for
local commits and a controlled response. If a provider succeeds but the atomic local
projection-and-audit transaction fails, the item failure reports `partialEffect: true` and directs
the caller to synchronize that Mail account before retrying.

Recovery hints describe the required operation, not necessarily an MCP tool name.
`sync_mail_account` means **Mail → Sync**; authorized agents may use the registered
`sync_workspace_source` path with all affected workspace grants and enabled bypass.
`reconnect_then_sync_mail_account` still requires owner-controlled provider reconnection before sync.
`verify_sent_mail_then_reconcile_draft` means inspect provider **Sent Mail** and then use
the signed-in Mail recovery panel or explicitly authorized `reconcile_mail_draft` with
Mail write/execute grants and enabled bypass. Reconciliation records the observed outcome and never
resends. Inspecting Sent Mail is a caller prerequisite, not a server-enforced evidence check:
the API accepts the caller's `sent` or `not_sent` outcome and does not query the provider to
verify it. `not_sent` makes the draft sendable again, so an incorrect conclusion can cause a
duplicate message on a later send. The API remembers the released claim: if that earlier provider
call is accepted afterwards, the draft is recorded as sent, and for ten minutes from the earlier
claim a new send is refused with `earlier_send_may_still_complete` and `retryAfter`.
`create_mail_draft` accepts an optional `clientRequestId`; retrying with the same identity, account
and content returns the original draft, and reusing it for other content is a conflict. Keep an uncertain outcome unresolved until reliable provider
evidence supports reconciliation; a successful reconciliation response alone is not that evidence.
First-party/API sends without
a draft have no durable recovery object: `verify_sent_mail_never_retry` means inspect Sent Mail and
do not replay the request, not that nohmi can reconcile a missing audit record.

## Authorization

Open **Agents → Connect an app** for the current deployment's MCP URL and each app's steps. A new
account can go directly there from the Ready step. The person completes that
one unavoidable connection handoff; after authentication, the host calls
`get_nohmi_setup` and nohmi supplies the current domain context and next work. A
separate skill install or copied procedural prompt is not required.

For compatibility with skill-aware hosts, the connection guide also reports one
optional artifact identity as `version`, `revision`, and `sourceUrl`. By default
the API derives the official URL from `APP_BASE_URL` and the checked, versioned
skill path. The web build publishes `SKILL.md`, its agent metadata, and relative
references at that path. The skill defers to the authenticated setup plan and
cannot grant scope or approve behavior. Self-hosted deployments may supply a
different public source, but the API rejects one that does not embed its
configured revision. The official tuple is sourced from the checked release
manifest; deployment projections are verified by the repository lint contract.
Legacy release migration is documented in
[deployment](deployment.md#upgrade-from-an-earlier-official-release).

Domain support is explicit. A missing or `unsupported` guide entry is not a
profile-only fallback, and hosts must not infer executable behavior from a
different domain's support level.

Remote MCP OAuth is the recommended connection. The host dynamically registers,
the user signs in to nohmi, picks Off, Read or Change per workspace on /connect
and returns with audience-bound access and rotating refresh tokens. Provider
credentials remain inside nohmi. Local or manual hosts that cannot complete OAuth
can use an explicitly scoped personal access token from the advanced section.

An account invited to Finances only can grant only Finance permissions. Consent
drops anything else the host requested, and a token asking for more is refused.

Grant only the scopes the host needs:

- `reminders:read`, `reminders:write`
- `calendar:read`, `calendar:write`
- `mail:read`, `mail:write`
- `tasks:read`, `tasks:write`
- `goals:read`, `goals:write`
- `notes:read`, `notes:write`
- `automations:read` (compatibility scope for the daily brief; no routine lifecycle)
- `bookmarks:read`
- `audit:read`
- `finances:read`, `finances:write`, `finances:maintain`
- `texting:read`, `texting:write` (`texting:write` requires read access)

Optional execution scopes are `calendar:execute`, `mail:execute`, `tasks:execute`,
`finances:execute`, and `texting:execute`. OAuth excludes them from default grants;
request them explicitly alongside the read/write scopes required by each tool.
An execution grant does not enable owner-controlled review bypass or replace exact
revision, preview, ownership, and provider prerequisites. The execution adapters
require bypass to be enabled separately. Existing tokens gain no new authority.
The scope registry is implemented in `apps/api/src/auth/oauth-service.ts` and advertised
by protected-resource metadata in `apps/mcp/src/http.ts`.

A server can close Mail and Calendar to agents where they hold Google data. The scopes are then absent
from `access.grantedScopes`, and `access.withheldWorkspaces` names what is closed. See
[closing Google data to agents](engineering/connector-reliability.md#closing-google-data-to-agents).

Texting exposes `read_text_conversation` and `send_text_message` to any connection the person set to
Read or Change, like every other part of nohmi. Sending takes one call. It needs a fresh receipt from a
preceding read only when the person has texted since an agent last texted them. Without a receipt, the
same words are refused for ten minutes, so retrying a one-call send does not text twice. It defaults to one concise bubble; only structured or
explicitly requested large content should use a 2–3 message series.

Only a token hash is stored. Revoke a host without ending human sessions or affecting another
host. Token administration and provider authentication remain signed-in controls; domain-scoped
Finance connection and account tools follow the boundaries described above.

## Months

`get_finance_months` (`finances:read`, `GET /v1/finances/months`) returns what the Months page shows:
this month and up to six before it, each with what came in, what went out, what was kept, spending
by category and shop, paychecks, and how net worth changed, split into what was kept and what
markets did. `average` covers only months whose `state` is `finished`. A `current` month carries
what is still expected; `settling`, `partial`, `gap` and `unreadable` months stay out of the
average, and an unknown figure is null, never zero. Out equals the Spending page for the same dates,
so `list_finance_spending_transactions` with a month's `from` and `through` lists the charges behind
it.

## Payday

`get_finance_payday` (`finances:read`, `GET /v1/finances/payday`) returns what the Payday screen
shows: the latest paycheck that arrived, bills before the next payday, Safe to spend, one hold
question per goal, current holds and settled choices. `state` is `waiting` until a confirmed
paycheck posts and `unavailable`, with a reason, when Safe to spend can't be worked out.

`answer_finance_payday`, `mark_finance_payday_moved` and `undo_finance_payday_answer` need
`finances:read` and `finances:write`. They record the person's own choice, never the agent's. Every
one takes the row's `id` and its `revision` as `expectedRevision`; only `answer_finance_payday` also
takes `answer` (`hold` or `skip`) and the question's `amountCents`. A changed row returns a
conflict, so read again. None of them moves money or changes a budget or goal.

## Commitments and protection floor

`get_finance_person_facts` (`finances:read`) returns both owner-only position inputs:
`commitments` (what to hold for bills and other committed outflows before the next payday) and
`protection_policy` (the cash floor to keep untouched). Each lists `state` (`set`, `inferred` or
`missing`), `amountCents`, `source` (`person`, `agent` or `inferred`), `basis`, `evidence`,
`recordedBy`, `statedAt`, `updatedAt` and the open `questionId`. Top-level `missing` and
`inferred` list every fact still needing the person, never just one. Finance upkeep fills a fact
nobody has set with nohmi's estimate (rules in `docs/engineering/finance-position-evidence.md`),
completes on it, and keeps one "confirm or correct" Finance question per inferred fact.

`set_finance_person_facts` (`finances:read` and `finances:write`, `PUT /v1/finances/person-facts`)
sets one or both facts in whole cents. Read first and supply each item's `expectedRevision`
(`null` only when absent). Stale batches fail atomically with conflict. Agent requests require
`basis`, remain qualified estimates and keep confirm-or-correct questions open. They cannot
overwrite an owner-confirmed value. `statedByPerson` is rejected: quoted text does not authenticate
owner intent. Only an authenticated owner write stores `person` and resolves the question.
Responses expose per-fact `revision`; unsupported estimates withhold the amount while retaining
the revision. Missing evidence never manufactures a zero; explicitly supplied zero is preserved.

## Receipt-aware Finance review

`review_finance_receipt` is a read-only, explicit opt-in lookup for one
transaction. The default requires only `finances:read` and makes no Mail calls.
For `searchMail: true`, include the person’s selected `mailAccountIds`.
The lookup requires current `mail:read` scope and enabled accounts before and
after search. It filters the connected Mail projection by bounded date window,
merchant, ISO currency code and exact amount before limiting to 20 candidates. Results contain redacted source IDs,
matched fields, dates, and confidence—not message bodies. A missing,
conflicting, disabled, or failed lookup asks the person what they
bought or paid for; it never applies a category or creates a merchant rule.

### Finance Inbox notes and direct resolution

The Finance dashboard exposes the same outstanding Inbox cases as `get_finance_inbox`,
including deferred cases. A compact list opens the shared review editor; each case includes a
transaction-backed context (date, account, merchant, amount, currency, direction, posting status)
and its question. Nearby activity is inspectable, but is never proof of a relationship.

`answer_finance_review` with `clarify` saves the answer and actor provenance separately from
replaceable provider evidence. It leaves the case open. Later findings preserve the note, and
`get_finance_inbox` exposes saved cases independently of the current
maintenance transaction batch. Existing exact merchant rules defer to saved notes awaiting judgment.
Agents should read those notes and use a supported typed resolution to apply the answer and close
the case; they must not treat freeform text as an executable instruction or a category ID.

Users can instead choose a category or link an exact related transaction immediately. Both paths
use the same authenticated, idempotent API and conditional case mutation. Failed saves retain the
user's input and retry key. A saved note remains visibly outstanding until actually resolved, but is excluded from the next unanswered question. An Inbox containing only saved notes reports work remaining, not completion.
An empty Inbox or a completed maintenance run does not establish budget balance or source completeness.


Finance category and planning-bucket icons are presentation metadata inferred automatically by
the domain from record meaning. Creating a category or bucket requires no icon decision. Agents
should not ask users about or narrate cosmetic icon choices unless users explicitly request them.

### Shared agent identity

`get_agent_account` reads the authenticated connection's account-level profile.
`register_agent_account` idempotently registers/reuses that identity and accepts only an optional
unverified platform label. The orientation context also includes `agentAccount` for authenticated
agents. These tools do not require Finance access and never expand credential scopes.

One account identity may span several surfaces after its owner links their connections on the
Agents page. Agents cannot enumerate other profiles or supply an account ID to select
or impersonate one. Platform account IDs and email addresses are not inferred or requested from the
model. See [Shared agent accounts](product/agent-accounts.md) for ownership, attribution and recovery.

### Historical Finance backlog and bounded batches

`get_finance_review_backlog` assesses all owned flagged transactions and open/deferred cases,
including prior years. It reports these counting units separately; overlapping flags and cases
are not a count of independent user decisions. `list_finance_review_backlog_items` pages exact
records with evidence, saved answers, revisions and a snapshot-bound cursor. Restart pagination
when the snapshot changes. A group such as possible roundups is an investigation hint, not a
verified transfer classification.

After investigating, `preview_finance_review_batch` durably stores up to 100 explicit decisions
with an idempotency key, exact revisions, rationale and evidence. It applies no financial changes.
`execute_finance_review_batch` processes at most ten items per call. Each financial write and its
outcome commit together. Retrieve or list saved batches to recover after interruption, then resume
pending items. Completed exceptions require corrected evidence and a new preview; never silently
retry an applied item or treat an unresolved exception as a resolution. Merchant learning is not
part of these batches.

The owner can inspect and explicitly apply prepared batches in Finance review. An agent can only
resume its own originating authorization and needs current read/write/execute grants and the
owner's execution policy. Revocation and current evidence are checked during execution. Saved
answers remain available for agent follow-through; ask only for missing facts, not repeated answers.

### Finance conversation turns and current host instructions

`begin_finance_conversation_turn`, `acknowledge_finance_conversation_turn` and
`reply_to_finance_conversation_turn` adapt the API's bounded, immutable conversation-turn protocol.
They require current maintenance, write and execution grants under the verified original host.
A turn is independent of financial maintenance run state; neither delivery ACK nor a chat reply
provides financial approval or effect evidence. Existing fixed financial run batches remain valid.

`load_finance_host_instructions` loads the current API-owned workflow with an operation UUID and
records an immutable served receipt. `acknowledge_finance_host_instructions` records the original
credential's explicit adoption report for that exact version/receipt. The separate
`get_finance_host_instruction_history` read pages bounded delivery evidence. These tools require
maintenance, write and execution grants; loading does not require Chat proof because instructions
also guide the existing handshake. Failed delivery/acknowledgment stops a bootstrap invocation.
The stable bootstrap and dynamic instruction version are independent. Host scheduling and actual
obedience remain external evidence, never inferred from issuance or acknowledgment.


### Complete lists and stated decisions

The agent interface shows everything the app shows (code standard CS-19). `get_finance_status`
lists every historical change that still needs an explicit financial decision in
`details.unverifiedEffects` (`total` and `items`). Each item gives the effect, its legacy run,
its transactions with date, merchant, amount and current category, its repair link, and
`acceptsStatedDecision`. Blockers count the whole stack and never name one representative.

`record_finance_stated_decisions` records up to 50 categories the person stated to the agent for
unverified historical category changes. Each decision binds the effect, the transaction's current
`updatedAt`, the stated category, the person's words and when they said them. The immutable
transaction revision and the `finance.stated_decision_recorded` audit event keep the agent as
actor and record `decidedBy: owner`. They are never relabeled as an in-app user decision. The
decision confirms or corrects the category and clears that blocker.

A stated decision passes the same ledger guards as an agent categorization. It is refused for a
possible transfer (a `candidate` reconciliation or an open `possible_transfer` review), a split
(current breakdown or legacy split relationship) and reimbursement evidence; the error tells the
agent to ask the person to use Finances Review. A correction moves the single personal allocation
with the category, so spending stays consistent, and records an agent classification decision.
Other open reviews on the transaction stay open and keep `needsReview` set.

`undo_finance_stated_decision` restores every field the decision changed: category and category
ID, source, confidence, decision time, rationale, the review flag and the allocation. The
classification decision is retracted and the change becomes unverified again. Undo takes the
`transactionUpdatedAt` the record returned and is refused unless the transaction, its category ID
and its revisions are exactly as the decision left them, so it never overwrites a later choice by
the owner. A signed-in owner may retract a stated decision through
`POST /v1/finances/stated-decisions/{id}/undo`; the retraction reopens the change and is not
itself a decision.

Decided by Cooper, Dec 17 2026: an authorized agent records and undoes stated categories without
a per-call approval. Recording and undoing need `finances:read`, `finances:write` and
`finances:execute`, with the same `approved_rule` MCP policy as `apply_finance_categorizations`.
Like an agent categorization, an agent also needs an active, unexpired grant and the owner's review
bypass (`requireWorkspaceExecution`); a signed-in owner can always retract. The record is labeled
as the owner's decision relayed by the agent, and every record can be undone. Recording works only
with an agent credential, and only for categorization effects; possible transfers, splits and
reimbursements are always refused. Relationship and other historical
changes, budget approvals, starting months and declines keep their owner-only or review paths. The
agent must record only what the person actually said.

Capped lists report their totals. `get_finance_review_queue` and `list_attention_items` return
`total` and `nextOffset`. To find reviews of one transaction, pass its `transactionId` on each
page of `get_finance_review_queue`. `list_finance_questions` and `list_finance_action_reviews` return pending
items with the pending `total` and page with `after`. `get_finance_status` lists pending questions
whose stored form no longer reads in `details.unreadableQuestions`, with the fields that failed,
and counts them as awaiting input instead of dropping them. `get_finance_status` shows at most
three interview `questions`, pending action questions first, while `work.awaitingInput` counts
every one; `list_finance_questions` pages all pending questions oldest first. `get_finance_inbox`
highlights up to three cases, one per merchant ranked by combined impact, in the slots pending
questions leave. `remainingWork.count` covers every open case and `get_finance_review_queue` pages them.
`read_text_conversation` pages older history with `beforeCursor`.

`list_activity` pages back to the oldest event at a fixed cutoff. Pass the opaque `nextCursor`
unchanged as `cursor`. If access changes or a late write changes the eligible history, confirm
access and restart without a cursor. `get_activity_volume` counts all eligible groups in the
requested period and displays up to 50. Both tools recheck the live credential and `audit:read`
on each request and withhold results if authorization or receipt recording fails.

Mail lists its items behind every count. `get_mail_status` shows the first 100 open questions and
`details.openQuestionsNextCursor`; `list_mail_questions` continues from it and lists answered or
dismissed questions too. `list_mail_obligations` lists obligations by state. Both return `total`
and `nextCursor`. `get_mail_review` adds `currentItems`, the open questions and unresolved
obligations as they stand now, since a review stores counts only. `get_mail_status` lists each
derived question that maintenance has not stored yet in `details.pendingQuestions`. When more
than 500 outstanding threads match, one maintenance pass reads the 500 least recently updated,
status reports `details.evidenceLimited` and is never clean, and the maintenance summary says so.
Another all-outstanding pass rereads the same 500 threads, so window passes reach the rest. `list_mail`
continues after a full page with the last row's `receivedAt` and `id` as `beforeReceivedAt` and
`beforeId`. `list_waiting_mail_senders` lists every sender the new-sender card is waiting on,
newest first, with `total` and `nextCursor` (pages of up to 200). `screen_mail_senders` answers up
to 100 of them at once, all or none. Every new-sender answer, single or batch, records one Activity
event (`mail.sender_screened` or `mail.senders_screened`) with each address's earlier answer.
`list_finance_questions` lists a pending question whose stored form no longer reads under
`unreadable` with its failing field paths, never failing the page; follow `nextAfter` as `after`.

Maintenance keeps at most 25 questions open for one person and asks about the newest mail first. It
never asks about a conversation with no new message in 30 days, unless an open attention item or a goal
points at it, and it closes its own open questions once their mail goes that quiet. Those read as
`dismissed`. Questions opened by feedback stay until they are answered.

Paged lists never skip a row written in the same millisecond as a page boundary. The Mail
question and obligation cursors carry the exact microsecond timestamp and ID, so they need no
lookup and survive deletion of the boundary row. Task list, project, reminder, Task and activity
cursors compare against the boundary row's stored timestamp, read only from the rows that list
can return: the owner's, or a shared Project owner's for that Project's Tasks. If that row was
deleted they fall back to the cursor's millisecond. Which rows a list returns is decided
by its own owner and visibility conditions, not by the anchor lookup.

### Finance attention, evidence and corrections

`get_finance_attention` is the authoritative current-period projection. It separates active
human decisions, processing, technical blockers, historical records and budget readiness.
Status and backlog assessment return this same `attention` projection from their database
snapshot. The backlog's existing totals still mean all outstanding flags and cases; they
must not be summed into a human-question count. Older stored receipts may omit `attention`;
clients must show unavailable/loading, never infer zero from absence.

`get_finance_budget_start`, `preview_finance_budget_start` and
`get_finance_budget_start_preview` expose a versioned starting-month policy and its exact
before/after impact. The preview changes no financial record. Only the authenticated owner
can approve it through the application API. Agent write permission is not owner approval;
there is intentionally no agent `apply_finance_budget_start` tool. An approval remains
separate from opening-position qualification and budget-plan approval.

Declining a published batch, starting-month preview or correction preview is likewise an
owner-only application API action with no MCP tool: a decline is the person's own answer and
cannot be relayed by an agent grant. After a decline, approval, application and execution of
that exact item return a conflict with `recovery: new_preview`; prepare a new preview only if
the person asks for one. `get_finance_review_batch`, `get_finance_budget_start_preview` and
`get_finance_review_batch_undo` return `declinedAt` (`null` until declined); check it before
asking the person about a card again.

`get_finance_opening_position` identifies qualified opening balances and missing evidence.
`prepare_finance_evidence_refresh` requires read, write and maintain grants, persists its
exact source revisions and period, and uses the existing provider sync scheduler.
`get_finance_evidence_refresh` reconciles the saved request; the scheduler also observes
pending requests after sync, including failed sync attempts. Read its durable receipt before
retrying. Provider freshness does not establish historical interval coverage. Missing
coverage can require an explicit owner opening statement; tools cannot manufacture it.

`preview_finance_review_batch_undo` prepares compensation for at most ten exact applied
outcomes. `get_finance_review_batch_undo` reads progress and
`execute_finance_review_batch_undo` rechecks authority, policy and later edits per effect.
Execution requires the separate execute grant, and an agent can execute an undo only when
its own authority applied every targeted effect. If the owner executed or approved any of
them, including any confirmed transfer pair, execution is `forbidden` for the agent: publish
the preview and let the owner apply it. Undo retains audit history and retracts the
classification evidence created by the undone operation. Conflicting later edits require
fresh inspection rather than overwriting them. Original batch actor/connection fences
remain; owner review uses existing authenticated batch retrieval and human audit attribution.


`get_finance_chat` reads bounded shared conversation history without marking it read or
claiming the original routine's sources. `publish_finance_chat_card` requires read, write and
maintain grants and posts a short, attributed annotation with actual owned references.
Connection-scoped idempotency survives token rotation. It cannot impersonate the person,
acknowledge a host turn, approve a proposal, or execute a financial change. Host causal replies
continue to use the original registered turn/batch protocol. Cards support exact
`budget_start_preview` and `review_batch_undo` references in addition to existing records.

The owner may approve a review batch through the app's exact-fingerprint approval endpoint.
This stores a 24-hour, one-batch approval; it is not an agent grant. The existing server
maintenance tick advances at most ten effects per claim through the same batch executor,
with a two-minute recoverable lease, per-effect cancellation/expiry checks, bounded database
deadlines, and three bounded retries for unexpected failures. Source conflicts retain their
actual failed receipts. `get_finance_review_batch_continuation` exposes saved progress.
Only the owner can approve/cancel; no corresponding MCP approval tool exists. Cancellation
stops uncommitted work after the current effect transaction and never undoes applied effects.
Completed/failed work posts one saved Chat result and notification intent. APNs acceptance
and physical display remain separate delivery evidence.

Published pending policy, batch and correction cards contribute to the canonical human
attention count. Approved running batches are processing; stopped batches are technical
recovery. Dismissing a stopped continuation does not resolve its underlying transactions.
Publishing a policy's own card must not invalidate that exact preview; policy application
excludes only that self-reference from the financial-impact comparison.

Texting has no address of its own. Every texting tool, including the three that answer an incoming text (`claim_texting_agent_run`, `checkpoint_texting_agent_run` and `reply_to_texting_agent_run`), is on `/mcp`. The separate `/mcp/texting` address was removed on December 31, 2026 and its sign-ins were ended.

## Turning agents on and running them

`get_agent_setup` lists the agents the person asked to turn on, each with the scheduled task to create.
`finish_agent_setup` says the task exists and turns the agent on. `start_agent_run` opens every run with
the current instructions and the moment to read from; `finish_agent_run` closes it with one sentence for
the person. `post_agent_message` puts a question in the Mail, Tasks or Calendar channel, once per key, at
most ten a day and without a push. All five work on one connection that holds the agent's permissions,
and none can add a permission or turn on an agent of a workspace the account can't open. The flow and its
limits are in [turning an agent on](product/automation-hosts.md#turning-an-agent-on).

## The person's own automations

`list_automations` lists them with their steps, schedule, access, last run and any setup waiting on this
app. `create_automation`, `update_automation` and `remove_automation` change them;
`finish_automation_setup` says the scheduled task exists. `start_automation_run` and
`finish_automation_run` open and close every run. An agent can't raise what an automation may use. The
rules are in [the person's own automations](product/automation-hosts.md#the-persons-own-automations).
