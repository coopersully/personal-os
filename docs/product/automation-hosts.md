# External automation hosts

- Status: Target interoperability contract; H0 feasibility completed, launch proof still blocked
- Last verified against official platform documentation: 2026-09-14

## Product decision

The [Finance MVP](finance-workspace-plan.md) requires separate end-to-end maintenance and SMS
continuation evidence for both Codex and Claude. The capability descriptions below are candidates,
not interchangeable proof: document the exact supported product surface, unattended permissions,
continuation mechanism, runtime availability, measured latency and cost. A successful initial MCP
call does not prove a later SMS reply will wake or resume the host.

nohmi does not own maintenance schedules. The person chooses an external platform and configures
where and when an automation runs there; the host connects to nohmi through MCP or another
authenticated API surface and invokes one high-level intent such as `maintain_finances`.

Every remote host connection requires public HTTPS, including the production MCP-to-API hop. Bearer
credentials and User Knowledge must never cross a plaintext remote connection.

The external host is the sole authority for cadence, wake-up, pausing, resuming, and delivery of
the invocation. nohmi owns the meaning of the tool, purpose-bound User Knowledge retrieval, source
synchronization, policy, durable run state, idempotency, resumability, questions, approvals,
recovery, audit, and the verified result. nohmi must not create, edit, activate, or execute a
recurring maintenance schedule.

“The external host” describes authority for each individual schedule, not an exclusive owner for a
workspace. The person may configure multiple hosts, multiple schedules on one host, or overlapping
invocations of the same maintenance intent. nohmi must not reject that topology merely to simplify
coordination. It records the invoking connection, host-declared automation identity when available,
non-secret credential reference, trigger, requested scope, and idempotency identity, then coalesces
or resumes compatible durable work and isolates incompatible scopes without duplicating external
effects. Bearer tokens and provider credentials never enter durable schedule metadata.

Every declared schedule receives an immutable nohmi-owned local identity. When the host exposes a
stable automation identity, nohmi binds it to that local identity; when it does not, setup creates
the local identity before the first invocation. Invocation, run, health, revocation, idempotency,
and coalescing records carry that identity so schedules remain distinguishable and independently
revocable without requiring a host-specific identifier.

nohmi may store a user- or host-declared expected cadence, the last observed invocation, and an
expected, overdue, or unknown check-in state so the person can see whether an external automation
appears healthy. This metadata is observational only: changing it does not update the external
platform, and reaching an expected time does not enqueue or start maintenance. The UI must direct
the person to the owning platform or provide setup instructions when a schedule needs to change.
When several schedules exist, health and repair are shown per declared schedule rather than reduced
to one workspace-level owner.

## Supported scheduling patterns

| Host pattern | How it invokes nohmi | Product constraint |
| --- | --- | --- |
| ChatGPT scheduled task | A web or mobile task runs on a time schedule or supported app event and may use the connected tools, plugins, and skills available to its chat. | Plan and workspace availability vary. Direct invocation of a custom remote nohmi MCP server from this surface is an unverified target pattern and must not be advertised until production-tested. |
| Codex project automation | A desktop scheduled task runs in its configured local project or isolated worktree and may use configured plugins or skills to invoke a nohmi adapter. | The machine and desktop app must remain available for local work. End-to-end nohmi MCP or API invocation remains a target pattern until the exact plugin, skill, credentials, network access, and unattended permissions are verified. |
| Claude recurring task in Cowork | A scheduled Claude session uses its configured connectors, tools, skills, or plugins to call nohmi. | Availability differs between local and cloud scheduling; nohmi must resume safely after missed or duplicated invocations. |
| Claude Code routine | A schedule, API call, or webhook starts a routine that invokes nohmi MCP. | The routine is an adapter and must not reproduce the workspace playbook or retain private state as the only memory. |
| Gemini scheduled action | Gemini invokes a configured action on a recurring schedule. | Account, region, plan, and application availability may vary; the nohmi run remains authoritative. |
| Gemini CLI headless automation | A script or operating-system scheduler launches Gemini CLI with nohmi configured as an MCP server. | Use bounded non-interactive input, explicit credentials, stable exit handling, and nohmi idempotency. |
| Generic cron, launchd, systemd, or automation service | The scheduler invokes a small authenticated CLI or HTTP/MCP adapter. | Never embed provider credentials, a copy of the user's memory, or workspace orchestration in the schedule. |

## Saved prompt contract

A scheduled prompt should contain only:

- the nohmi maintenance intent;
- the immutable nohmi-owned local schedule identity created during setup;
- a bounded scope when the person selected one;
- whether the host should report only actionable results or every completed run; and
- an instruction to return the durable nohmi state rather than guessing after an interruption.

It should not contain the domain procedure, personal profile, category rules, confidence
thresholds, provider credentials, or a promise that the host will remember prior runs. Those belong
to nohmi's API-owned playbook, User Knowledge, rulebook, and run state.

### Current server instructions

Approved target policy (November 10, 2026): Finance schedules save a stable bootstrap that loads
current approved, API-owned instructions at every invocation. The workflow version is independent
of the bootstrap version. Loading or acknowledging a new workflow never changes the host's cadence,
schedule identity, grants or financial approval policy. If current instructions cannot be loaded or
acknowledged, the invocation stops and reports the failure instead of running cached procedures.

nohmi records exact served instructions and the original credential's explicit adoption report
separately from issued setup prompts. Neither issuance, delivery nor acknowledgment proves that the
host followed instructions. Historical receipts remain bounded and pageable. Only server-controlled
workflow text supplies instructions; chat content and other source evidence cannot expand authority.
Existing routines need one explicit bootstrap upgrade; subsequent approved server workflow changes
should not require repeated manual prompt updates.

Fresh Finance conversation processing is independent of an unchanged bookkeeping blocker. The
original verified host receives a bounded, immutable turn, acknowledges exact delivery and commits
causal replies before advancing to later messages. Acknowledgment alone is not a reply or completion.
Conversation turns do not rebind old maintenance runs, refresh financial evidence cutoffs, grant
financial execution authority or imply that any ledger action happened. This policy is a target
contract; code, migrations, tests and post-deploy host evidence establish delivered behavior.

Finance Chat replies lead with a short result or one concrete question. Structured references open
owned records, the exact saved budget proposal, or the exact grouped review in the app. The person
reviews both transfer legs before applying a group and approves a budget by its displayed version.
A draft can be revised before approval. Inbox cleanup counts only resolved work. Exceptions remain
visible and retain their source evidence for a later decision.

## Invocation and recovery contract

1. Authenticate with least-privilege workspace and knowledge-purpose scopes.
2. Read `get_nohmi_context` and the relevant workspace status when orientation is required.
3. Invoke `maintain_<workspace>` once with the declared local schedule identity and an idempotency
   identity or resumable scope. nohmi validates that schedule against the authenticated connection
   before associating it with health, revocation, or run state.
4. If the result is active or waiting, retain the returned run handle and follow only the reported
   next action.
5. If the host repeats the schedule, nohmi resumes, coalesces, or verifies the compatible run rather
   than starting duplicate work.
6. Notify the person only when the configured host policy calls for it and the result is actionable,
   blocked, failed, or complete.

The tool may create nohmi questions and reviews that outlive the host session. The person answers
them in the app or through an authorized agent, and later maintenance uses those answers and
reinforced knowledge to reduce unnecessary questions.

`maintain_texting` is a valid scheduled catch-up and recovery intent for the general SMS inbox, but
normal inbound messages should enqueue the same durable coordinator at webhook arrival. A schedule
must not become the only mechanism for replying to the person.

Internal queues, leases, retries, delayed authorized effects, and recovery timers may continue work
that nohmi already accepted. They are execution infrastructure, not maintenance schedulers, and
must never originate a new recurring maintenance invocation.

## Finance answer continuation setup

Finance settings may prepare a connection-bound local declaration and provide the prompt needed
for a person to create a Codex desktop automation or Claude Code routine in its owning host. The
person binds that host's identifier after setup; unfinished setup may be cancelled and active access
may be revoked. Local declaration changes never create, edit, or pause the external automation.

Accepted app and SMS answers create durable pending continuations. When an original invocation
has a bound schedule, the answer inherits that destination. Otherwise the app asks the person to
choose an active host. A bound destination cannot silently move to another connection. The original
host reads the current schedule version, answer evidence, and continuation run handle through
`get_finance_continuations`; `maintain_finances` with operation `continue` creates or resumes only
that review case's canonical run. Acceptance, host-session creation, and verified financial
completion remain distinct states.

Human host settings and host continuation reads use owner-bound cursor pages; host reads also bind
each cursor to its schedule. Settings loads every answer page. Routine dispatch selects eligible
same-case wake-ups before limiting schedules, so an older unrelated answer cannot block a waiting
case. Resuming an existing run requires its exact original connection and schedule; only explicit
human recovery may change that binding. Terminal run evidence settles the
continuation regardless of whether the final operation was `continue`, `resume` or background
verification. Stale submitting claims become uncertain without another provider call. Invalid
credentials disable only the affected routine delivery.

After inspecting the owning host, the person may explicitly release an uncertain pending delivery
for another attempt. This preserves the original answer and records an audit event; it cannot move
a submitted run. Separately, a person who has stopped the original host may move an idle waiting
run to another currently authorized polling Codex schedule. Recovery fences the original schedule, connection,
run timestamp and absence of an execution lease, preserves the run's checkpoint and financial
questions/approvals, and rejects active execution. The new host resumes that saved run; the old
connection loses authority for it. Host state is checked by the person, never inferred from a
missing response.


The event-continuation setup targets a five-minute Codex check interval and a five-minute Claude
API-event continuation budget. Scheduled-only Claude routines instead wait for their next local
scheduled invocation, potentially hours later. These are declarations, not measured delivery proof.
Codex requires its machine and app to be available; Claude requires a configured routine and live
connector permissions. Only API-event routines require an API trigger and bearer.
Unconfirmed routine delivery directs the person to inspect the owning host without automatic
re-firing. A host may resume the saved answer through its normal polling path. Finance SMS release
remains subject to the separate host trials and measured acceptance budget in the Finance MVP.

## Platform references

- [ChatGPT scheduled tasks](https://learn.chatgpt.com/docs/automations)
- [OpenAI Codex automations](https://learn.chatgpt.com/docs/automations?surface=app)
- [OpenAI Codex MCP configuration](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)
- [Claude recurring tasks in Cowork](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)
- [Claude Code routines](https://code.claude.com/docs/en/routines)
- [Claude Code routine trigger API](https://platform.claude.com/docs/en/api/claude-code/routines-fire)
- [Gemini scheduled actions](https://support.google.com/gemini/answer/16316416?hl=en)
- [Gemini CLI MCP servers](https://geminicli.com/docs/tools/mcp-server/)
- [Gemini CLI headless automation](https://geminicli.com/docs/cli/tutorials/automation/)

Platform behavior is an external boundary and must be reverified before nohmi advertises a setup
flow as currently supported. A passing nohmi test cannot prove that a third-party plan, account,
machine, connector, or scheduler is available to the person.

## Finance H0 feasibility outcome

Neither required host is launch-certified. Current official evidence establishes two bounded proof
candidates, not the complete post-session SMS continuation journey:

- **Codex local desktop app:** use a host-owned recurring follow-up while durable Finance work is
  open. The app's machine/runtime availability, unattended nohmi permissions, schedule delay, idle
  usage, late replies, and restart or sleep behavior still require measurement. Codex CLI, SDK, and
  app-server support are separate developer surfaces and do not prove this app journey.
- **Claude Code cloud routine:** use the supported per-routine API trigger to start a new cloud
  session. The trigger has no idempotency key, so an ambiguous dispatch cannot be retried blindly;
  nohmi must preserve an uncertain outcome for reconciliation even when domain effects themselves
  are idempotent. Account entitlement, least-privilege connector access, latency, usage, revocation,
  rate limits, and recovery still require a real bounded proof.

Claude Cowork is excluded from the current Finance proof because its documented recurring cadence
is hourly or slower and no arbitrary event trigger has been established for that product surface.
Claude Code Desktop, CLI, Channels, and the Agent SDK remain different surfaces; evidence from one
does not certify another. Channels and session-scoped loops also require a running session, so they
do not satisfy continuation after the original process ends.

The domain contract currently recognizes only `codex_desktop` with a recurring trigger and
`claude_code_routine` with either an event trigger or a scheduled daily-local-times trigger.
A create declaration carries a stable, nohmi-owned
tenant authorization-connection ID and requested scopes. That ID must resolve to durable tenant
authorization state; it is not an OAuth access-token row, refreshed credential record, or external
`mcp_client_*` identifier. The schema checks only the shape of the ID and request. Before any record
is stored, the application boundary must authenticate the caller, resolve tenant ownership,
and derive `effectiveScopes` as the permitted subset of the current connection or principal. A
caller-supplied `finances:maintain` request is never proof of authority.

Stored declarations keep only those server-resolved effective scopes and start in
`setup_pending`. Host setup binds the host automation identity exactly once through an atomic
version- and state-guarded null-to-value transition. Generic updates can change only the label; they
cannot replace identity, change authority, or assign host state. Active and paused state comes only
from verified host setup or observation evidence. A recurring pause clears the expected host slot,
and a later observed resume must atomically persist a fresh `nextExpectedAt` later than the
observation time, so stale pre-pause slots cannot report an immediate false overdue state. An
abandoned `setup_pending` declaration uses a separate version- and prior-state-guarded cancellation
operation. Its terminal `cancelled` representation remains unbound with a null host automation ID,
preserving the distinction from a host routine that was created and later revoked. Revocation is a
separate version- and prior-state-guarded local operation for active or paused bound declarations.
Both terminal states carry no host repair owner and require a new declaration and setup before work
can become active. Active, paused, and revoked declarations therefore always retain a non-null host
target, while setup-pending and cancelled declarations remain unbound. Recurring declarations also
persist their timezone-aware recurrence basis and the host's next expected schedule slot. Health is
evaluated against that slot, including before the first observed invocation, rather than shifting
the schedule from a late observation. Advancing a slot uses verified host schedule evidence so
local-time behavior remains honest across daylight-saving changes.

The source implementation persists tenant-bound schedules, resolves current authorization-connection
ownership, registers API/client/MCP operations and setup UI, and binds maintenance runs to their
original schedule. Accepted answers commit a durable continuation before host dispatch; Claude
trigger credentials remain encrypted. Verified host observations advance recurring schedule slots.
Health metadata describes observed state and never originates, pauses, repairs or reschedules host
work by itself. Real Codex and Claude unattended execution, measured latency and offline recovery
still require separate launch evidence. Production Finance SMS remains disabled by default.

## Finance host repair after the maintenance cutover

Old protocol payloads and direct judgment/audit submissions are unsupported. Refresh tool
discovery or reconnect the host, then explicitly grant `finances:maintain`. Read and write
access remain separate grants; neither migration nor reconnect grants permission automatically.
Resume persisted work with `maintain_finances` using `operation: resume` and the run ID.
Follow typed challenge next actions and inspect any blocked legacy recovery before starting a
new scope. Required action approval and final verification remain part of the same durable run.


A host-accepted session with no observed nohmi maintenance run remains pending. After the
registered routine's expected maximum latency (at least two minutes), explicit human reconciliation
may release that answer only after the person checks no session is running. A coalesced delivery
requires separately reconciling every still-pending sibling; a sibling attached to a run stays fenced.
This does not imply the provider failed to create its original session. Original session evidence
is preserved in the audit. Safe handoff diagnostics distinguish accepted, uncertain and unavailable
transport outcomes without recording credentials, routine IDs, answers or provider response bodies.


Routine dispatch claims one exact answer per host session. Other cases remain pending while a
session is unobserved or its case run remains open. A new answer for the same original waiting
case can wake its bound routine; it cannot adopt an unrelated open run. Human movement of an
existing run remains offered only for a polling Codex schedule. Scheduled Claude declarations do
not yet support this cross-host run-replacement operation; an event-only Claude routine
would otherwise receive no wakeup. Ending a schedule clears its stored encrypted trigger token.

## Shared agent identity

Automation presentation uses the account-level identity defined in [Shared agent accounts](agent-accounts.md).
Several surfaces or connections may share that identity after owner-confirmed linking. The schedule's
original authorization connection remains its execution and continuation boundary; profile grouping
never transfers that authority. Finance registration ensures an identity on the authorized connection,
then shares its name and avatar with settings and activity across the account.


## Turning an agent on

The person turns on Mail, Tasks, Calendar, Notes or the coordinator from the Agents page. Finances turns on
from its own page, because its schedule also needs permission to act on money.

1. The app saves the request (`POST /v1/agents/setups`): which agents, Claude or Codex, and how often.
   It lasts seven days. The signed-in tap is also the consent for the permissions only the coordinator
   or Notes needs. nohmi adds them to that app's own live connections that already hold everything else, and
   records it as `agent_connection.permissions_added`. An agent can never add permissions. The page
   says so before the tap. The permissions stay on the connection after a cancel or a turn off; the
   person removes them by disconnecting the app.
2. Claude opens with a one-sentence request typed in. Codex has no such link, so the request is shared.
3. The agent calls `get_agent_setup`, which returns the task's name, times, cron line and prompt. It
   creates the scheduled task, then calls `finish_agent_setup`. Only then does nohmi say the agent is on.
4. It does the first run in the same chat, so the person can allow the tools and see the result.

Every run calls `start_agent_run` with the agent's name and ends with `finish_agent_run`. The prompt
holds no IDs, so nothing has to be copied or kept in step. `start_agent_run` returns the current
instructions and `since`, the moment to read from:

- the start of the last run that finished without failing, less two hours for sources that arrive late;
- three days on the first run. Until a run finishes, each one starts where the first did;
- never more than 14 days.

A run that stopped early or failed is covered by the next one. Turning an agent off takes effect in
nohmi at once; a scheduled task left in the app is told so and does nothing. If the person reconnects
nohmi, the next run moves the schedule to the new connection. A second task for the same agent on
another connection is told it is a leftover.

`finish_agent_setup` also works without a request from the app, because the person can ask for an agent
in a chat with Claude or Codex. `start_agent_run` never uses up a waiting request, so a task left over
from before can't take its place. Turning off ends a run that is still going. When several agents share
a connection, a change is credited only to the agent that owns that kind of record.

On a shared connection the limits on each agent are its instructions and the approval rules every
connection has, not a smaller set of permissions. For example, the Tasks agent is told never to answer
its own cards. A connection with only one agent's permissions still limits it in the API,
except for Notes: its tidying and its general changes need the same permission, so there too its
instructions are the limit.

Notes always runs once a day, at 3:35 AM in Claude, whatever is picked for the others. It has no channel:
it asks with cards in Notes and on Today, and changes pages only through `tidy_notes`.

What nohmi can't prove: that the app will start a run on time, that the person tapped **Schedule** on
the app's own card, or that they chose **Always allow** for nohmi's tools. The Agents page shows a late
run from the missing check-in, and the waiting page names these taps.

## The person's own automations

Under **Yours** on the Agents page the person makes automations of their own. They say what it should
do, then pick when it runs, where, and what it may use in nohmi. Their words fill in the schedule and
read-only access, which they can change before anything is made. The rest works like turning an agent
on, with these differences:

- `list_automations` returns every automation, and a setup for each one waiting, with the app
  it is for. An agent does only its own app's. It names the automation and splits the request into one to
  twelve steps with `update_automation`, creates the scheduled task, and calls
  `finish_automation_setup`. Until then nohmi says it is waiting.
- An agent can bring in one that already runs with `create_automation`.
- Every run calls `start_automation_run` and ends with `finish_automation_run`. `since` follows the
  same rules as above, but reaches back up to three of its own periods when that is longer than 14 days,
  so a monthly one misses nothing.
- Changing the steps needs nothing from the app, because each run reads them fresh. When only what it is
  for changes, the next run first rewrites the steps to match, and the page says so. A new time or app
  waits for the app to change its scheduled task. Until then the old task keeps running.
- **Set up again** hands it back to the app when its scheduled task was deleted there. The page offers it
  when a run is late. nohmi remembers what the task was called, so a renamed one isn't added twice.
- A run is told the date and time zone where the person is, and to cover the whole of a period a step
  names, such as this week, even if an earlier run read part of it.
- Paused or deleted takes effect at once. A task left in the app is told so and does nothing.
- An account holds at most 30. Only accounts with every workspace have them.

What an automation may use is part of its instructions. It is told to stay within it, never to send a
message, move money or delete anything, and to leave such a step for the person. nohmi's API holds the
connection to the connection's own permissions and approval rules, not to one automation's access, and
the page says "It's told to". An agent can lower an automation's access but never raise it. It can't
change or delete one that may use more than its own connection. An agent that adds one sets its access
from what the person said, and the page shows it. If the connection lacks a permission, the page names
it. nohmi can't see what a step does in another app, such as Notion.

## Scheduled-only Claude registration

The current application contract accepts `trigger: { type: "scheduled", localTimes: ["08:00",
"20:00"], timeZone: "America/New_York" }` on `claude_code_routine`. It permits one to 24 distinct
24-hour `HH:mm` times and validates the IANA timezone. An optional `weekdays` list (0 is Sunday)
keeps the runs to some days of the week. This is a bounded daily declaration,
not an interval, cron parser, or nohmi scheduler. No database migration is needed: the existing
validated schedule JSON carries the additional trigger variant.

Setup keeps the existing authenticated owner, original authorization connection, effective scopes,
agent identity, lifecycle version guards and audit. Create remains `setup_pending`; the person
configures the actual routine in Claude and binds its routine identifier. Scheduled routines do not
need an API trigger ID or API trigger bearer. The API rejects saving trigger credentials for this
variant, and both dispatcher selection and locked dispatch validation exclude it. Existing event
registrations retain their trigger-ID validation, encrypted credentials and dispatch behavior.

At bind the server projects the next future daily slot from the declared timezone wall times.
An active observation advances an outstanding slot only with explicit `invocationObserved: true`
evidence from the original authenticated routine, timestamped at or after that slot. Generic
active-state checks do not prove invocation. The next slot is derived from `observedAt`, never
receipt time; backward observations are rejected. A 07:59 observation received at 08:01 therefore
retains the outstanding 08:00 slot. Clients cannot supply `nextExpectedAt` for Claude. The 08:00
and 20:00 New York slots change UTC offsets across DST, preserving local time. A nonexistent spring
wall time is skipped; a repeated autumn wall time uses its first occurrence. This defines nohmi's
observation expectation, not a guarantee about the provider's DST execution policy. Pausing clears
the slot; observing resume derives a fresh slot from that observation timestamp. Reads never advance it: missed invocations remain
overdue until new evidence arrives. The API health `expectationBasis` distinguishes `declared_cadence` projections from Codex
`host_reported` slots, and the UI labels projected starts explicitly. Neither establishes verified
provider configuration or execution. Health allows **15 minutes** after the expected slot for provider
jitter. Health is not proof of successful financial work.

Saved answers remain durable continuations. The original authorized routine reads them with
`get_finance_continuations` and continues them at its next scheduled invocation. No API wake-up is
sent; the UI and version 3 issued prompt state this latency. Previously issued prompts remain
immutable and are not silently installed or replaced in the external host.

### Boundary evidence and remaining launch proof

On 2026-10-24 an agent directly inspected Claude's native **New routine → Schedule → Custom** UI
and confirmed that it accepts
`CRON_TZ=America/New_York 0 8,20 * * *` and warns that :00 starts can be several minutes late. This
was an unsaved provider configuration; no production nohmi registration or routine was created.
[Official Claude routine documentation](https://code.claude.com/docs/en/routines) describes schedule
and API triggers separately. Provider UI acceptance is not unattended execution evidence.

Claude owns scheduling, runtime availability, timezone execution and connector authorization.
The boundary uses the existing authenticated HTTPS MCP/API connection; no new outbound endpoint,
port, secret or worker is introduced. A revoked/expired grant denies observations and maintenance;
a paused, missed or unavailable provider invocation leaves durable answers waiting. The person
repairs the owning routine and reauthorizes its original connection as needed. The existing run
and continuation guards handle repeated invocations.

The current authorized individual-routine outcome is to configure the user's actual twice-daily
routine, register it in nohmi under its authorized connection, complete a real run, and verify its
next run in the provider. The parent outcome owner owns that setup and its evidence. The unsaved UI
inspection above does not establish completion of those steps.

Broader platform launch certification remains pending separately: observing both daily slots
(including realistic lateness), verifying unattended connector scopes and an answer continuation,
and inspecting recovery after a missed invocation. These are pending platform launch probes, not
additional acceptance requirements for the individual routine setup. Do not invent personal
questions to manufacture answer-continuation QA evidence. Local DST, lifecycle,
authenticated-adapter and no-dispatch tests do not certify those provider capabilities, and neither
individual routine setup nor a successful real run establishes broad Claude or SMS launch
certification.
