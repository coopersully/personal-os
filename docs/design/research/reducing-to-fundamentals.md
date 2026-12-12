# Reducing to fundamentals: complexity moves, it doesn't vanish

- Status: Research essay, December 10, 2026. Part of the nohmi design research series.
- Audience: Anyone, person or agent, who decides what a nohmi workspace or feature is for
- Relationship: Extends rule 1 of the [design principles](../principles.md) ("start from the best,
  then start over") with a method. Where this essay and the principles disagree, the principles win
  and the disagreement is raised.

## The thesis

Reducing a product to its fundamentals is not subtraction. It is relocation.

Every workspace exists to help a person make one kind of progress. Everything else the workspace
touches (sorting, matching, remembering, scheduling, checking) is complexity, and complexity does
not disappear when you remove it from a screen. It moves to someone else: the engineer, the
software, an agent, or back to the person in a worse form later.

So the fundamental question is never "what can we cut?" It is two questions, in order:

1. What progress is this person trying to make, in this moment?
2. For every piece of thinking that progress requires, who carries it?

nohmi's answer to the second question is fixed: nohmi carries all of it except the person's
judgment, and what it carries stays visible. What reaches the person is the irreducible part,
shaped as a yes or a no. That is what "reduce to fundamentals" means here, and it is why a
reduced nohmi workspace should feel calm rather than empty.

## Three ideas this rests on

### 1. People hire products to make progress (jobs to be done)

Clayton Christensen's milkshake study is the standard illustration. A fast-food chain wanted to
sell more milkshakes and asked customers how to make them better. Nothing changed sales. Then a
researcher watched who bought them and when. Forty percent were bought first thing in the
morning, by commuters, to go. They "faced a long, boring commute and needed something to keep that
extra hand busy," and the milkshake was "hired in lieu of a bagel or doughnut"
([HBS Working Knowledge, 2011](https://www.library.hbs.edu/working-knowledge/clay-christensens-milkshake-marketing)).

Two things in that story matter for nohmi.

- **The job is defined by the circumstance, not the customer.** The same person buys a milkshake
  for their kid at 6 PM for a completely different reason. The Christensen Institute defines a job
  as "the progress they're trying to make" toward a goal "within particular circumstances"
  ([Christensen Institute](https://www.christenseninstitute.org/resources/theory/jobs-to-be-done/)).
  A workspace that is designed around "the user" instead of "the moment" will try to serve every
  moment and serve none of them well.
- **The competition is not the other product in the category.** The milkshake competed with
  bagels, doughnuts and boredom. nohmi Finances does not mainly compete with Monarch or Copilot. It
  competes with opening the bank app, glancing at the balance and closing it, and with not looking
  at all. If the glance at the bank app answers the question faster, nohmi has lost, however good
  its charts are.

Bob Moesta, who ran the milkshake research with Christensen, puts the starting point at the
"struggling moment": the point where the old way stops working and a person is ready to change
([Lenny's Podcast](https://www.lennysnewsletter.com/p/the-ultimate-guide-to-jtbd-bob-moesta)).
Demand starts there, not at a feature list.

Kathy Sierra makes the same point from the other side. As one reader summarizes her: "nobody wants to be the best at tripods,
but people use tripods in pursuit of excellent photographs" (*Badass: Making Users Awesome*,
2015; [Michael Lynch's notes](https://mtlynch.io/book-reports/badass/)). Nobody wants to be good at
Mail. They want to be done with it, and confident they did not miss anything.

### 2. Complexity is conserved (Tesler's law)

Larry Tesler, who worked on the Lisa and on cut, copy and paste, argued that every application
has an amount of complexity that cannot be removed, only moved. The question is who deals with it.
His version, from an interview with Dan Saffer: if "a million users each waste a minute a day
dealing with complexity that an engineer could have eliminated in a week," then "by making the
software a little more complex, you are penalizing the user to make the engineer's job easier"
([Wikipedia summary of the interview](https://en.wikipedia.org/wiki/Law_of_conservation_of_complexity);
Saffer, *Designing for Interaction*, 2010, ch. 7; [Laws of UX](https://lawsofux.com/teslers-law/)).

nohmi changes the arithmetic. It has one person, not a million, but it also has an agent that
runs every hour for free from the person's point of view. A minute of the person's attention is
the scarcest thing in the system. A minute of steward time is the cheapest. Every design decision
should spend the cheap thing to save the scarce one.

Tesler's law also explains the failure that looks like simplicity. A setting removed from the
screen without anyone taking over its work does not make the product simpler. It means the person
does the work by hand, later, in a moment they did not choose. That is worse than the setting.

### 3. People spend freed attention on bigger things (the complexity paradox)

Bruce Tognazzini added the uncomfortable corollary. When software takes complexity off people,
they do not sit back. "People will strive to experience an equal or increasing level of complexity
in their lives," and when a task gets easier, "people will take on a more challenging task"
([AskTog, "The Complexity Paradox"](https://asktog.com/columns/011complexity.html)).

For most products that is a warning. For nohmi it is the goal. The vision is to make people power
users of their own lives. If Finances stops costing Cooper twenty minutes of worry a week, the
point is not that he gets twenty minutes back. The point is that he can now think about the car
fund, the move, the savings plan: the bigger, more interesting decisions that were crowded out by
categorizing Venmo charges.

That is also how to tell real reduction from fake reduction. Real reduction frees attention that
goes somewhere better. Fake reduction hides work that comes back as a surprise.

## What simplicity is not

Jony Ive drew the line in 2013: "True simplicity is derived from so much more than just the absence
of clutter and ornamentation. It's about bringing order to complexity"
([Wikiquote, iOS 7 film](https://en.wikiquote.org/wiki/Jonathan_Ive)). Dieter Rams' tenth
principle, "as little design as possible," comes with the gloss "less, but better": concentrate on
the essential so the product is not burdened with what is not
([Vitsœ](https://vitsoe.com/us/about/good-design)).

Neither of them says "less." Both say "the essential, done well." Read through Tesler, that means
three common moves are not reductions:

- **Hiding.** Moving a decision behind a menu leaves the decision with the person and adds a step
  to reach it.
- **Defaulting without carrying.** Choosing a default and walking away means the default is wrong
  for some people and nobody notices. A nohmi default is a proposal the steward keeps checking.
- **Deleting the evidence.** An agent that categorizes 200 transactions and shows only "done" has
  moved the complexity into a black box. When one is wrong, the person has to rebuild the whole
  picture to find it. Ryo Lu's line applies: "Power without visibility is not really a tool, it is
  a risk" (quoted in the [design principles](../principles.md#4-stay-close-to-the-material)).

So nohmi's version of conservation has a second clause: **whatever nohmi carries, it carries in
glass.** The person does not have to look. They can always look.

## The method: asking what a workspace exists for

This is the procedure to run before designing or redesigning any workspace, feature or ritual. It
takes an hour with real data and saves weeks of building the wrong thing.

### Step 1. Name the moment, not the feature

Write down when the person reaches for this workspace, as a concrete scene with a time and a
trigger. Not "manage email." Something like "8:40 AM, on the subway, the Mail badge says 31 and I
want to know if any of it is a problem before work."

If you can find more than three different scenes, you have found more than one job. Pick the one
that hurts most. The others either fold into it or become their own small thing (a widget, a Siri
phrase, a ritual) instead of more surface in the main workspace.

### Step 2. Write the job as one question in the person's words

The question is what the person would ask a friend who knew everything. nohmi already has several,
each decided by Cooper:

| Workspace | The one question | Decided |
| --- | --- | --- |
| Finances | "Am I okay this week?" | December 4, 2026 |
| Tasks | "What should I do today, and is anything slipping?" | December 6, 2026 |
| Rituals | "What would you want to know or decide at this moment, and would you miss it if it disappeared?" | December 8, 2026 ([spec](../redesigns/rituals/spec.md)) |

A good question is short enough to say out loud, has a yes, no or short answer, and does not name a
feature. "Show me my budget" names a feature. "Am I okay this week?" names the progress.

### Step 3. Name what it competes with

List what the person does today instead, including doing nothing. For each, note how long it takes
to get an answer and how often it is wrong.

- Finances competes with the bank app balance (five seconds, wrong because it ignores rent due on
  Friday) and with not looking (zero seconds, wrong until it is very wrong).
- Tasks competes with Apple Reminders and with remembering (zero seconds, wrong by Thursday).
- A morning ritual competes with the phone's lock screen, which already shows the time, weather
  and first notification.

The nohmi answer has to beat the fastest competitor on time and the most accurate one on trust. If
it can't, the job is not worth a workspace yet.

### Step 4. Inventory the complexity

List every piece of thinking the job really requires, without regard to who does it today. For
"Am I okay this week?" it looks like this:

- Know every account and which ones are real spending money versus buckets (SoFi vaults arrive
  from Plaid as separate accounts).
- Pull in every transaction, including pending ones.
- Tell transfers, refunds and reimbursements apart from spending.
- Put each charge in the right category (CVS is sometimes medicine, sometimes snacks).
- Know which bills are fixed and whether they have already been paid this period.
- Know the budget period (calendar month, paycheck, week).
- Compare spending pace against the plan.
- Decide whether the result is okay, close, or not okay.
- Decide what to do about it if it is not okay.

Nothing on this list can be deleted. Every item has to be done by someone for the answer to be
right. That is Tesler's law made concrete.

### Step 5. Assign every item to a carrier

Give each item to exactly one of four carriers, in this order of preference:

1. **The system** (sync, rules, math, storage). Anything deterministic.
2. **nohmi's memory** (User Knowledge). Anything the person has already told nohmi once.
3. **The steward or agent**, as a proposal. Anything that needs judgment but has a likely answer.
4. **The person.** Only what is truly theirs: values, priorities, and the final yes or no.

For Finances, only the last two items land on the person, and only in a narrow form: the verdict
is computed and shown, and "what to do about it" arrives as one proposal ("move $40 from Fun to
Groceries?") rather than a blank budget editor.

The conservation check: for every item you remove from the person's screen, write down which
carrier now holds it and where the person can see its work. If you cannot name both, you have hidden
the item, not moved it.

### Step 6. Shape the person's share as a stack of yes or no

What is left for the person is the irreducible judgment. Give it the shape the principles already
require: one decision per card, the recommended answer filled in, in a stack the person swipes
through, with undo. When a real multi-way choice is unavoidable, two to four options with one
recommended.

If the stack is long, go back to step 5. A long stack means a carrier upstream is not doing its
work: rules are missing, memory is not being read, or the agent is asking instead of proposing.

### Step 7. Run the firing test and the freed-attention test

- **Firing test.** Ask what the person would go back to if this workspace disappeared tomorrow. If
  the honest answer is "nothing, I wouldn't notice," the workspace does not have a job yet. This is
  the rituals spec's test generalized: if nobody would miss it, it does not ship as a default.
- **Freed-attention test.** Ask what the person can now think about that they could not before.
  If the answer is "nothing," the reduction was cosmetic.

## Worked example: why the first morning ritual failed

The September morning ritual is the clearest case in nohmi's own history. It was a full-screen
checklist with a 30-second hold to skip, a 72-hour snooze count and a "your streak will end"
warning. Cooper snoozed it every day.

Run it through the method and the failure is mechanical, not a matter of taste:

- **The moment was wrong.** It took over the screen at a fixed time instead of meeting the person
  where they already were.
- **The question was missing.** It asked the person to fill in answers ("what are your top three
  today?") instead of answering something for them.
- **The complexity was assigned to the person.** Tasks already knew the top three. The ritual made
  the person rebuild that list by hand, then charged them a 30-second hold to decline.
- **The competitor won.** The lock screen gives the time and the first notification in zero
  seconds.

The redesign moves the same work: the ritual rests as a card, Tasks pre-fills the list, and the
person's share is a few yes or no confirmations in under two minutes. Nothing was cut from the job.
The complexity moved off the person.

## Where this goes wrong

- **Reducing the job instead of the effort.** "Am I okay this week?" is small on purpose, but the
  answer must be right. A reduced Finances that gets transfers wrong is not simpler, it is broken.
  Cooper's words: "It either works or it doesn't."
- **Assuming the agent is there.** Every workspace has to do its job with no agent connected (the
  Mail pattern from PR 440). The system and memory carriers have to be strong enough alone; the
  agent makes the stack shorter, it does not make the workspace possible.
- **Treating relocation as permission to add.** Once the steward carries work, it is tempting to
  show all of it. Tog's paradox is about the person choosing harder things, not the product adding
  more things. Default to the quiet state.
- **Skipping the benchmark.** Starting from scratch does not mean starting from ignorance. Step 3
  only works if you know what the best apps in the category already do, which is rule 1 of the
  principles.

## Rules for nohmi

1. **Every workspace, feature and ritual has one question, in the person's words, written at the
   top of its spec.** It has a short answer and names no feature. A spec without one is not ready
   for design.
2. **Every spec includes a complexity inventory with a carrier for each item**: system, memory,
   steward or agent, or person. An item marked "person" must be values, priorities or a final yes
   or no.
3. **Removing something from the screen requires naming where its work went and where the person
   can inspect it.** "Hidden behind settings" is not an answer.
4. **The person's share is a stack of yes or no cards with the answer pre-filled.** More than about
   seven cards at a sitting means an upstream carrier is failing; fix that before adding UI.
5. **The workspace must answer its question with no agent connected.** The agent shortens the
   stack; it does not unlock the job.
6. **Spend steward time to save person time, always.** If a check can run hourly in the background
   to save the person one tap, it runs.
7. **Name the competitor, including doing nothing.** The nohmi answer must be at least as fast as
   the fastest one and more trustworthy than the most accurate one.
8. **Pass the firing test before shipping as a default.** If the person would not miss it, it ships
   off or not at all.
9. **Measure the reduction by what the person can now think about**, not by how few elements are
   on screen. Calm is the result of carried complexity, not of whitespace.

## Sources

- Carmen Nobel, ["Clay Christensen's Milkshake Marketing,"](https://www.library.hbs.edu/working-knowledge/clay-christensens-milkshake-marketing)
  HBS Working Knowledge, February 14, 2011. Full treatment: Christensen, Hall, Dillon and Duncan,
  "Know Your Customers' 'Jobs to Be Done,'" *Harvard Business Review*, September 2016, and
  *Competing Against Luck* (2016).
- Christensen Institute, ["Jobs to Be Done"](https://www.christenseninstitute.org/resources/theory/jobs-to-be-done/).
- Bob Moesta on struggling moments and demand,
  [Lenny's Podcast](https://www.lennysnewsletter.com/p/the-ultimate-guide-to-jtbd-bob-moesta);
  also *Demand-Side Sales 101* (2020).
- Kathy Sierra, *Badass: Making Users Awesome* (O'Reilly, 2015); quote via
  [Michael Lynch's notes](https://mtlynch.io/book-reports/badass/).
- Larry Tesler via Dan Saffer, *Designing for Interaction* (2nd ed., 2010), ch. 7; summarized at
  [Wikipedia](https://en.wikipedia.org/wiki/Law_of_conservation_of_complexity) and
  [Laws of UX](https://lawsofux.com/teslers-law/).
- Bruce Tognazzini, ["The Complexity Paradox"](https://asktog.com/columns/011complexity.html),
  AskTog.
- Jony Ive, iOS 7 film, WWDC 2013, via [Wikiquote](https://en.wikiquote.org/wiki/Jonathan_Ive).
- Dieter Rams, ten principles of good design, via [Vitsœ](https://vitsoe.com/us/about/good-design).
- Ryo Lu, "Closer to the material," Cursor Compile 26, as quoted in the
  [nohmi design principles](../principles.md).
- nohmi decisions: Finances question (December 4, 2026), Tasks question (December 6, 2026),
  [rituals spec](../redesigns/rituals/spec.md) (December 8, 2026), Mail agentless pattern (PR 440).
