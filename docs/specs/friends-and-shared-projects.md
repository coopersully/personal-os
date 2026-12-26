# Friends and shared projects

- **Status:** Approved, December 10, 2026, and built the same day: Cooper asked to build it and
  merge it rather than wait for the Tasks drafts (question 10). Issues #537 to #541 are built;
  #542 (push notifications) is not, see [What shipped](#what-shipped-december-10-2026).
- **Owner:** Cooper
- **Touches:** Tasks workspace, accounts, notifications, MCP
- **Mockups:** [iPhone and Mac canvas](https://claude.ai/artifact/WaLmoTwgQXKD8SG6s1QL8e)
- **Design rules:** [shared redesign rules](../design/redesigns/shared.md) win over anything here.
- **Tracking:** GitHub Issues #537 to #542, listed under [Build order](#build-order).

## The problem

Today every nohmi account is an island. If Cooper and Grant are planning a trip, moving
apartments or running a launch, the tasks live in one person's nohmi and get copied into a group
chat by hand. The other person can't check things off, can't see what's left, and their agent
can't help.

nohmi should let you invite a friend into one project, see the same tasks, and split the work,
without opening up anything else in your account.

## What a person can do in the first version

1. **Invite someone to a project.** Open a project in Tasks, tap **Share**, and get a link. Send it
   however you like (text, Discord). The link works for 7 days.
2. **Join a project.** Your friend opens the link while signed in to nohmi and sees one card: the
   project name, who invited them, and **Join** or **Not now**. Joining adds the project to a
   **Shared** section in their Tasks sidebar.
3. **Work on it together.** Both people can add, edit, complete and reopen tasks in the project.
   Each task shows who added it and who completed it.
4. **Hand a task to someone.** Any member can assign a task to one member. Tasks assigned to you
   show up in your Today list and your Sunday plan like your own tasks. Unassigned shared tasks
   stay in the project and don't crowd your day.
5. **See your friends.** Joining a project makes you and the inviter friends. **Settings › Friends**
   lists them, so the next invite is a tap on a name instead of a link. You can remove or block a
   friend from there.
6. **Leave or remove.** A member can leave a project. The owner can remove a member, rename the
   project, invite more people, or delete it.

### User stories

- As Cooper, I share "Move to the new apartment" with my roommate so we both see what's left and
  can check things off from our phones.
- As Grant, a task Cooper assigns me ("book the movers by Friday") shows up in my Today list
  without me opening the shared project.
- As Cooper, my Claude can add tasks to the shared trip project and assign them, but it can't
  invite anyone or see the rest of Grant's nohmi.
- As Jacob, I can leave a project I no longer care about, and nothing in my own lists changes.
- As anyone, I can tell from the invite card exactly what I'm joining and who will see what.

## What waits for later

Not in the first version, in rough order of how likely they are to come next:

- Sharing a whole **List** (the long-lived container above projects), like Apple Reminders'
  shared lists.
- Comments on a task.
- Shared money: splitting a bill, a shared household budget in Finances.
- Seeing when friends are free in Calendar, without seeing their events.
- Agents talking to each other on behalf of two friends ("find a time that works for both of us").
- Roles beyond owner and member (read-only viewers, co-owners).
- Inviting someone who doesn't have a nohmi account yet. See question 4.

Never planned: a public profile, searching for people by name or email, or follower counts.

## How the best apps do it

| App | What's shared | How you join | Who can do what |
| --- | --- | --- | --- |
| Apple Reminders | A list | iCloud invite by contact | Everyone edits; owner manages people; assign to a member |
| Todoist | A project | Email invite | Everyone edits; owner/admin manage people; assign to a member; comments |
| Things 3 | Nothing | n/a | Single person only |
| TickTick | A list | Link or email | Owner picks edit or view-only per person |

What they agree on, and nohmi should keep: share one container rather than single tasks, everyone
in it can edit, one assignee per task, and only the owner manages people. What nohmi adds: assigned
tasks flow into Today and the Sunday plan automatically, and each person's agent can help inside
the project without seeing anything outside it.

(The table is from memory of these apps as of 2026; worth a quick check before building.)

## Privacy: what a friend can and can't see

nohmi's promise is "your private data, yours." Sharing must be an explicit, narrow exception to
that, never a side effect.

A friend **can** see:

- your display name and avatar;
- every task in a project you both belong to, including its notes, due date, assignee and who
  completed it;
- the project's name, notes and "why".

A friend **can't** see:

- any of your other lists, projects or tasks, or how many you have;
- your Mail, Calendar, Finances, Today, rituals, memory or agent chats;
- your email address (unless you already gave it to them);
- when you scheduled a shared task into your own day (that's your plan, not the project's).

Other rules:

- **No discovery.** There is no way to find someone on nohmi by name or email. You only connect
  through a link someone chose to send you.
- **Agents see what you see.** When you join a project, your agents can read it. The invite card
  says so in one line: "People in this project and their agents can see these tasks."
- **Memory stays separate.** Nothing a friend writes in a shared project is saved into your memory
  (User Knowledge) unless you, or your agent with your permission, save it on purpose.
- **Leaving is clean.** When you leave, the project disappears from your nohmi and your assignments
  in it are cleared. Tasks you added stay in the project, because they belong to the shared work.
- **Blocking is final until undone.** A blocked person can't send you invites, and you're removed
  from any project you share with them that they own.

## Data model sketch

### What the code does today

Every Tasks table (`task_lists`, `task_projects`, and the `reminders` table that also stores tasks)
has a `user_id`, and composite foreign keys force a task, its project and its list to share the
same `user_id`. That is the tenant wall that keeps accounts apart, and the design below keeps it.

### The approach: the project stays in the owner's account

A shared project, and every task in it, keeps the owner's `user_id`. Members get access through a
membership row, not by copying data. A task a member adds is stored under the owner's `user_id`
with the member recorded as its author. This keeps every existing foreign key and index valid and
means one copy of each task.

The cost: every Tasks query that today says "rows where `user_id` = me" must become "rows where
`user_id` = me, **or** the task's project is one I'm an active member of." That access check has
to live in one place in the Tasks domain service, never in each route or tool.

### New tables

**`friendships`**: one row per pair of people.

| Column | Notes |
| --- | --- |
| `user_low_id`, `user_high_id` | The two users, smaller UUID first, so a pair has exactly one row |
| `state` | `active` or `blocked` |
| `blocked_by_user_id` | Set when `state` is `blocked` |
| `blocked_by_both` | The other person blocked too; each lifts only their own |
| `created_at`, `updated_at` | |

**`project_invites`**: one row per invite link.

| Column | Notes |
| --- | --- |
| `id` | |
| `project_id`, `owner_user_id` | The project being shared |
| `invited_by_user_id` | Owner in v1 |
| `token_hash` | Only the hash is stored; the link carries the token |
| `expires_at` | 7 days after creation |
| `max_uses` | Default 1 |
| `used_count`, `revoked_at` | |

**`project_members`**: who belongs to a shared project.

| Column | Notes |
| --- | --- |
| `project_id`, `owner_user_id` | Composite foreign key to `task_projects (id, user_id)` |
| `member_user_id` | The friend |
| `role` | `owner` or `member` |
| `state` | `active`, `left` or `removed` |
| `joined_at`, `left_at` | |
| `sidebar_position` | Where it sits in the member's Shared section |

### Changes to existing tables

- **Tasks (`reminders` rows with `kind = 'task'`)**: add `created_by_user_id`,
  `completed_by_user_id` and `assignee_user_id`. All are null for personal tasks.
- **Reserved time** belongs to the assignee, or to the owner while a task is unassigned.
  Only that person can read or set `scheduled_at`. Other members see the shared deadline
  (`due_at`). Their task details, filtered results, counts, sorting, cursors, MCP responses and
  new activity entries treat the private time as absent. The task’s time zone belongs to the
  deadline when one exists. Otherwise only the planner can see it, and it clears with their
  reservation. A timestamp alone does not confirm a Calendar hold.
- **Rescheduling** through a Tasks agent card preserves an existing deadline’s time zone.
  Set a Project task’s first deadline directly in Tasks if someone else plans it or the
  planner already has a private time zone. Older pending cards for those cases appear
  expired. Undo restores the previous time zone when the answer recorded it.
- **Clearing a deadline** never lets another person set the planner’s private time zone.
  If the reservation remains, its existing zone stays with it. Clearing both dates clears
  the time zone.
- **Changing Projects** clears the assignment and any other member’s reserved time. The owner’s
  own time follows the task. This also applies when completing a Project moves open tasks out
  or restoring from Trash detaches a task. Moving the whole Project to another List preserves
  assignments and reserved times.
- **Due alerts and notifications** today go to the row's `user_id`. For shared tasks they must go to
  the assignee, or to nobody if unassigned. Without this fix the owner gets alerts for tasks a
  friend owns.
- **Activity and audit** already record an actor. Shared-project activity must be visible to every
  member, while each person's other activity stays private.

### Permissions

| Action | Owner | Member | Agent acting for a member |
| --- | --- | --- | --- |
| See tasks in the project | yes | yes | yes |
| Add, edit, complete, reopen a task | yes | yes | yes |
| Assign a task to a member | yes | yes | yes |
| Trash a task | yes | yes | yes, with undo |
| Rename the project or change its notes | yes | no | no |
| Create an invite link | yes | no | no |
| Remove a member | yes | no | no |
| Leave the project | n/a | yes | no |
| Delete the project | yes | no | no |
| Accept an invite, add or block a friend | yes (as a person) | yes (as a person) | no |

## Tasks workspace

- The sidebar gets a **Shared** section below your lists. Shared projects you own appear in their
  usual list with a small people mark, so owning one doesn't move it.
- A shared task row shows the assignee's avatar when it has one. Nothing else changes about the row.
- **Today** shows shared tasks assigned to you, with the project name as the secondary line.
- **Sunday plan** can propose shared tasks assigned to you. It never proposes unassigned ones.
- **Quiet rollover** still applies. A friend's overdue task never shows on your screen as yours.
- **Notifications** use the same single "how often may nohmi interrupt" setting as Mail. The only
  new events worth a notification: someone assigned you a task, and someone joined your project.
  Completions and edits are not worth interrupting anyone.
- **Goals and routines** (folding into Tasks) stay personal in v1.

## MCP and agents

Every action a person takes in a shared project, an authorized agent can take through MCP, with the
same checks. Social actions (inviting, joining, friending, blocking, removing) stay human-only in
v1, because they change who can see your data.

- `list_task_projects` and `list_task_workspace` include shared projects, each marked
  `access: "owner" | "member"` with its members' display names.
- `list_tasks`, `get_task`, `create_task`, `update_task`, `complete_task` and `move_task` work on
  shared projects with the existing `tasks:read` and `tasks:write` scopes. Moving a task out of a
  shared project into a personal list is allowed only for the task's author, with a preview.
- New: `assign_task` (`tasks:write`), taking a member's id from the project's member list.
- Results for shared tasks include `created_by`, `completed_by` and `assignee` as display names,
  so an agent can say "Grant finished that yesterday."
- `get_daily_brief` and `get_context_for_intent` include shared tasks assigned to the person, and
  leave out the rest.
- An agent never gets another member's identity, account or memory through a shared project.

## Decisions

Cooper answered on December 10, 2026: every question as recommended. The answers below are now
the plan.

1. **Share at the project level, not the list level, in v1?** **Yes.** You said "invite
   people to projects," and a project (a trip, a move) is the natural unit of shared work. Whole
   lists can come next.
2. **Make friends automatically when someone joins your project, instead of a separate friend
   request?** **Yes.** It's one step instead of two, and the friends list then exists to
   make the next invite faster.
3. **Only two roles, owner and member, where members can edit everything except people and the
   project itself?** **Yes.** It matches Apple Reminders and Todoist and keeps the invite
   card to one sentence.
4. **Require the friend to already have a nohmi account?** **Yes**, for now. Accounts are
   still invite-code only for testers, and a share link shouldn't become a way around that. A link
   opened without an account shows "ask Cooper for a nohmi invite."
5. **Keep inviting, joining and blocking human-only, so agents can't do them?** **Yes.**
   They change who can see your data, which is the one thing an agent shouldn't decide.
6. **Show shared tasks assigned to you in Today and the Sunday plan, and hide unassigned ones?**
   **Yes.** Your day only fills with what's yours.
7. **When the owner deletes their nohmi account, delete the shared project for everyone?**
   **No.** The departing owner names an eligible successor or explicitly archives each
   Project. Block deletion until every choice commits. Preserve shared history and keep
   private work with its original owner. See [C6](../issues/master-plan/01-commitments.md#c6--evidence-and-collaboration).
8. **Cap a shared project at 8 people in v1?** **Yes.** nohmi is for friends and
   households, not teams, and a cap keeps notifications and the member list small.
9. **Ship comments in v1?** **No.** Notes on the task plus your existing group chat cover
   it; comments are the next thing to add if people ask.
10. **Wait for Grant's Tasks work to land before building this?** **Yes.** This touches
    the same tables and screens as the open Tasks drafts, so building in parallel means painful
    merges.

## Design

How it looks follows the [shared redesign rules](../design/redesigns/shared.md). The mockups
show every screen below on the iPhone and the Mac.

- **An invite is a decision.** Opening a share link puts one decision card in front of you:
  "Join **Move to the new apartment**?" with the project, who invited you, how many tasks and
  members it has, and the one privacy line. No and Yes, Yes in Tasks purple, with the glint
  border. Until you answer, it waits as the decision preview on Today and in Tasks' Needs you,
  stacked with any other decisions, never listed.
- **Sharing is one sheet.** **Share** on a project opens a sheet with the people already in it,
  your friends as one-tap rows (a tap sends them the invite as a decision in their nohmi), and
  **Copy invite link** for anyone else. The sheet says who can see what in one line.
- **A shared project is a normal project.** Same rows, same add button. The header adds the
  members' avatars. A task row adds the assignee's avatar on the right, and nothing else.
- **Assigning is the one edit control.** On a task, "Assign" is a bordered pill that opens the
  shared select list of members, with search focused.
- **Today stays yours.** A task assigned to you shows in Today with the project as its second
  line.
- **Friends live in Settings.** Settings › Friends is a plain list: avatar, name, the projects
  you share. Swipe or right-click for Remove and Block.
- **Every answer is a toast.** Joining, leaving, removing and assigning each end in one
  one-line toast with Undo where the change has an inverse.
- No colored left edges on shared rows or cards. A shared project is marked by its avatars, not
  a stripe.

## Build order

This waits for the open Tasks drafts (PRs 466, 470, 473, 499, 501 and 508) to land. Each step is
one GitHub Issue and one pull request:

1. [#537](https://github.com/coopersully/personal-os/issues/537) Data: `friendships`,
   `project_invites`, `project_members`, and the three new task columns, with the shared-access
   check in the Tasks service and tests proving a non-member sees nothing.
2. [#538](https://github.com/coopersully/personal-os/issues/538) Invite and join: create link,
   invite decision card, join, leave, remove, and the Shared sidebar section.
3. [#539](https://github.com/coopersully/personal-os/issues/539) Assignment: assign a task,
   assignee avatar, assigned tasks in Today and the Sunday plan, alerts routed to the assignee.
4. [#540](https://github.com/coopersully/personal-os/issues/540) Friends: Settings › Friends with
   remove and block.
5. [#541](https://github.com/coopersully/personal-os/issues/541) MCP: shared projects in the list
   tools, `assign_task`, and the author/assignee fields.
6. [#542](https://github.com/coopersully/personal-os/issues/542) Notifications for "assigned to
   you" and "joined your project."

## What shipped (December 10, 2026)

- **Data and access (#537):** migration `0185_shared_projects` adds `friendships`,
  `project_invites`, `project_members` and the `created_by_user_id`, `completed_by_user_id` and
  `assignee_user_id` task columns. The `role` column was left out: the owner is
  `task_projects.user_id`, so a member row is always a member. The `sidebar_position` column was
  left out too; the Shared section sorts by name. A shared project's tasks stay in the owner's
  tenant; a member reaches them only through an active `project_members` row.
- **Invite, join, leave (#538):** `/v1/shared-projects`, `/v1/project-invites` and
  `/v1/friends` routes. Links are `https://app.nohmi.xyz/join?invite=…`, stored only as a
  SHA-256 hash, and claimed by the iPhone app as a Universal Link. Direct invites to friends wait as
  a decision card at the top of Tasks › Browse. Shared projects show in a Shared section on Browse
  and Projects. The Share pill on a project opens one sheet: people, friends to invite, and the
  link.
- **Assignment (#539):** `POST /v1/shared-tasks/:id/assign` (humans and agents). Today, Upcoming
  and Scheduled show only your own tasks plus shared tasks assigned to you, so due alerts, which the
  app schedules from those lists, reach only the assignee. Only the assignee (or the owner, for an
  unassigned task) can set its reserved time. Assigning clears the old assignee's reserved time.
- **Friends (#540):** Settings › Friends lists friends and the projects you share, with Remove
  friend and Block, and a Blocked section with Unblock.
- **MCP (#541):** `list_shared_projects` (read) and `assign_task` (write). Tasks carry
  `createdByUserId`, `completedByUserId` and `assigneeUserId`. Inviting, joining, leaving and
  blocking are refused for agents.
- **Not built:**
  - #542 push notifications for "assigned to you" and "joined your project". nohmi's native push
    pipeline only carries Finances and Mail today, so this needs its own Tasks pipeline and a
    device test. Until then, invites show as decisions in Tasks and assigned tasks appear in Today.
  - Invites don't appear in Today's decision preview yet, only at the top of Tasks.
  - The deletion hook for decision 7 remains open. Test transfer and archive against actual
    account deletion, including successor departure and cancellation.
  - Shared-project activity is written to the actor's own activity log, not to every member's.
