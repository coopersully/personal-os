# Calm technology and the end of checking

- Status: Research essay, December 10, 2026. Part of the nohmi design research series.
- Question: What do Mark Weiser, John Seely Brown and Amber Case's ideas about calm technology
  mean for nohmi's notifications, badges, widgets and the Today brief?
- Read with: [design principles](../principles.md), [brand kit](../brand-kit.md),
  [feedback](../feedback.md), [Today page](../pages/today.md),
  [rituals redo spec](../redesigns/rituals/spec.md)
- Authority: This essay argues for rules. It does not change product behavior. Where it proposes a
  rule, the canonical product and design docs win until the rule is adopted there.

## Thesis

Calm is not quiet. An app that never pings you but leaves you wondering is not calm, because it
sends you back to check. Every time a person opens Mail to see whether anything is there, or opens
the bank app to see whether a charge went through, they spend the center of their attention and
usually learn nothing.

**nohmi is calm when the person no longer has to check.** That takes two jobs done well at once:
interrupt rarely, and make the glance trustworthy enough that "you're clear" can be believed. The
second job is the harder one, and it is the one most "calm" products skip.

## 1. A string on the ceiling

In the early 1990s, in a hallway at Xerox PARC, an eight-foot piece of plastic string hung from a
small motor in the ceiling. The motor was wired to the office Ethernet. In Mark Weiser and John
Seely Brown's description, "each bit of information that goes past causes a tiny twitch of the
motor." A busy network made "a madly whirling string with a characteristic noise." A quiet one
caused "only a small twitch every few seconds."

The artist Natalie Jeremijenko built it. Weiser and Brown used it to open
[*Designing Calm Technology*](https://calmtech.com/papers/designing-calm-technology) (December
1995), because it did something no network dashboard did. Nobody had to look at it. People in
nearby offices simply knew whether the network was busy, the same way you know it is raining
without going to the window. When the string went still at an odd hour, someone noticed, walked
over, and found out why.

Compare it with the red badge on an app icon that says 47. The string told you the state of the
world without asking for anything. The badge asks for something every time you unlock your phone
and tells you almost nothing: 47 what, and do any of them matter?

## 2. What Weiser and Brown actually argued

Weiser had already written the famous line in
[*The Computer for the 21st Century*](https://courses.cs.washington.edu/courses/cse440/07au/readings_files/Weiser-Computer21stCentury-SciAm.pdf)
(Scientific American, September 1991): "The most profound technologies are those that disappear."
The calm technology paper is more precise, and the precision is what matters for nohmi.

- **Two zones of attention.** "We use 'periphery' to name what we are attuned to without attending
  to explicitly." The center is what you are working on. The periphery is everything you know
  without working on it: the engine note while driving, the weather, the string.
- **Calm uses both, and moves between them.** "Calm technology engages both the center and the
  periphery of our attention, and in fact moves back and forth between the two." The paper's
  test: "A calm technology will move easily from the periphery of our attention, to the center,
  and back."
- **The periphery is where trust comes from.** "The periphery is informing without
  overburdening." Weiser and Brown call the resulting sense of connection to the world
  "locatedness," and say it "is the fundamental gift that the periphery gives us."
- **The goal is a feeling of home.** "Technologies encalm as they empower our periphery," and
  "the result of calm technology is to put us at home, in a familiar place." A good tool "will
  offer, but not demand."

Two common misreadings follow from skipping the details:

1. **Calm does not mean invisible.** The string was in plain sight. What disappeared was the
   effort of reading it.
2. **Calm does not mean never interrupting.** The paper expects things to move to the center when
   they need to. The failure is something that sits in the center when it doesn't need to, or that
   never leaves.

## 3. Case's update for phones

Twenty years later, Amber Case turned the paper into working rules in
[*Calm Technology: Principles and Patterns for Non-Intrusive Design*](https://www.oreilly.com/library/view/-/9781491925874/)
(O'Reilly, 2015). Her eight principles, as listed at [calmtech.com](https://calmtech.com/):

1. Technology should require the smallest possible amount of attention.
2. Technology should inform and create calm.
3. Technology should make use of the periphery.
4. Technology should amplify the best of technology and the best of humanity.
5. Technology can communicate, but doesn't need to speak.
6. Technology should work even when it fails.
7. The right amount of technology is the minimum needed to solve the problem.
8. Technology should respect social norms.

Four of these bite hardest on nohmi:

- **Smallest possible attention (1).** Case: "we should strive to communicate information to the
  user without interrupting"
  ([O'Reilly excerpt, 2016](https://oreilly.com/content/principles-calm-technology-we-are-not-bad-at-technology-technology-is-bad-at-us)).
- **Communicate without speaking (5).** Her example is the kettle. "When the kettle shouts, all
  attention is drawn to the kettle's state." That is correct for a kettle, because the water is
  ready now and will not be ready later. Most of nohmi's news is not a kettle.
- **Work when it fails (6).** "The edge cases are where things go wrong." For nohmi the edge case
  that matters most is silence caused by a broken connection, which looks exactly like silence
  caused by nothing happening.
- **Minimum technology (7).** A count on the lock screen is often enough. A paragraph is often too
  much.

Case's work has since grown into the [Calm Tech Institute](https://calmtech.com/), which launched
in May 2024 and certifies products against these principles. That is a useful reminder that calm
is checkable, not a mood.

## 4. What the center costs

The center of attention is not free, and the cost is not only time. In
[*The Cost of Interrupted Work: More Speed and Stress*](https://interruptions.net/literature/Mark-CHI08.pdf)
(CHI 2008), Gloria Mark, Daniela Gudith and Ulrich Klocke found that "people compensate for
interruptions by working faster," "but this comes at a price: experiencing more stress, higher
frustration, time pressure and effort." Interrupted people did not do worse work. They paid for
it in how they felt.

Apple has turned the same idea into platform policy. The
[Human Interface Guidelines on managing notifications](https://developer.apple.com/design/human-interface-guidelines/managing-notifications)
define four interruption levels:

| Level | Apple's definition | Breaks through Focus |
| --- | --- | --- |
| Passive | "Information people can view at their leisure" | No |
| Active (default) | "Information people might appreciate knowing about when it arrives" | No |
| Time Sensitive | "Information that directly impacts the person and requires their immediate attention" | Yes |
| Critical | Urgent health and safety information; needs an entitlement | Yes, and the silent switch |

Two lines from that page read like a calm technology contract: "Build trust by accurately
representing the urgency of each notification," and use Time Sensitive only for "an event that's
happening now or will happen within an hour." iOS also lets people move every app into a
scheduled summary. An app that over-claims urgency loses its place in the center, and the person
is right to take it away.

## 5. The real noise is checking

Most writing about calm technology focuses on the interruption: the buzz, the banner, the badge.
Those are real costs. But for a product like nohmi, which holds a person's mail, money, calendar and
tasks, the larger cost is the one nobody sends. It is the person picking up the phone to check.

Checking is self-interruption. It has the full cost of an interruption (the switch, the stress Mark
measured) and usually returns nothing: no new mail that matters, no surprising charge, no change to
the day. People check because the alternative is worse. An open loop keeps circling until the
person trusts that something else is holding it, which is why the brand kit's first rule is "close
open loops."

So the question for every nohmi surface is not only "does this interrupt too much?" It is "does
this let the person stop checking?" A surface passes when a glance answers the question the person
would otherwise open four apps to answer: does anything need me, and is everything else fine?

That reframing explains three things that otherwise look like contradictions.

- **A quiet-day notification can be calm.** Today sends one morning notification even on days when
  nothing needs the person (Today decision 8). That looks like noise, but it is the dangling
  string going still: a single, predictable signal that says "checked, nothing here." Without it,
  silence is ambiguous. With it, the person can skip opening five apps before coffee.
- **"You're clear" has to be earned.** Today never counts an unconnected or failed source as clear,
  and shows when each source was last checked (Today decision 9). This is Case's principle 6
  applied to trust. A verdict built on stale data teaches the person that the verdict can't be
  believed, and then they go back to checking everything, which is the worst outcome.
- **Fewer surfaces can mean less calm.** A lock-screen widget showing "2" is more technology than
  no widget. It is also the thing that lets the person not open the app, so it removes attention
  from the day. Measure the attention spent, not the pixels shipped.

## 6. Three distances from the person

Weiser and Brown's two zones need one more split for a phone. nohmi puts every signal at one of
three distances, and each distance has one job.

### Center: a decision that can't wait

The center is a banner, a sound, a buzz, or a full-screen moment. It is reserved for a yes or no
whose answer changes the outcome before the person's next natural glance. A bill that will bounce
tomorrow qualifies. A newsletter does not. Neither does "your categories are 92% done."

When something reaches the center, it arrives as a decision, already narrowed and pre-filled, so
the person can answer and leave. Then it moves back. Weiser's "and back" is the half of the
sentence most apps forget: once the person answers, the notification is removed, the count drops,
and nothing lingers. nohmi's iPhone notification provider already clears notifications it owns when
they are no longer due, which is the right instinct.

### Near periphery: a glance that answers

The near periphery is everything the person can read without opening nohmi: the lock-screen
widget, the home-screen widget, the Mac menu bar count, a notification resting in Notification
Center, the morning brief. Its job is to answer "does anything need me?" in under a second.

This is where the dangling string lives, and it has the string's rules:

- **One number, the same everywhere.** The widget, the menu bar and the morning notification read
  the same glance payload (Today decision 17). If the widget says 2 and the app says 3, the
  periphery has lied once, and the person will check from now on.
- **A count of decisions, never of unread things.** "2" means two things need a yes or no. Unread
  mail, unseen transactions and new agent messages are not decisions. Counting them turns the
  periphery into a to-do list the person didn't write.
- **Zero is a normal, reachable state, and it looks good.** "You're clear" is the most important
  screen in nohmi. It must be as designed as the busy state, not an empty state.
- **Shape before words.** A count, a short verdict, one next event. The person should get the
  answer before reading a sentence.
- **Stale says stale.** When the glance is old or a source is broken, the periphery shows that
  plainly (the Mac menu bar's "–" is a good example). A broken string that looks still is the most
  dangerous thing nohmi can show.

### Far periphery: there when you look

The far periphery is everything inside the app that the person does not need unless they go
looking: what agents handled, history, rules, sources, settings. Its job is to be honest and
complete, so the near periphery can be short. Design principle 4 already covers it: glass, not a
black box, and depth one step away. This zone is what makes "handled for you" believable instead of
a magic trick.

## 7. Badges

A badge is the center pretending to be the periphery. It sits on the home screen permanently, it is
red, and it is the most common way apps manufacture checking. Apple gives badges no interruption
level because they don't interrupt; they nag.

nohmi's rule for badges follows from the thesis:

- A badge, where one exists, counts the same decisions as the glance payload. Nothing else.
- No app-icon badge for unread counts. nohmi's iPhone notification handler already sets
  `shouldSetBadge: false`; keep it that way unless the badge carries the decision count.
- In-app tab badges follow the same rule. A tab badge for unread agent messages (as the Finances
  Assistant tab has today) is worth an audit: if the message asks a question, it is a decision and
  belongs in the count; if it only reports, it belongs in the far periphery.
- A badge clears the moment the decision is made, in every place at once.

## 8. The Today brief as calm technology

Today is nohmi's dangling string. Its first decision is the question from section 5: "what
needs me today, and is everything else fine?" Its decided shape already follows the
paper closely:

- **The verdict comes first.** "2 things need you" or "You're clear," then needs you, coming up,
  handled for you (Today decision 3). This is the periphery answering before the center is asked.
- **The center is capped.** At most five needs-you items across all workspaces (Today decision 3)
  and three checklist items (Today decision 4). A brief with eleven asks is a second inbox.
- **Rituals rest instead of taking over.** Rituals became resting cards, and the full-screen
  takeover and streak warnings were removed (Today decision 6 and the rituals redo spec). That is a
  thing being allowed to stay in the periphery until the person brings it to the center.
- **The morning notification is the one scheduled visit to the center.** Cooper decided it should
  behave like an alarm and come through quiet hours, and that turning notifications off still stops
  it. That fits the paper: the person chose this signal, it happens once, it is predictable, and it
  ends checking for the morning. It should never grow into a second or third daily summary.

What Today should guard against next:

- **Brief inflation.** Each workspace will want a line in the brief. Every line has to answer
  "would the person have checked for this?" If not, it goes to the far periphery.
- **Explaining instead of showing.** "Here's your day" headers and agent narration push the verdict
  down. The verdict is the first thing on the screen.
- **Hidden uncertainty.** "You're clear" with one source failed is worse than "1 source needs a
  look."

## 9. Rules for nohmi

These are proposed rules. Adopt them by moving them into [principles](../principles.md) and
[feedback](../feedback.md).

1. **End checking.** Every surface must answer "does anything need me, and is everything else
   fine?" fast enough that the person doesn't open another app to find out.
2. **Three distances.** Every signal is assigned to the center (a decision that can't wait), the
   near periphery (a glance that answers) or the far periphery (there when you look). A design
   that can't say which is not done.
3. **The center is for decisions only.** A push, sound or banner carries one yes or no whose answer
   changes the outcome before the next natural glance. Reports, summaries and "FYI" never reach the
   center.
4. **Pick the lowest honest interruption level.** iOS Passive for anything that can wait for the
   brief, Active for decisions, Time Sensitive only for something happening within the hour, never
   Critical. Marketing and nudges never send.
5. **Then move it back.** When a decision is made anywhere, its notification is removed, its count
   drops and its badge clears on every device.
6. **One count, everywhere.** Widgets, menu bar, notification and badge read one glance payload
   and show the same number. The number counts decisions, never unread items.
7. **Zero is designed.** "You're clear" is a first-class screen, not an empty state.
8. **Silence must be earned.** A source that is unconnected, failing or stale is never counted as
   clear, and the periphery says so in a few words.
9. **One scheduled visit a day.** The morning brief is the only scheduled notification in the
   default setup. Any other recurring message has to replace something, not add to it.
10. **Say it once.** An item is notified once. It becomes eligible again only when the action or the
    consequence changes, as master design §6.9 already requires for texting. Push follows the same
    rule.
11. **Shape before words.** A periphery surface shows a count, a verdict or a time before it shows a
    sentence. If the sentence can go, it goes.
12. **No manufactured urgency.** No red for things that are not consequential, no streak guilt, no
    countdowns the facts don't support. This restates design principle 6 for the periphery.

## 10. The calm test

Run this on any notification, badge, widget or brief line.

1. Would the person have checked for this if nohmi didn't show it?
2. Which distance is it at, and is that the lowest one that works?
3. If it reaches the center, is it a yes or no with the answer pre-filled?
4. Does it leave the center as soon as it's answered?
5. Is the count the same here as on every other surface?
6. If the source behind it broke, would this surface say so?
7. Could a glance replace reading it?

## Sources

- Mark Weiser and John Seely Brown,
  [*Designing Calm Technology*](https://calmtech.com/papers/designing-calm-technology), Xerox
  PARC, December 21, 1995. Quotes on center and periphery, locatedness, the Dangling String,
  "informing without overburdening," "encalm," and "offer, but not demand."
- Mark Weiser,
  [*The Computer for the 21st Century*](https://courses.cs.washington.edu/courses/cse440/07au/readings_files/Weiser-Computer21stCentury-SciAm.pdf),
  Scientific American 265(3), September 1991.
- Amber Case,
  [*Calm Technology: Principles and Patterns for Non-Intrusive Design*](https://www.oreilly.com/library/view/-/9781491925874/),
  O'Reilly, 2015; the eight principles at [calmtech.com](https://calmtech.com/); and the
  [O'Reilly excerpt](https://oreilly.com/content/principles-calm-technology-we-are-not-bad-at-technology-technology-is-bad-at-us)
  "We are not bad at technology, technology is bad at us" (March 2016).
- Gloria Mark, Daniela Gudith and Ulrich Klocke,
  [*The Cost of Interrupted Work: More Speed and Stress*](https://interruptions.net/literature/Mark-CHI08.pdf),
  CHI 2008.
- Apple,
  [Human Interface Guidelines: Managing notifications](https://developer.apple.com/design/human-interface-guidelines/managing-notifications),
  interruption levels, Focus and scheduled summary.
- nohmi: [Today decisions](../pages/today.md#numbered-decisions) 1, 3, 4, 6, 8, 9 and 17
  (Cooper, December 7, 2026); the [rituals redo spec](../redesigns/rituals/spec.md);
  [master design](../../product/master-design.md) §6.9 on quiet hours and one-time notification;
  and `apps/mobile/src/features/notifications/provider.ios.tsx`.
