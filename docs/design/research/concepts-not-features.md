# Make the circle bigger: concepts, not features

- Status: Research essay, December 10, 2026. Proposes rules; adopting them into
  [principles](../principles.md) is Cooper's call.
- Series: nohmi design research, essay 2 of 9
- Read with: [design principles](../principles.md), rule 4 "Stay close to the material"
- Thesis: **nohmi should be four concepts deep, not four workspaces wide.** A person should learn
  the ask, the commitment, the rule and the receipt once, and then already know how to use every
  workspace, every widget and every agent.

## The count

On December 10, 2026, nohmi's live MCP server had 24 tools with "review" in their name.
Twenty-one of them belong to Finances. Mail has `get_mail_review`, Calendar has
`get_calendar_review`, Tasks has none. There are five ways to create an attention item: one
general tool and one each for mail, finance, calendar and reminders. Fourteen tools have "preview"
in their name, each shaped differently.

None of these is wrong on its own. Each was built to answer a real question in one workspace. Put
together, they describe a product where an agent, and soon a person, has to learn a new verb every
time they cross a workspace line. Approving a category on a charge, keeping a newsletter rule, and
accepting a meeting move are the same act. nohmi currently treats them as three.

This essay argues that the fix is not fewer features. It is fewer, deeper concepts.

## What Ryo Lu means

Ryo Lu designed at Asana, Stripe and Notion before leading design at Cursor. His recurring line,
the title of his [Dialectic interview](https://pocketcasts.com/podcast/dialectic/3b5c31c0-8810-013d-1a06-0acc26574db2/34-ryo-lu-its-all-the-same-thing/9ebf5758-6df4-4121-bbb4-27d9eece7e95),
is "it's all the same thing." The idea underneath it has four parts.

1. **Apps are arrangements.** In a [November 2025 thread](https://threadreaderapp.com/thread/1990057444253241545.html)
   he describes landing on Notion's core primitives (blocks, databases, views, relations) and
   seeing Asana, Linear, Evernote and Airtable as fixed arrangements of the same few ideas. The
   big jumps in computing, in his telling, came from new primitives, not new apps.
2. **Simplicity comes from unifying, not deleting.** "You don't have to get rid of things to make
   something simple, you just have to unify them." Instead of five discrete little things, "you
   just make the circle bigger"
   ([Dive Club](https://dive-club.beehiiv.com/p/new-post-e3a65bcf546dbdba)).
3. **The designer works one level up.** "You are actually designing a container and the patterns
   that make up a whole system." The job is "the low-level architecture where you know you can fit
   all these different configurations" (same source).
4. **Complexity comes first.** "Complexity has to come before simplicity because it needs to
   survive in the real world that we live in"
   ([Dialectic, via Podwise transcript](https://podwise.ai/episodes/6494535)). You find the
   concept by building the messy version, then seeing what repeats.

The a16z episode sums up Cursor's version of the bet: "one codebase can serve everyone if you
design the concepts right instead of the buttons"
([a16z](https://a16z.com/podcast/ryo-lu-cursor-ai-turns-designers-to-developers/), episode
description). The beginner who chats and the expert who edits files use the same agent, the same
diff and the same accept or reject. Cursor did not ship a beginner mode.

Point 4 matters for nohmi. Finances has 21 review tools because Finances is where we did the
messy version first. That work was not waste. It is the material the concept gets carved from.

## What a concept is

"Concept" is easy to say and hard to check, so this essay borrows a test from Daniel Jackson's
[The Essence of Software](https://press.princeton.edu/ideas/daniel-jackson-on-the-essence-of-software)
(MIT, 2021). Jackson calls a concept "a little behavioral protocol" with two parts:

- a **purpose**, the one reason it exists, and
- an **operating principle**, the short story of how it behaves ("if you delete a file, it moves
  to the trash, and you can restore it until you empty the trash").

His favorite example is the Macintosh trash. It has one purpose (undo a delete), one story, and it
was good enough that every desktop since has the same thing. Nobody relearns the trash per app.
Jackson also quotes Fred Brooks: "conceptual integrity is the key to success," and notes that
usability "rests on the idea that the user's conceptual model should match the designer's model."

That gives nohmi a test it can run on any proposed screen or tool: **name the purpose in one
sentence and tell the operating principle in one story.** If the story needs the word "Finances"
or "Mail" in it, it is a feature, not a concept.

## Notion's proof: the type changes, the thing does not

Notion's engineering blog says it plainly: "Everything you see in Notion is a block." The detail
that makes it work comes next: "Changing the type of a block doesn't change the block's
properties or content; it only changes the type attribute"
([Jake Teton-Landis, May 2021](https://www.notion.com/blog/data-model-behind-notion)).

A to-do can become a heading, a heading can become a page, and nothing is lost, because the
person never moved their words into a different system. They changed how one thing is shown.

nohmi needs the same property one level up. An email that asks "can you send the deck by
Friday?" is a commitment. So is a charge that renews on the 14th, and so is a 3 PM meeting. Today
these live in three tables with three vocabularies. The person thinks of them as one thing: stuff
I owe, by a time. When a commitment keeps its identity while it moves from Mail to Tasks to
Calendar, nohmi behaves like Notion's block. When it is copied into a new record in each place,
nohmi behaves like three apps sharing a login.

## nohmi's four concepts

Each concept below passes Jackson's test. The table under each one shows the same concept in
every workspace. The rows should read as boring, because that is the point.

### 1. The ask

- **Purpose:** get one decision from the person with the least attention spent.
- **Operating principle:** nohmi narrows the choice to a yes or no, fills in the answer it would
  defend, and puts the card on a stack. Swipe right to accept, left to skip. Every accept can be
  undone. When the stack is empty, it says so.

| Workspace | The ask |
| --- | --- |
| Finances | "Coffee Project, $6.25: Dining?" |
| Mail | "Archive 14 newsletters from Substack and keep doing it?" |
| Calendar | "Move gym to 7 AM so the 8 AM call fits?" |
| Tasks | "Push 'renew passport' to next week? It's been snoozed 3 times." |

This is the review card, the swipe stack and the "decisions are a stack" rule in one place. It
replaces 24 review tools with one shape: `list asks`, `answer ask`, `undo`. Workspaces supply the
question and the evidence. They do not get their own card, their own queue or their own verb.

### 2. The commitment

- **Purpose:** hold everything the person owes, by when, so nothing circles in their head.
- **Operating principle:** anything with an owner and a time becomes a commitment, keeps a link
  to where it came from, and appears on Today until it is done, moved or dropped.

| Source | The commitment |
| --- | --- |
| A mail thread | "Send Grant the deck, Friday" |
| A recurring charge | "Spotify renews, $11.99, Dec 14" |
| An event | "Dentist, Tuesday 3 PM" |
| A task | "Renew passport, this week" |

Today is not a fifth workspace. It is the commitment concept sorted by time. A bill and a meeting
already share a row on Today; the data model should agree with the screen.

### 3. The rule

- **Purpose:** turn an answer the person gave once into an answer they never have to give again.
- **Operating principle:** after the same ask gets the same answer, nohmi offers a rule ("always
  file Coffee Project as Dining"). The rule shows what it would have matched before it turns on,
  says each time it acts, and can be paused or deleted from the receipt where it acted.

| Workspace | The rule |
| --- | --- |
| Finances | "Coffee Project is Dining" |
| Mail | "Substack goes to Reading, skip the inbox" |
| Calendar | "Never book over the gym block" |
| Tasks | "Anything from the landlord goes to Home" |

Mail has five rule tools today and Finances has its own two. One concept with a preview, an
on/off switch and a history covers both, and gives Calendar and Tasks rules for free.

### 4. The receipt

- **Purpose:** prove what nohmi and its agents did, so the person can trust the quiet.
- **Operating principle:** every action by an agent or a rule leaves one line: what changed, who
  did it, which run, and an undo. Receipts group by run ("Finances tidied up: 12 charges, 1 rule
  used") and fold away when there is nothing to fix.

| Workspace | The receipt |
| --- | --- |
| Finances | "Filed 12 charges. 1 used the Coffee Project rule. Undo" |
| Mail | "Archived 14 newsletters. Undo" |
| Calendar | "Declined the double-booked 4 PM. Undo" |
| Tasks | "Moved 3 stale tasks to Someday. Undo" |

The receipt is Ryo's "glass, not a black box" made into a record. It is also the brand kit's
"never say all clear without proof."

### What stays per workspace

Concepts do not flatten the workspaces. Each one still needs its own familiar instrument
([principles](../principles.md), rule 1): a mail client with a one-key archive, a ledger with a
spending chart, a week grid, a task list. Those are views of the domain. The four concepts are the
relationship between the person and nohmi, and that relationship should feel the same everywhere.

A simple test for where something belongs: if it describes the world (a thread, a charge, an
event), it is the workspace's. If it describes what nohmi wants from the person or did for them,
it is one of the four concepts.

## Why this matters more for nohmi than for Notion

1. **Agents read concepts, not screens.** An agent connected over MCP learns nohmi from its tool
   list. Four concepts with the same verbs in every workspace teach an agent nohmi in one pass.
   A tool list with fourteen kinds of preview teaches it to guess. Principle 7 (people and agents
   act on the same record, with the same preview and undo) is only cheap if there is one record
   shape.
2. **Every surface gets the concept for free.** The widget, the Live Activity, the Siri shortcut,
   the Mac menu bar and the notification each need one renderer for an ask and one for a
   commitment, not one per workspace. Apple allows ten App Shortcuts per app; "answer my next
   ask" is one shortcut that works for every workspace.
3. **New workspaces start finished.** Friends, Texting or anything after them get asks, rules,
   commitments and receipts on day one. The only new work is the domain view and the questions
   the workspace knows how to ask.

## Where the bet can fail

- **Unifying too early.** Ryo's own warning is that complexity comes first. A concept merged
  before two workspaces have really needed it ends up shaped like the first one. Finances has
  earned the ask and the rule. Calendar has barely started. Merge what has repeated, and leave a
  workspace alone until it has.
- **A concept that hides the domain.** "Approve" on a $2,400 rent payment and "approve" on a
  newsletter rule are the same gesture but not the same weight. The ask carries consequence in its
  evidence (amount, account, who else sees it), not in a different card.
- **Generated chaos.** Ryo again: "arbitrarily generating UI even the creators can't predict is not
  a good thing. It just creates chaos." Concepts are what let agents add things to nohmi without
  inventing new UI. An agent can propose a new ask or a new rule; it cannot propose a new kind of
  card.

## Rules for nohmi

These are proposed additions to [principles](../principles.md) rule 4, "Design concepts, not
buttons."

1. **Four concepts.** The relationship between the person and nohmi has four concepts: the ask,
   the commitment, the rule and the receipt. A new one needs a written purpose and operating
   principle that no existing one covers, and Cooper's yes.
2. **Name the purpose, tell the story.** Every proposed screen, card or tool states which concept
   it belongs to. If its operating principle needs a workspace name to make sense, it is a domain
   view or it is a concept that has not been found yet.
3. **One shape per concept.** One ask card, one commitment row, one rule sheet, one receipt line.
   Workspaces fill in content and evidence. They never restyle, rename or fork the shape. No
   decorative left edges, no workspace-colored borders on the card; the workspace color marks
   identity only.
4. **One verb set per concept.** On MCP and in the UI: list, answer or change, undo. A
   workspace-prefixed variant (`get_mail_review`, `create_finance_attention_item`) is debt to pay
   down when that workspace is next touched, not a pattern to copy.
5. **Identity survives the move.** A commitment that starts in Mail keeps its id and its link
   back when it shows up in Tasks, Calendar or Today. Never copy it into a new record.
6. **Rules come from answers.** nohmi offers a rule only after the person has answered the same
   ask the same way, and a rule always previews its matches before it turns on.
7. **Every action leaves a receipt.** No agent or rule changes anything without one line that
   names what changed, who did it and how to undo it.
8. **Merge after repetition.** Fold a workspace's feature into a concept once a second workspace
   needs the same thing. Until then, build the messy version and write down what repeats.

## Sources

- Ryo Lu, thread on decomposition and primitives, November 16, 2025,
  [Thread Reader](https://threadreaderapp.com/thread/1990057444253241545.html) (summarized, not
  quoted).
- Ryo Lu on Dive Club, "Designing the future of Cursor,"
  [newsletter notes](https://dive-club.beehiiv.com/p/new-post-e3a65bcf546dbdba).
- Ryo Lu on Dialectic, episode 34, "It's All the Same Thing,"
  [episode page](https://pocketcasts.com/podcast/dialectic/3b5c31c0-8810-013d-1a06-0acc26574db2/34-ryo-lu-its-all-the-same-thing/9ebf5758-6df4-4121-bbb4-27d9eece7e95);
  quotes from the [Podwise transcript](https://podwise.ai/episodes/6494535), which does not label
  speakers, so treat them as close attribution.
- "Ryo Lu (Cursor): AI Turns Designers to Developers,"
  [a16z podcast](https://a16z.com/podcast/ryo-lu-cursor-ai-turns-designers-to-developers/); the
  concepts-not-buttons line is from a16z's episode description.
- Ryo Lu, "Closer to the material," Cursor Compile 26, as already cited in
  [principles](../principles.md#sources).
- Jake Teton-Landis, ["The data model behind Notion's flexibility,"](https://www.notion.com/blog/data-model-behind-notion)
  Notion, May 18, 2021.
- Daniel Jackson, *The Essence of Software: Why Concepts Matter for Great Design*, Princeton
  University Press, 2021;
  [interview with the author](https://press.princeton.edu/ideas/daniel-jackson-on-the-essence-of-software).
- nohmi's own MCP tool list, December 10, 2026, for the tool counts in "The count."
