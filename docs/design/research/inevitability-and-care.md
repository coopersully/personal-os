# Inevitability and care: what Jony Ive teaches a product that acts for you

- Status: Research essay, December 10, 2026
- Builds on: [principles, "The goal"](../principles.md#the-goal) and the
  [inevitability test](../principles.md#the-inevitability-test)
- Part of: [design research](README.md)

## Thesis

A person who lets software manage their mail, money and time cannot supervise every action.
They learn whether to trust it from the few things they check. Could they predict which messages
would move? Can they tell why one moved, and put it back? Jony Ive’s interviews
suggest two tests for that experience. **Inevitability makes an action predictable. Care makes
its consequences easy to inspect and, where possible, reverse.**

## Outline

1. Inevitability is a property of the problem, not the pixels.
2. Care is evidence about the parts you cannot see.
3. Why this matters more when software acts on your behalf.
4. Focus is how care scales.
5. What nohmi should do differently.
6. Where the idea breaks.

## 1. Inevitability is a property of the problem, not the pixels

In a [2003 interview with Icon](https://www.iconeye.com/back-issues/jonathan-ive-icon-004-july-august-2003),
Ive described the goal as reaching a point where “the solution seems inevitable.” Two decades
later, discussing devices at OpenAI, he said a design should feel as if there were no other
rational solution to the problem, according to [Fortune’s reporting](https://fortune.com/2025/10/07/legendary-apple-designer-jony-ive-wants-to-fix-our-relationships-with-technology-openai/).

The useful word here is *problem*. State it precisely enough and many attractive solutions
stop making sense. Removing ornament from the wrong solution still leaves the wrong solution.

An applied minimal style is easy to recognize in personal software: lots of white space, three
example rows, a soft gradient. It looks calm in a screenshot and falls apart with real data. A
real inbox has three thousand threads. A real budget has forty categories and a refund that
doesn't match its charge. Real simplicity survives that, because the structure was built for it.

**The nohmi version.** The December 7 target for Today starts with one question, "what needs me today, and is everything else fine?"
([Today decision 1](../pages/today.md#numbered-decisions)). Once the question was that sharp, the
timeline most daily dashboards keep by habit had no job, so it was cut from the target. What is
left (a one-line verdict, at most five "needs you" rows, up to three checklist items, the next
event, a count of what was handled, source coverage, and a ritual card only when one is due) is
not short because someone liked white space. It is short because the question only needs that
much.

## 2. Care is evidence about the parts you cannot see

At [Stripe Sessions in 2025](https://stripe.com/sessions/2025/a-conversation-with-sir-jony-ive),
Ive discussed the effort behind the way a cable was wrapped in an Apple box.
To paraphrase [Jim Nielsen’s notes on the conversation](https://blog.jim-nielsen.com/2025/notes-from-interview-with-jony-ive/),
the person unwrapping it might feel that someone had cared about their experience.
Nielsen writes, “A mark of how evolved we are as people is what
we do when no one sees.”

Strip away the sentiment and this is a claim about inference. People cannot inspect how a
product was made, so they judge it from the small parts they do touch. A well-wrapped cable is
evidence that the parts you didn't see were probably done well too. A sloppy one is evidence of
the opposite.

## 3. Why this matters more when software acts on your behalf

A cable that is badly wrapped costs you a few seconds. An agent that archives the wrong email,
miscategorizes a paycheck as a refund, or declines a meeting you wanted costs you something real,
and you might not find out for days.

nohmi's promise is that a person "can see what will happen before a consequential change, act
directly, and understand how to stop or recover automated work"
([foundations, principle 3](../foundations.md#experience-principles)). But no one reviews every
action. They spot-check. They open the "handled for you" count once, read two items, and decide
whether to keep delegating. Whatever they happen to look at is the cable in the box.

That gives Ive's two ideas a job beyond aesthetics:

- **Inevitability is predictability.** Before approving an action, the person can tell
  which records it affects, who else will see the result and whether it can be undone.
- **Care is auditability.** Each edge a person touches is a sample of how carefully the rest was
  built. "Calendar data is 2 hours old" instead of a vague warning
  ([voice rules](../foundations.md#voice-rules)) tells them nohmi is honest about what it does not
  know. In the December 7 Today design, "Last checked 6:10" replaces the verdict when a source is
  stale ([Today](../pages/today.md#briefing-decisions-december-7-2026)), which tells them "You're clear" can be
  believed when it appears.

Put the other way round: a careless empty state, a toast that says "Done" before the provider
confirmed, or an offer to undo a message already delivered does not just look bad. It teaches the person that
nohmi's other claims might be careless too, and a person who cannot trust the claims stops
delegating. At that point nohmi is a set of apps with extra steps.

## 4. Focus is how care scales

In [Fortune’s October 2025 account](https://fortune.com/2025/10/07/legendary-apple-designer-jony-ive-wants-to-fix-our-relationships-with-technology-openai/),
Ive describes having 15 to 20 promising product ideas and the difficulty of choosing among
them. As [Nielsen’s notes](https://blog.jim-nielsen.com/2025/notes-from-interview-with-jony-ive/) put it,
“breaking stuff and moving on quickly leaves us surrounded by carnage.”

A small product cannot give every feature Apple-level attention. It can have fewer features, so
each one gets it. That is why nohmi's rule to rethink each workspace from the ground up matters:
rethinking is mostly deciding what not to build. Every feature that survives costs a share of
care at every edge, in every theme, on every device, for people and agents alike.

## 5. What nohmi should do differently

### State the problem before drawing the screen

- Every new screen or workspace starts with one sentence in the form Today uses: the question the
  person brings to it. If the team cannot agree on the sentence, it is too early to design.
- Explore at least three genuinely different answers before picking one. Inevitability comes
  from having rejected the alternatives, not from never having considered them. Keep the rejected
  ones in the page specification with one line each on why they lost.
- Design against real data. Mail at three thousand threads, Finances at forty categories and a
  year of history, Tasks with two hundred open items ([principle 4](../principles.md#4-stay-close-to-the-material)).

### Run a care audit on every workspace

Check the moments a person is likely to remember when deciding whether to delegate again.

| Seam | What care looks like |
| --- | --- |
| First run | Real data or a clear path to it in one tap; never a page of placeholder cards. |
| Empty | Says what was checked and when; never claims "nothing" for a source that failed or is not connected. |
| Stale or failed | Names the age or the failure and offers one-tap repair. |
| After an action | For a discrete command, update one Sonner toast through completion. Offer Undo only while the change can be reversed ([feedback](../feedback.md)). "Done" only for a confirmed result. |
| After an agent change | Show the change, reason and available recovery where the person would act. Offer Undo only if it still works. |
| Long and odd content | Long titles, missing merchants, foreign currencies, all-day events across time zones. |
| Locked or glance surfaces | Counts only unless titles are opted in ([Today decision 13](../pages/today.md#numbered-decisions)). |
| Speed | A one-second decision takes one second, including load. |

### Make the trust ledger visible

[Today’s briefing design](../pages/today.md#briefing-decisions-december-7-2026) lets a person
expand “Handled for you.” I’d use each row to answer three questions. What changed? Why?
What can I do now?

The mobile Mail inbox illustrates the limit. After a confirmed Gmail archive, the app offers
Undo for ten seconds. It can restore the previous labels. The same action on iCloud moves
the message to another mailbox, and the app can’t move it back. In a mixed selection, only
the Gmail conversations qualify. A single “Undo all” would promise too much.

The same distinction should guide two decisions in Today.

- **Archive.** Show which rule moved the message. Offer Undo only for the items the app can
  restore, and say which ones. If restoration fails, keep the actual state visible.
- **Send.** Show the recipient and content before requesting approval. If the outcome is
  uncertain, check the existing send without sending again. A confirmed send is evidence of
  submission. It cannot establish delivery. Show the send record and offer to draft a correction.
  Removing a local copy cannot recall mail.

Apply the same limits to [people and agents](../principles.md#7-built-for-people-and-agents-alike).
[Undo is a permission](agents-in-the-loop.md) explores how reversibility affects delegation.

### Let the interface recede

- Keep workspace color in the icon and related identity marks
  ([foundations](../foundations.md#material-and-color)). Leave decorative gradients and
  shadows out of the content area.
- Use native controls, type and motion on iPhone and Mac. The person already knows how they
  behave, so they disappear and the content is what's left.

### Cut, then care

- Keep a written "not building" list per workspace beside its charter. A feature only leaves the
  list when someone can say which question it answers and who will own its seams.
- When a release is tight, drop a feature before dropping the care audit on the ones that ship.

## 6. Where the idea breaks

- **"Inevitable" can hide taste.** Anyone can call their preferred design inevitable. The guard
  is the stated question and the rejected alternatives: if you cannot show what was rejected and
  why, the claim is just preference.
- **Familiarity can mislead.** Foundations asks each workspace to start with a
  familiar instrument ([principle 8](../foundations.md#experience-principles)), and a familiar
  pattern often does feel inevitable. But nohmi's context (every workspace, memory and agents)
  can make a familiar answer obsolete, as the timeline cut from Today's December 7 design shows.
- **Care is not unlimited.** Nielsen wonders, while admitting it may be too cynical, whether the
  cable story is partly about the people who were paid for that care and the buyers who pay for the
  feeling of being cared for. A small team has to spend care in proportion to
  consequence, the same way nohmi spends attention ([foundations, "Earn attention"](../foundations.md#experience-principles)).
  An agent's change to money gets more than the color of a settings divider.
- **Care that cannot be seen still counts.** The observation in Nielsen’s notes about unseen work applies
  to nohmi's server code too: idempotent writes, honest pending states and recoverable failures
  are care that only shows up on the day something goes wrong. That is the day trust is decided.

## Sources

- [Icon’s interview with Jonathan Ive](https://www.iconeye.com/back-issues/jonathan-ive-icon-004-july-august-2003),
  July/August 2003, supplies the opening quotation.
- [Patrick Collison’s conversation with Jony Ive](https://stripe.com/sessions/2025/a-conversation-with-sir-jony-ive),
  Stripe Sessions 2025, is the event behind the cable story.
- [Jim Nielsen’s interview notes](https://blog.jim-nielsen.com/2025/notes-from-interview-with-jony-ive/)
  are the source for the cable paraphrase and the two quotations about unseen work and
  moving quickly. Those quotations reproduce Nielsen’s notes. They have not been checked
  against the recording.
- [Fortune’s coverage of Ive’s OpenAI appearance](https://fortune.com/2025/10/07/legendary-apple-designer-jony-ive-wants-to-fix-our-relationships-with-technology-openai/),
  October 7, 2025, is paraphrased in sections 1 and 4.
