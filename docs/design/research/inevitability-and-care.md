# Inevitability and care: what Jony Ive teaches a product that acts for you

- Status: Research essay, December 10, 2026
- Builds on: [principles, "The goal"](../principles.md#the-goal) and the
  [inevitability test](../principles.md#the-inevitability-test)
- Part of: [design research](README.md)

## Thesis

Jony Ive's two favorite words, **inevitable** and **care**, are usually read as taste: a clean
object, a nice box. For nohmi they are about something more practical. nohmi asks a person to
hand over their mail, money and time to software and agents they cannot watch every second. A
person decides whether to do that the same way they decide whether to trust a contractor: by
the evidence they can see. Inevitability means nothing surprises them. Care means the parts
they happen to check were done right. **In a product that acts for you, care is the trust
interface, and inevitability is what makes delegation feel safe.**

## Outline

1. Inevitability is a property of the problem, not the pixels.
2. Care is evidence about the parts you cannot see.
3. Why this matters more when software acts on your behalf.
4. Focus is how care scales.
5. What nohmi should do differently.
6. Where the idea breaks.

## 1. Inevitability is a property of the problem, not the pixels

Ive has described the goal of Apple's design work for more than twenty years in nearly the same
words. In 2003: "So much of what we try to do is get to a point where the solution seems
inevitable," and "that sense of inevitability in the solution is really hard to achieve"
([Icon magazine, via Wikiquote](https://en.wikiquote.org/wiki/Jonathan_Ive)). In 2025, describing
his work at OpenAI, a design "should seem obvious—as if there wasn't possibly another rational
solution to the problem" ([Fortune](https://fortune.com/2025/10/07/legendary-apple-designer-jony-ive-wants-to-fix-our-relationships-with-technology-openai/)).

The phrase that matters is *rational solution to the problem*. Inevitability is not a style you
apply at the end. It is what happens when the problem is stated so precisely that most answers
are obviously wrong. Ive makes the same distinction about simplicity: "There's an applied style
of being minimal and simple, and then there's real simplicity" (Wired, 2003), and "True
simplicity is derived from so much more than just the absence of clutter and ornamentation. It's
about bringing order to complexity" (iOS 7 film, 2013; both via
[Wikiquote](https://en.wikiquote.org/wiki/Jonathan_Ive)).

An applied minimal style is easy to recognize in personal software: lots of white space, three
example rows, a soft gradient. It looks calm in a screenshot and falls apart with real data. A
real inbox has three thousand threads. A real budget has forty categories and a refund that
doesn't match its charge. Real simplicity survives that, because the structure was built for it.

**The nohmi version.** Today's December 7 redesign, decided but not yet shipped, starts from one
question: "what needs me today, and is everything else fine?"
([Today decision 1](../pages/today.md#numbered-decisions)). Once the question was that sharp, the
timeline most daily dashboards keep by habit had no job, so it was cut from the target. What is
left (a one-line verdict, at most five "needs you" rows, up to three checklist items, the next
event, a count of what was handled, source coverage, and a ritual card only when one is due) is
not short because someone liked white space. It is short because the question only needs that
much.

## 2. Care is evidence about the parts you cannot see

Ive has a story he tells about the cable in an Apple box. Few people think about how a cable is
wrapped. He argues that they still notice: someone opens the box, takes out the cable and feels
that somebody cared about them (Stripe Sessions 2025; paraphrased from
[Jim Nielsen's notes](https://blog.jim-nielsen.com/2025/notes-from-interview-with-jony-ive/) and
the [session page](https://stripe.com/sessions/2025/a-conversation-with-sir-jony-ive)). In the
same conversation, as recorded in Nielsen's notes: "A mark of how evolved we are as people is what
we do when no one sees."
Years earlier, he put the negative version bluntly: "It's sad and frustrating that we are
surrounded by products that seem to testify to a complete lack of care" (Daily Telegraph, 2005,
via [Wikiquote](https://en.wikiquote.org/wiki/Jonathan_Ive); Wikiquote flags this citation as
needing a specific reference).

Strip away the sentiment and this is a claim about inference. People cannot inspect how a
product was made, so they judge it from the small parts they do touch. A well-wrapped cable is
evidence that the parts you didn't see were probably done well too. A sloppy one is evidence of
the opposite. "Testify" is the right word: products give evidence about their makers whether the
makers mean them to or not.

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

- **Inevitability is predictability.** If every decision card behaves the same way, every result
  confirms the same way and every agent change can be undone the same way, the person can
  predict what nohmi will do before it does it. A surprise, even a pleasant one, is a small breach
  of trust in a product you have handed your money to.
- **Care is auditability.** Each edge a person touches is a sample of how carefully the rest was
  built. "Calendar data is 2 hours old" instead of a vague warning
  ([voice rules](../foundations.md#voice-rules)) tells them nohmi is honest about what it does not
  know. In the December 7 Today design, "Last checked 6:10" replaces the verdict when a source is
  stale ([Today](../pages/today.md#briefing-decisions-december-7-2026)), which tells them "You're clear" can be
  believed when it appears.

Put the other way round: a careless empty state, a toast that says "Done" before the provider
confirmed, or an agent change with no Undo does not just look bad. It teaches the person that
nohmi's other claims might be careless too, and a person who cannot trust the claims stops
delegating. At that point nohmi is a set of apps with extra steps.

## 4. Focus is how care scales

Care is expensive, so it has to be spent somewhere. Ive's 2025 comments are mostly about where.
On his OpenAI work: "That momentum has led us to create 15 to 20 really compelling product ideas.
The challenge is to focus," and "It would be easy if you knew there are three good ones"
([Fortune](https://fortune.com/2025/10/07/legendary-apple-designer-jony-ive-wants-to-fix-our-relationships-with-technology-openai/)).
On the culture that produces careless products, he says, as recorded in Nielsen's notes, that
"breaking stuff and moving on quickly leaves us surrounded by carnage" ([Nielsen's notes](https://blog.jim-nielsen.com/2025/notes-from-interview-with-jony-ive/)),
and that "the ramifications and consequences of not caring and not being careful are truly
horrendous" ([Fortune](https://fortune.com/2025/10/07/legendary-apple-designer-jony-ive-wants-to-fix-our-relationships-with-technology-openai/)).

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

Before a workspace is called done, check each seam a person is likely to spot-check. These are
the cables in nohmi's box.

| Seam | What care looks like |
| --- | --- |
| First run | Real data or a clear path to it in one tap; never a page of placeholder cards. |
| Empty | Says what was checked and when; never claims "nothing" for a source that failed or is not connected. |
| Stale or failed | Names the age or the failure and offers one-tap repair. |
| After an action | One Sonner result with Undo where the change can be reversed ([feedback](../feedback.md)). "Done" only for a confirmed result. |
| After an agent change | What it changed, why, and Undo, in the same place the person would have made the change. |
| Long and odd content | Long titles, missing merchants, foreign currencies, all-day events across time zones. |
| Locked or glance surfaces | Counts only unless titles are opted in ([Today decision 13](../pages/today.md#numbered-decisions)). |
| Speed | A one-second decision takes one second, including load. |

### Make the trust ledger visible

- "Handled for you" should not be a vanity count. Today's design makes it expandable; expanding it
  should show each item, what nohmi did, and how to undo it. This is the place a delegating person checks most, so it gets the most care.
- Agents and people make the same changes through the same records, previews and Undo
  ([principle 7](../principles.md#7-built-for-people-and-agents-alike)). An agent action that
  cannot be shown in the person's own interface should not exist.

### Let the interface recede

- Workspace color stays in the workspace icon ([foundations](../foundations.md#material-and-color)).
  No decorative accents: no colored left edge on a card, no gradient behind a header, no shadow
  that does not mean "raised and actionable." Decoration is design the person can see, which is
  the wrong kind.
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
- **Inevitable is not the same as familiar.** Foundations asks each workspace to "begin with a
  familiar instrument" ([principle 8](../foundations.md#experience-principles)), and a familiar
  pattern often does feel inevitable. But nohmi's context (every workspace, memory and agents)
  can make a familiar answer obsolete, as the timeline cut from Today's December 7 design shows. Start from the familiar;
  don't stop there.
- **Care is not unlimited.** Nielsen wonders, while admitting it may be too cynical, whether the
  cable story is partly about the people who were paid for that care and the buyers who pay for the
  feeling of being cared for. A small team has to spend care in proportion to
  consequence, the same way nohmi spends attention ([foundations, "Earn attention"](../foundations.md#experience-principles)).
  An agent's change to money gets more than the color of a settings divider.
- **Care that cannot be seen still counts.** Ive's line about what we do when no one sees applies
  to nohmi's server code too: idempotent writes, honest pending states and recoverable failures
  are care that only shows up on the day something goes wrong. That is the day trust is decided.

## Sources

Quotes are as published in the sources below. Where a source is a secondary write-up or a
translation, the text says "paraphrased."

- Jony Ive quotations on simplicity, inevitability and care, with their original sources (Icon
  magazine 2003, Wired 2003, Daily Telegraph 2005, iOS 7 film 2013),
  [Wikiquote](https://en.wikiquote.org/wiki/Jonathan_Ive). Wikiquote marks some citations as
  needing a specific reference.
- "A conversation with Sir Jony Ive KBE," Patrick Collison, [Stripe Sessions 2025](https://stripe.com/sessions/2025/a-conversation-with-sir-jony-ive).
- Jim Nielsen, ["Notes From an Interview With Jony Ive"](https://blog.jim-nielsen.com/2025/notes-from-interview-with-jony-ive/),
  2025, his own notes from the Stripe Sessions conversation. Quotes taken from them are labeled in the
  text.
- Marco Quiroz-Gutierrez, ["Legendary Apple designer Jony Ive wants to fix our relationships with technology"](https://fortune.com/2025/10/07/legendary-apple-designer-jony-ive-wants-to-fix-our-relationships-with-technology-openai/),
  Fortune, October 7, 2025.
- [9to5Mac](https://9to5mac.com/2025/05/08/watch-jony-ive-talk-apple-legacy-lovefrom-philosophy-and-more/)
  and [MacRumors](https://www.macrumors.com/2025/05/09/jony-ive-reflects-on-culture-products-and-warning/)
  coverage of the Stripe Sessions conversation.
- [iMore, "Why Apple's designs are inevitable"](https://www.imore.com/jonathan-ive-apples-designs-inevitable-important)
  and Business Insider, ["Why Apple's design geniuses are obsessed with making 'inevitable' products"](https://www.businessinsider.in/retail/Why-Apples-design-geniuses-are-obsessed-with-making-inevitable-products/articleshow/46280591.cms).
- Further reading: Ian Parker, "The Shape of Things to Come," The New Yorker, February 2015, a long
  profile of Ive's studio ([summary at Longform](https://longform.org/posts/the-shape-of-things-to-come)).
