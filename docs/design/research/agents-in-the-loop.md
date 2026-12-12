# Undo is a permission: designing with agents in the loop

- Status: Research essay, December 10, 2026. Proposes rules; nothing here is a shipped claim.
- Series: nohmi design research, essay 6 of 9
- Sources: Horvitz on mixed-initiative interfaces, Sheridan and Verplank's levels of automation,
  Parasuraman, Sheridan and Wickens on automation by stage, Bainbridge's ironies of automation,
  Lee and See on calibrated trust, Microsoft's human-AI guidelines, Ryo Lu's "Closer to the
  material"
- Builds on: [design principles](../principles.md), [master design section 7](../../product/master-design.md),
  [workspace agents](../../specs/workspace-agents.md)

> An agent should not ask how much it is allowed to do. It should ask what it would cost to be
> wrong. Where undo makes that cost small, nohmi acts and shows a receipt. Where it doesn't, nohmi
> asks one yes or no question. Autonomy is not a setting the person picks once. It is earned per
> action, and undo is what pays for it.

## The 7 AM problem

It is 7 AM. The Mail agent has run. It found 23 newsletters, a lease question from the landlord
that needs a reply, and a $14.99 charge from a sender it has never seen. The Finances agent found
the same charge on the card.

Which of these should the agent just do, which should it ask about, and which should it leave
alone?

Most products answer with one control: an autonomy slider, or a "let the agent act for me"
switch. Low means the agent asks about everything and the person drowns in confirmations. High
means it does everything and the person finds out later that something was sent, paid or deleted.
Neither is what anyone wants at 7 AM. They want the newsletters gone, the reply drafted and
waiting, and the charge asked about once.

Those three outcomes sit at three different levels of automation, chosen by the same agent in the
same run. The research has known this for almost fifty years. This essay reads it and turns it into
rules for nohmi.

## What the research already settled

### Sheridan: autonomy is a ladder, not a switch

In 1978 Thomas Sheridan and William Verplank, studying remote control of undersea robots, wrote
down ten levels between "the human does everything" and "the computer does everything." The list
is best known from its 2000 reprint by Parasuraman, Sheridan and Wickens:

| Level | The computer… |
| --- | --- |
| 1 | offers no assistance: human must make all decisions and actions |
| 2 | offers a complete set of decision/action alternatives |
| 3 | narrows the selection down to a few |
| 4 | suggests one alternative |
| 5 | executes that suggestion if the human approves |
| 6 | allows the human a restricted time to veto before automatic execution |
| 7 | executes automatically, then necessarily informs the human |
| 8 | informs the human only if asked |
| 9 | informs the human only if it, the computer, decides to |
| 10 | decides everything, acts autonomously, ignoring the human |

Two things in this table matter for nohmi. First, the rungs that people actually like living on
are 4 through 7, and each one is a familiar product pattern. Level 4 is a suggested reply. Level 5
is an approve button. Level 6 is Gmail's Undo Send, which spent six years in Labs before it
[became a default in 2015](https://workspaceupdates.googleblog.com/2015/06/undo-send-for-gmail-on-web.html)
with up to 30 seconds to change your mind. Level 7 is "Archived 23 newsletters. Undo."

Second, the line that matters most is between 7 and 8. At 7 and below, the person always hears
about what happened. At 8 and above, they hear only if they go looking, or if the machine decides
they should. Everything nohmi does for a person should stay at 7 or below.

### Parasuraman, Sheridan and Wickens: the ladder is per stage

The 2000 paper, ["A model for types and levels of human interaction with automation"](https://dblp.uni-trier.de/rec/journals/tsmc/ParasuramanSW00.html),
adds the point that most autonomy sliders miss. Any task splits into four stages: gathering
information, analyzing it, choosing an action, and carrying the action out. Each stage can sit at
a different level.

That is exactly the 7 AM run. Reading and sorting the inbox (gathering and analysis) can be
fully automatic. Choosing what to say to the landlord can be a suggestion. Carrying out the reply
(sending it) waits for the person. One agent, four stages, four levels. A single slider can't
express that, and so it forces the whole agent down to the level of its most dangerous step.

### Horvitz: act, ask, or wait

Eric Horvitz's ["Principles of Mixed-Initiative User Interfaces"](https://www.erichorvitz.com/chi99horvitz.pdf)
(CHI 1999) gives the decision a formula. An agent is uncertain about what the person wants. It
weighs the benefit of acting when it's right against the cost of acting when it's wrong, and the
same for not acting. Where the expected values meet is a threshold probability he calls p\*. Above
it, act. Below it, don't.

Then he adds a third option between the two: ask. His system, Lookout, read an email and guessed
whether you wanted a calendar event from it. When it was confident it opened the scheduler. "At
lower levels of confidence, LookOut inquires about a user's interest." When it was unsure, it did
nothing. Three zones, two thresholds: no action, dialog, action.

His twelve factors read like a nohmi checklist. Four carry most of the weight here:

- "Considering the status of a user's attention in the timing of services." Help that arrives
  before the person is ready "can be distracting."
- "Minimizing the cost of poor guesses about action and timing." A system working under
  uncertainty "will sometimes make poor decisions," so make them cheap to reverse.
- "Scoping precision of service to match uncertainty." When unsure, do a smaller, safer version
  of the job instead of the whole thing.
- "Continuing to learn by observing." The answer to today's question should change tomorrow's
  threshold.

The quiet consequence of the formula is the thesis of this essay. **The threshold depends on the
cost of being wrong.** Lower that cost and the agent may act on less certainty. Undo lowers that
cost. An action that can be undone completely, in place, in one gesture, has a low threshold. An
action that can't be undone (a sent email, a payment, a deleted provider record) has a threshold
so high it is never crossed without asking.

### Bainbridge: the irony of the idle supervisor

Lisanne Bainbridge's ["Ironies of Automation"](https://gwern.net/doc/sociology/technology/1983-bainbridge.pdf)
(Automatica, 1983) studied process plants and cockpits, and her warnings apply directly to a
person supervising agents.

- Automate most of a job and "the operator can be left with an arbitrary collection of tasks,"
  the ones the designer could not think how to automate.
- Supervision is not restful. "It is impossible for even a highly motivated human being to
  maintain effective visual attention" to a source of rare events for more than about half an
  hour.
- Skills fade. "Physical skills deteriorate when they are not used." The person is least
  practiced exactly when the automation fails and hands the job back.
- And "the more advanced a control system is, so the more crucial may be the contribution of the
  human operator."

For nohmi this rules out two easy designs. One is the activity feed that the person is expected
to watch: nobody watches. The other is the agent that does everything until it can't, then
dumps a hard case on someone who hasn't touched their own inbox in a month.

### Lee and See: trust should match the record

John Lee and Katrina See's ["Trust in automation: designing for appropriate reliance"](https://journals.sagepub.com/doi/10.1518/hfes.46.1.50_30392)
(Human Factors, 2004) opens: "Automation is often problematic because people fail to rely upon it
appropriately." The goal is calibration, "the correspondence between a person's trust in the
automation and the automation's capabilities." Overtrust leads to misuse; distrust leads to
disuse.

Both failures are visible in agent products today. Overtrust looks like a person approving the
fortieth card in a row without reading it. Distrust looks like a person who turned the agent off
after one bad archive and never turned it back on. The design job is to make the person's trust
track the agent's real record, per kind of action, and to show that record in terms they can
check.

### Amershi and colleagues: the eighteen guidelines

Microsoft's ["Guidelines for Human-AI Interaction"](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design/)
(CHI 2019, with Horvitz as an author) turned twenty years of this work into eighteen tested rules.
Five map directly onto nohmi's tools:

- 2: "Make clear how well the system can do what it can do."
- 8 and 9: "Support efficient dismissal" and "Support efficient correction."
- 10: "Scope services when in doubt."
- 11: "Make clear why the system did what it did."
- 17: "Provide global controls."

### Ryo Lu: glass, and the loop

Ryo Lu's Compile 26 talk, ["Closer to the material"](https://www.youtube.com/watch?v=az6OEZV8iHw),
is already in the [principles](../principles.md#4-stay-close-to-the-material). Three of its lines
explain why the older research still matters with language models:

- "Black boxes optimize for clean output. Glass optimizes for human agency."
- "Power without visibility is not really a tool, it is a risk."
- The danger is "not that machines become too creative, but that humans become too passive around
  them."

That last line is Bainbridge's irony restated for 2026. Lu's answer is the loop: "the first
version is almost never right," and "that small correction is where judgment forms." A good agent
interface keeps the person correcting in small, cheap moves, instead of either approving
everything or watching nothing.

(Quotes from the talk come from third-party caption notes, as the principles page says; treat
them as close paraphrase.)

## The thesis: autonomy is priced in reversibility

Put Horvitz's thresholds next to Sheridan's ladder and nohmi's three tools fall into place.

| nohmi tool | What it does to the cost | Horvitz zone | Sheridan level |
| --- | --- | --- | --- |
| Undo | Shrinks the cost of a wrong action, so the agent may act on less certainty | Act | 7: executes, then informs |
| Preview | Shrinks the cost of asking, so a question takes one second to answer | Ask | 4 to 5: suggests one, executes if approved |
| Decision stack | Holds everything in the ask zone in one place, at a time the person chooses | Ask, timed | 5, batched |

Undo is the most important of the three, and it is usually treated as the least. In most products
undo is a safety net, added after the feature works. In an agent product it is the permission
itself. An agent may do something without asking exactly when the person can take it back, fully,
in place, with the same gesture they'd use for their own action. When undo is partial (an
archived message that the provider can restore, but whose read state can't be put back), the
action is partly reversible and the threshold rises with it. When undo is impossible, the action
asks, every time, unless the person wrote a narrow rule for it.

Preview does the same for the ask zone. A question is expensive when the person has to work out
what will happen. A question with the exact result already shown ("Archive these 23 from
Substack and Morning Brew?" with the list one tap away) costs one second. Cheap questions are
what make it reasonable to keep risky actions in the ask zone without nagging.

The decision stack is where those cheap questions wait. It answers Horvitz's attention factor:
agents run every hour, but the person meets their questions when they open Today, not when the
agent happens to finish. And it answers Bainbridge: a short stack of real decisions keeps the
person practiced in their own life, without asking them to watch a feed.

## nohmi's ladder

Master design [section 7.1](../../product/master-design.md) already names nohmi's policies. They
fit on Sheridan's ladder with nothing above 7:

| Policy | Sheridan level | Use it for |
| --- | --- | --- |
| Blocked | none | What no route may do (for example an agent choosing a recipient from untrusted mail text) |
| Preview | 4 | Proposals the person opens, edits and reuses: a reply draft, a budget, a day plan |
| Approve each | 5 | Irreversible or outward effects: send, pay, unsubscribe, delete at the provider |
| Approve batch | 5, bounded | A homogeneous set: "Categorize these 12 as Groceries?" |
| Rule-authorized | 7 | Actions the person promoted with a rule, each reported with undo |
| Allow | 7 | Reading, sorting, labeling and other fully reversible work inside scope |

Two gaps stand out. There is no level 6, the veto window, and it is the right tool for exactly one
irreversible action nohmi will eventually automate: sending a message the person already
approved by rule. And there is no defined path between rungs. The Mail policy table says labels
and newsletter archives "can graduate to rule-authorized," but not when, or who proposes it, or
what sends an action back down. The rules below fill both.

## Where it goes wrong

- **The rubber stamp.** A stack of forty near-identical cards trains a thumb, not a judgment.
  Bainbridge's vigilance limit and Lee and See's overtrust meet here. Batch the identical ones
  into one card and keep the stack short enough to read.
- **The feed nobody reads.** An activity log is for inspection after the fact, never for
  monitoring. If the design depends on the person reading it, the design is level 8.
- **The confirmation dialog.** Asking "Are you sure?" about an action that could have been undone
  spends attention and teaches distrust. Principle 3 already says it: act, then offer undo.
- **The global slider.** One autonomy setting pushes the whole agent down to its riskiest step, or
  lets its riskiest step up to its safest one's level.
- **The confidence score.** "92% sure" asks the person to calibrate against a number they can't
  check. "You approved 41 of the last 42" is a record they lived through.

## Rules for nohmi

These extend [principles](../principles.md) rules 3, 4 and 7. They are proposals until a workspace
spec adopts them.

1. **Set autonomy per kind of action, never per agent.** There is no autonomy slider. Each kind
   of action (archive a newsletter, categorize a charge, decline an invite) has its own policy.
   Global review bypass stays what master design says it is, a settlement preference, never a way
   to widen scope.
2. **Undo decides whether to ask.** If an action can be undone fully, in place, in one gesture, the
   agent may do it and report it. If not, it asks. Sending, paying, sharing outward and deleting
   at the provider always ask unless the person wrote a narrow rule.
3. **Ask with the answer filled in.** Every card names the object, the action, the result and one
   reason: "Archive 23 newsletters from 6 senders? None opened in 30 days." The recommended answer
   is the right swipe. Two to four options only when yes or no truly can't express it.
4. **When unsure, do less.** Draft instead of send. Label instead of archive. Suggest a category
   group instead of filing an exact one. A smaller action that is surely right beats a bigger one
   that might be wrong.
5. **Batch the identical, keep the stack short.** More than ten cards of the same kind and rule in
   one run become one batch card with the list one tap away. The stack is a few real decisions, not
   a queue.
6. **Ask when the person is already there.** Agents run hourly; their questions wait in the decision
   stack on Today. A push notification is for a deadline the person would miss otherwise.
7. **Promotion is a question, demotion is automatic.** After 20 approvals in a row of the same kind
   and rule with no edits, nohmi offers one card: "Archive newsletters from these 6 senders without
   asking?" Yes creates a rule-authorized policy. The first time the person undoes one of those
   automatic actions, that kind goes back to asking, and the receipt says so in one line.
8. **Show the record, not the confidence.** Where trust is the question, show what the person can
   check: "Approved 41 of 42," "Undone twice this month." Never a percentage.
9. **Report like a receipt.** Automatic work appears once, on Today, as one line with undo:
   "Archived 23 newsletters, filed 4 receipts. Undo." Detail is one tap away. Nothing scrolls by
   for the person to watch.
10. **Every correction is material.** An edit on a card (a different category, a reworded reply) is
    kept as a proposed rule or memory, so the same question is not asked twice. This is Horvitz's
    "continuing to learn by observing" and Lu's loop.
11. **Keep the person in practice.** Every workspace works fully by hand, and the agent's job is
    always doable in the same screen with the same gestures. The agent takes the repetitive work;
    the person keeps the judgment and the skill.
12. **Same ladder for people and agents.** An agent acting through MCP meets the same policy,
    preview and undo as the person in the app (principle 7). There is no faster lane for machines.
13. **Never above level 7.** Everything an agent does, the person hears about once, in a place they
    already look. "Informs the human only if asked" is not a nohmi mode.

## Back to 7 AM

With these rules the morning run sorts itself. The 23 newsletters are archived without a question,
because archive is undoable and the person promoted it last week; Today shows one line with undo.
The landlord reply is drafted and waiting in Mail as a preview, never sent. The $14.99 charge is
one card in the stack: "New charge from Acme Cloud, $14.99. A subscription you meant to start?"
Yes files it under Subscriptions and watches for next month. No opens the transaction.

Three outcomes, three rungs, one agent. The person spends one second on the only question that
needed them.

## Sources

- Eric Horvitz, ["Principles of Mixed-Initiative User Interfaces"](https://www.erichorvitz.com/chi99horvitz.pdf),
  CHI 1999 ([abstract](https://erichorvitz.com/uiact.htm)).
- Thomas Sheridan and William Verplank, *Human and Computer Control of Undersea Teleoperators*,
  MIT Man-Machine Systems Laboratory, 1978; levels as reprinted in Parasuraman, Sheridan and
  Wickens 2000, table 1, quoted via [MITRE, "Lessons lost: automation in aviation"](https://www.mitre.org/sites/default/files/pdf/pr-16-3426-lessons-lost-automation-in-aviation-definition-of-automation.pdf).
- Raja Parasuraman, Thomas Sheridan and Christopher Wickens, "A model for types and levels of human
  interaction with automation," IEEE Transactions on Systems, Man, and Cybernetics, Part A,
  30(3), 2000 ([record](https://dblp.uni-trier.de/rec/journals/tsmc/ParasuramanSW00.html)).
- Lisanne Bainbridge, ["Ironies of Automation"](https://gwern.net/doc/sociology/technology/1983-bainbridge.pdf),
  Automatica 19(6), 1983 ([overview](https://en.wikipedia.org/wiki/Ironies_of_Automation)).
- John D. Lee and Katrina A. See, ["Trust in automation: designing for appropriate reliance"](https://journals.sagepub.com/doi/10.1518/hfes.46.1.50_30392),
  Human Factors 46(1), 2004.
- Saleema Amershi and colleagues, ["Guidelines for Human-AI Interaction"](https://www.microsoft.com/en-us/research/publication/guidelines-for-human-ai-interaction/),
  CHI 2019 ([summary of the 18 guidelines](https://www.microsoft.com/en-us/research/blog/guidelines-for-human-ai-interaction-design/)).
- Ryo Lu, "Closer to the material," Cursor Compile 26 ([video](https://www.youtube.com/watch?v=az6OEZV8iHw));
  quotes via [caption notes](https://www.antoinebuteau.com/lessons-from-ryo-liu-of-cursor.md).
- Google Workspace Updates, ["Undo Send for Gmail on the web"](https://workspaceupdates.googleblog.com/2015/06/undo-send-for-gmail-on-web.html),
  June 2015; the original [Labs launch](https://gmail.googleblog.com/2009/03/new-in-labs-undo-send.html),
  March 2009.
