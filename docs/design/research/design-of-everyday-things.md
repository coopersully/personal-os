# The autopilot problem: Don Norman for a product that works while you're away

- Status: Research essay, December 10, 2026. Proposes rules; nothing here is a shipped claim.
- Series: nohmi design research, essay 7 of 9
- Read with: [design principles](../principles.md), [brand kit](../brand-kit.md),
  [feedback](../feedback.md), [foundations](../foundations.md)

## Thesis

Don Norman wrote *The Design of Everyday Things* about doors, stoves and faucets: objects that do
nothing until you touch them. nohmi is the opposite kind of object. Its agents file charges,
archive newsletters and move tasks at 3 AM while the person sleeps. That changes which of
Norman's ideas matters most.

For a door, the hard part is knowing how to act: push or pull. For nohmi, the hard part is
knowing what already happened. Norman saw this coming in 1990, in a paper about airline
autopilots, and his answer was not less automation. It was more feedback.

So the claim of this essay is simple: **nohmi's design problem is an autopilot problem, not a
button problem.** Signifiers, mapping and feedback still decide whether a screen works. But the
gulf that will lose a person's trust is the gap between what an agent did and what the person
knows it did. nohmi wins by closing that gap the way a good flight crew does, with steady, quiet,
specific chatter.

## The sources

Primary sources, read for this essay:

- Don Norman, *The Design of Everyday Things*, revised and expanded edition (2013), chapter 1,
  "The Psychopathology of Everyday Things." Page numbers below refer to that chapter.
- Don Norman, [preface to the revised edition](https://jnd.org/preface-design-of-everyday-things-revised-edition/)
  (jnd.org), on why signifiers were the biggest addition.
- Don Norman, ["Signifiers, not affordances"](https://jnd.org/signifiers-not-affordances/),
  *ACM Interactions* 15(6), 2008.
- Edwin Hutchins, James Hollan and Don Norman,
  ["Direct manipulation interfaces"](https://vis.csail.mit.edu/classes/6.859/readings/pdfs/Hutchins-DirectManipulationInterfaces.pdf),
  *Human-Computer Interaction* 1 (1985), 311-338. Where the gulfs of execution and evaluation
  come from.
- Don Norman, ["The 'problem' of automation: inappropriate feedback and interaction, not
  'over-automation'"](https://jnd.org/problem-of-automation-inappropriate-feedback-and-interaction-not-over-automation/),
  in *Human Factors in Hazardous Situations* (Oxford, 1990), 585-593.
  [Full text at NASA](https://ntrs.nasa.gov/api/citations/19900004678/downloads/19900004678.pdf).
- Don Norman and Bruce Tognazzini,
  ["How Apple is giving design a bad name"](https://www.fastcompany.com/3053406/how-apple-is-giving-design-a-bad-name),
  *Fast Company*, November 10, 2015.
- Apple Human Interface Guidelines,
  [Feedback](https://developer.apple.com/design/human-interface-guidelines/feedback) and
  [Playing haptics](https://developer.apple.com/design/human-interface-guidelines/playing-haptics).
- Kathryn Whitenton, ["The two UX gulfs: evaluation and execution"](https://www.nngroup.com/articles/two-ux-gulfs-evaluation-execution/),
  Nielsen Norman Group, 2018. A short secondary summary, useful for onboarding a new reader.

## What Norman actually says

Norman opens with a claim nohmi already lives by: "Two of the most important characteristics of
good design are discoverability and understanding" (p. 3). Discoverability is working out what
you can do. Understanding is working out what it all means and what just happened.

He then names the tools for both: "affordances, signifiers, constraints, mappings, and
feedback," plus a sixth, "the conceptual model of the system," which he calls "perhaps most
important of all" (p. 10). Four of these carry most of the weight for nohmi.

### Signifiers: the handle, not the hinge

An affordance is what an object lets you do. A signifier is how you find out. In the 2013
preface Norman put it in two lines: "Affordances define what actions are possible. Signifiers
specify how people discover those possibilities." And then: "Signifiers are of far more
importance to designers than are affordances."

On glass this distinction is everything. Every pixel of an iPhone screen affords a tap, a swipe
and a long press. None of that tells you which ones do something. A signifier is "any
perceivable indicator that communicates appropriate behavior to a person" (p. 14): the chevron
at the end of a row, the grabber on a sheet, the next card peeking out under the current one.

Norman's 2008 essay adds the part most people skip. The strongest signifiers are social: the
worn path across the grass, the conventions everyone already knows. On iPhone and Mac those
conventions are the platform. Swipe a mail row left. Pull a list down to refresh. Press
Command-Z. These are signifiers nohmi gets for free, as long as it doesn't invent its own.

Norman and Tognazzini's 2015 critique of iOS is the warning label: "We have obscure gestures
that are beyond even the developer's ability to remember." A gesture with no signifier is a
feature only the designer knows about.

### Mapping: put the control where the effect is

"Mapping is a technical term, borrowed from mathematics, meaning the relationship between the
elements of two sets of things" (p. 20). His famous case is a stove with four burners in a
square and four knobs in a row. Nobody can tell which knob runs which burner without reading
labels. Lay the knobs out like the burners and the labels become unnecessary. "Natural mapping,
by which I mean taking advantage of spatial analogies, leads to immediate understanding"
(p. 22).

Mapping in nohmi is mostly about space and time:

- A swipe right moves a card forward, toward "yes." A swipe left throws it aside.
- A budget bar fills left to right as the month passes, and today is a tick on that bar.
- A calendar day runs top to bottom, the way a day is lived.
- The undo for a change sits next to the change, not in a menu at the top of the screen.

### Feedback: immediate, prioritized and not too much

Norman's feedback rules are short and strict:

- "Feedback must be immediate: even a delay of a tenth of a second can be disconcerting"
  (p. 23).
- "Poor feedback can be worse than no feedback at all, because it is distracting,
  uninformative" (p. 24).
- "Too much feedback can be even more annoying than too little" (p. 24).
- "Feedback must also be prioritized, so that unimportant information is presented in an
  unobtrusive fashion" (p. 25).

Apple's guidelines say the same thing in platform terms. Status belongs "near the items it
describes," so people "get important information without having to take action or leave their
current context." Confirm a completed action only when it is "sufficiently important," because
"people typically expect their action or task to succeed, they only need to know when it
doesn't." And haptics should keep "a clear, causal relationship between each haptic and the
action that causes it," because "the best haptic experience is one that people may not be
conscious of, but miss when it's turned off."

### The two gulfs

The idea that frames the rest comes from a 1985 paper Norman wrote with Edwin Hutchins and
James Hollan. Between a person and a system there are two gaps. The gulf of execution "goes
from goals to system state": I want this charge filed as groceries, so what do I press? The gulf
of evaluation "goes from system state to goals": did it work, and is the world now the way I
wanted?

The paper's key move is that either side can close a gulf. The person can learn the system
("building new mental structures"), or the designer can do the work by "making the commands and
mechanisms of the system match the thoughts and goals of the user." Every hour a designer puts
in on the system side is an hour every person gets back.

## Where nohmi is different: the gulfs flip

Norman's everyday objects have a wide gulf of execution and a narrow gulf of evaluation. The
stove is confusing to operate, but you can see the flame.

nohmi with an agent attached flips that. Execution gets easy: the agent does the work, and the
person's job shrinks to yes or no, which is exactly what the
[principles](../principles.md#3-make-every-decision-a-boolean) ask for. But evaluation gets
hard, because the work happened somewhere the person wasn't looking. Fourteen newsletters
archived overnight. A charge recategorized from Shopping to Gifts. A task moved to Thursday.
None of it has a flame.

There is one exception, and it matters right now. nohmi's decision for the near term is that
chat is the interface. An empty chat box is the purest affordance with no signifier in modern
software: it accepts anything and suggests nothing. Chat widens the gulf of execution back out,
because the person has to guess what nohmi can do and how to phrase it. So nohmi has to fight
both gulfs at once: signifiers for the chat, and feedback for the agents.

## The autopilot paper

In 1990 Norman studied why highly automated airplanes got into trouble. His examples are
uncomfortably close to what a personal agent does.

A China Airlines 747 lost power in one engine. The autopilot "compensated, until it finally
reached the limit of its compensatory abilities," and only then handed a badly yawing airplane
back to a crew that had not known anything was wrong. In another case a fuel leak went unnoticed
because "the automatic pilot had quietly and efficiently compensated for the resulting weight
imbalance."

Norman's diagnosis: "When automatic devices compensate for problems silently and efficiently,
the crew is 'out of the loop.'" The problem "is not the presence of automation, but rather its
inappropriate design."

What fixes it is what human co-pilots already do. "The informal chatter that normally
accompanies an experienced, socialized crew tends to keep everyone informed of the complete
state of the system, allowing for the early detection of anomalies." His prescription for
machines: "Appropriate design should assume the existence of error, it should continually
provide feedback, it should continually interact with operators in an effective manner, and it
should allow for the worst of situations."

He adds a line that every agent designer should keep in view: the automation "should either be
made less intelligent or more so." The danger lives in the middle, in a system smart enough to
take over and not smart enough to handle what goes wrong.

Read this next to nohmi's agents and the parallels are direct:

| Cockpit | nohmi |
| --- | --- |
| Autopilot trims for a failing engine | Finances agent keeps recategorizing a merchant it keeps getting wrong |
| Fuel leak hidden by smooth compensation | Bank sync quietly failing while Today says "nothing needs you" |
| Handoff at the limit of compensation | Agent asks for help only after 40 charges have piled up |
| Crew chatter | A one-line, glanceable record of what each workspace did and why |

The brand kit already has the right instinct: "Never say all clear without proof." Norman's
paper explains why that rule is not just honesty. It is safety. A calm screen built on silent
compensation is the fuel leak.

## The chatter has to be calm

The obvious answer to the autopilot problem is to tell the person everything. Norman rules that
out himself: "Too much feedback can be even more annoying than too little." A cockpit full of
alarms is as dangerous as a silent one, because the crew learns to ignore it. A phone full of
"nohmi archived 1 email" notifications is worse than no feedback, for the same reason.

The chatter Norman praises has three qualities, and each maps to a nohmi rule:

1. **It is ambient.** Crew chatter doesn't demand a reply. In nohmi that is a line on the
   workspace, a widget, a row in Today: present when you look, silent when you don't. This is
   Apple's "status near the items it describes."
2. **It is about anomalies early, not failures late.** "Allowing for the early detection of
   anomalies." The useful message is "Chase sync is two days old" on day two, not "40 charges
   need review" on day ten.
3. **It is specific.** A co-pilot says "we're losing fuel on the left side," not "check
   systems." nohmi says "archived 14 newsletters from 6 senders," not "Mail updated."

This is the difference between calm and quiet. Quiet hides what happened. Calm shows it at the
weight it deserves.

## Signifiers on a calm surface

nohmi's brand is native calm: the platform's type, no decoration, workspace colors for identity
only. That raises a fair worry. Flat, quiet interfaces are exactly what Norman and Tognazzini
attacked in 2015, when they wrote that Apple had lost "the fundamental principles of good
design: discoverability, feedback, recovery." Calm can slide into invisible.

The answer is to spend signifiers the same way nohmi spends attention, in proportion to
consequence, and to lean on social signifiers first:

- **Use the platform's conventions as the default signifier.** A swipe action on a row, a
  context menu on long press and right click, a toolbar button, a keyboard shortcut in the Mac
  menu bar. People already know these. They cost nohmi nothing visually.
- **Every gesture has a visible twin.** Norman and Tognazzini's discoverability rule: "making
  actions discoverable, visible, so that they do not have to be memorized." A swipe to approve
  a card is fast; the Approve and Skip buttons under the card are what teach it. The Mac gets
  the same action in a menu with its shortcut listed.
- **The stack is its own signifier.** Showing decisions as a stack, with the next card's edge
  visible below the current one, tells the person three things without a word: there is more
  than one, there is a top one, and this one moves. That is why nohmi's rule says decisions
  always show as a stack, never a vertical list. A list signifies "read all of this." A stack
  signifies "deal with one."
- **Decoration is a false signifier.** A colored bar down a card's left edge looks like it means
  something: a status, a priority, a selection. When it only decorates, it teaches the person to
  look for meaning that isn't there. nohmi's rule against decorative left edges is a signifier
  rule, not a taste rule.

## Mapping on iPhone and Mac

Mapping is where native platforms do half the work if nohmi lets them:

- **Direction maps to outcome.** On a decision card, right is yes and left is no, on every
  workspace. Mail archive, Finances accept and Tasks done can't swap directions between
  workspaces. Swapping a direction once breaks the mapping everywhere.
- **The same mapping on the Mac keyboard.** Right arrow or Return accepts, left arrow or Delete
  skips, Command-Z undoes. The person learns one physical model and uses it with a thumb or a
  finger.
- **Order maps to time.** Today reads top to bottom as the day goes. A budget reads left to
  right as the month goes. An activity record reads newest first. When the layout matches the
  real sequence, nothing needs a label to explain it.
- **Feedback maps to its object.** A change's result appears where the change was made: the
  card animates off the stack, the row updates in place, the undo appears next to the effect.
  This is mapping applied to the gulf of evaluation, and it's why the [feedback
  policy](../feedback.md) keeps workspace geometry stable rather than injecting a status row
  somewhere else on the screen.
- **Color maps to one thing.** Workspace color means "this is Finances." It must never also mean
  "this needs you" or "this is good." Two meanings for one signal is the four-knob stove.

## The conceptual model: an agent is a crew member

Norman calls the conceptual model "an explanation, usually highly simplified, of how something
works" (p. 25), and ranks it above the other five tools. If the person's model is wrong, every
signifier and every piece of feedback gets misread.

The wrong model for a nohmi agent is a black box ("it handles my finances"). It invites the
autopilot failure, because a black box is assumed to be fine until it isn't. The wrong model in
the other direction is a chatbot ("I have to ask it to do things"). It leaves the gulf of
execution wide open.

The right model is a crew member with a clear job: each workspace has one, it works on its own
schedule, it does small things itself and says so, and it brings the person the decisions that
are theirs. Everything on screen should reinforce that one model. The [principles](../principles.md)
already name it from another angle: "glass, not a black box," and "one voice per workspace."

Norman's "less intelligent or more so" line gives that crew member a sharp boundary. An agent
action is either:

- **Done**: fully completed, with a receipt and an undo, or
- **Asked**: one card in the stack with the recommended answer filled in.

There is no third state where the agent did half of a thing and is quietly waiting, or keeps
compensating for something it can't fix. That middle state is where the China Airlines handoff
lived.

## Rules for nohmi

These are proposals drawn from the sources above. Each names the Norman idea it comes from.

### Feedback and the gulf of evaluation

1. **Every agent action leaves a receipt.** One line, in the workspace where it happened, naming
   the object, the change and the count: "archived 14 newsletters from 6 senders." Undo sits on
   the receipt. (Feedback; autopilot chatter.)
2. **Report the trend, not the cliff.** An agent that has failed or been corrected on the same
   thing twice says so on the second time, as a card, before work piles up. A sync that is a day
   stale shows its age on day one. (Early detection of anomalies.)
3. **Calm needs proof.** "Nothing needs you" appears only when every source behind it is fresh.
   Otherwise the line says what is stale and what it affects. (No silent compensation.)
4. **Feedback lands in under a tenth of a second.** A swipe, tap or keystroke changes the screen
   immediately and optimistically; the network catches up. If the write fails, one Sonner toast
   says so and the card returns. (Feedback must be immediate.)
5. **Confirm only what matters.** Routine success is the card leaving the stack plus a light
   haptic. A toast is for failure, for undo of something consequential, or for work that
   finished out of sight. No toast for a successful archive. (Too much feedback; Apple Feedback.)
6. **One haptic, one meaning.** Use Apple's system patterns for their documented meanings:
   success when a stack clears, warning when something needs a second look, selection while a
   value changes. Never reuse a pattern for a different outcome. (Apple Playing haptics.)
7. **No notification for routine agent work.** Notifications are for a decision that is due or a
   fact that changes what the person will do today. Everything else waits in the workspace's
   record. (Prioritized feedback.)

### Signifiers and the gulf of execution

8. **Every gesture has a visible twin.** A swipe has a button; a button on the Mac has a menu
   item with its shortcut listed. Nothing is reachable only by a gesture. (Discoverability.)
9. **Use the platform's conventions before inventing one.** Swipe actions, context menus, pull
   to refresh, sheets with grabbers, Command-Z. A custom gesture needs a written reason in the
   design doc. (Social signifiers.)
10. **The chat box is never empty.** It always shows two or three asks drawn from the person's
    current state ("why is dining over?", "what's due Friday?"), so the person can see what nohmi
    can do before they type. (Signifiers close the gulf of execution.)
11. **Decisions show as a stack, and the stack shows its depth.** The next card's edge is
    visible, and the count of what's left is shown in DM Mono. (The stack is a signifier.)
12. **Nothing decorates.** No colored left edges, no ornamental icons, no shading that looks
    tappable when it isn't. A visual cue either means something or it goes. (False signifiers.)

### Mapping

13. **Right is yes, left is no, everywhere.** On iPhone by swipe, on the Mac by arrow keys, in
    every workspace. (Natural mapping.)
14. **Layout follows real order.** Time runs down in Today and Calendar and left to right in a
    budget's month; activity is newest first. (Spatial analogy.)
15. **Undo lives next to the effect.** Never only in a menu, never on a different screen.
    (Mapping applied to recovery.)
16. **Workspace color means the workspace and nothing else.** (One signal, one meaning.)

### The conceptual model

17. **An agent action is either done or asked.** Done means complete, with a receipt and undo.
    Asked means one card with the answer pre-filled. No half-done state waits silently.
    ("Less intelligent or more so.")
18. **Say who did it.** Every receipt and card names its author: you, or the workspace ("Mail"),
    and which run. One voice per workspace keeps the crew model simple. (Conceptual model.)
19. **Recovery is easier than action.** Undoing what an agent did takes one tap or one
    keystroke, the same as approving it. Where an action can't be undone (a sent email), the
    card says so before, not after. ("As easy or easier to undo than to do.")

## A quick test

Before a nohmi screen ships, ask Norman's two questions from both sides of the gulf:

1. Could someone new tell, without being told, what they can do here?
2. Could someone who was away for a day tell, in one glance, what changed and who changed it?

If the first is no, add a signifier. If the second is no, the agents are flying silent.
