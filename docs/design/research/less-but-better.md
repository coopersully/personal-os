# Less, but better: Dieter Rams for a product with no object

- Status: Research essay, December 10, 2026. Essay 3 of the design research series.
- Audience: Anyone, person or agent, who designs or reviews a nohmi workspace or feature
- Read with: [design principles](../principles.md), [brand kit](../brand-kit.md),
  [foundations](../foundations.md), and the shared redesign rules in
  [redesigns](../redesigns/)
- Claim boundary: this essay proposes rules. Screens named here are the ones the redesign specs
  describe; some are still on unmerged branches. The [implementation log](../../product/implementation-log.md)
  says what has shipped.

## The thesis

Dieter Rams wrote his ten principles for things you could pick up: a radio, a razor, a shelf.
nohmi has no object. What it puts into a person's life is asks: a notification, a badge, a
decision, a sentence that wants to be read.

So in nohmi, **"less, but better" is counted in asks, not pixels.** Less means fewer things
that want the person's attention. Better means each remaining ask is so well prepared that the
answer is one tap. Read that way, every one of the ten principles becomes a test you can run
against a real screen, and each section below ends with one.

A minimal look is not the goal. A screen with three thin gray lines that still asks the person
to sort forty transactions has failed Rams. A screen with one bold card that clears the whole
pile with a yes has passed him.

## Who Rams was, and why nohmi should care

Rams joined Braun in 1955 and ran its design department from about 1961 until he retired in
1997. In 1959 he began working with Niels Vitsœ, and the 606 Universal Shelving System followed
in 1960. Vitsœ still makes it, and a shelf bought in 1960 takes parts made today.

His work runs straight into the phone in your pocket. The iOS calculator borrowed from the Braun
ET 66 (1987). The first iPod looks a great deal like the Braun T3 pocket radio (1958). Jony Ive
wrote the foreword to Sophie Lovell's book on Rams and sent him an early iPhone with a letter
thanking him "for the inspiration that my work was to him" (Rams to Die Zeit, 2010). In Gary
Hustwit's *Objectified* (2009), Rams named Apple as one of the few companies designing by his
principles. nohmi's brand chose "the phone's own type and gestures" over a custom look. That
platform is, in part, Rams's.

The principles came out of a question Rams asked himself in the late 1970s, faced with what
Vitsœ's account calls "an impenetrable confusion of forms, colours and noises": is my design
good design? A few years earlier, in a 1976 speech in New York, he had described the problem
nohmi exists to solve:

> "The majority of products that we encounter in our day-to-day lives scream for attention."

He was talking about furniture and appliances. Half a century later, the things that scream are
on a lock screen. In the same speech he said that good design means "as little design as
possible," and drew the line nohmi should keep drawing:

> "To use design to impress, to polish things up, to make them chic, is no design at all. This
> is packaging."

## The ten principles, translated

Each section gives Rams's words (from [Vitsœ's page](https://www.vitsoe.com/gb/about/good-design)),
what the principle meant for a Braun object, what it means for nohmi, the nohmi screen or rule
it maps to, and a test.

### 1. Good design is innovative

> "Innovative design always develops in tandem with innovative technology, and can never be an
> end in itself."

**Then.** The transistor let a radio shrink to the size of a hand. The T3 exists because the
technology allowed it, not because small was fashionable.

**Now.** Language models are nohmi's transistor. The new thing they allow is not a chat box; it
is software that can do the narrowing. Forty uncategorized charges become one card: "File these
12 under **Groceries**?" The innovation is that the person no longer chooses among options. A
sparkle icon, an "AI" label or a chat bubble on every page is innovation as an end in itself.

**In nohmi.** The [decision card](../redesigns/): the record, the question with the suggested
answer already inside it, No and Yes.

**Test.** Name the decision the model removed from the person. If there isn't one, the model is
ornament.

### 2. Good design makes a product useful

> "A product is bought to be used." Good design "emphasises the usefulness of a product whilst
> disregarding anything that could possibly detract from it."

**Then.** A Braun razor had one switch because a razor has one job.

**Now.** nohmi's feature filter is the same idea in question form: what does the person
actually want to know, and how much effort will they spend to find out? Each workspace page
starts with the one answer to that question, in large type.

**In nohmi.** The first line of every page in the shared page anatomy: "$1,240 left after
bills." Widgets, the menu bar and Siri read the same sentence.

**Test.** Delete the element. Would the person miss it this week? If not, it was detracting.

### 3. Good design is aesthetic

> "Only well-executed objects can be beautiful."

**Then.** Beauty at Braun came from tolerances: a dial that turns with the right resistance, a
seam that lines up.

**Now.** In software, execution is behavior. A decision that takes one second to make should take
one second including load. A checked task gets a small haptic and sound, and the list visibly
clears. The card and chat field join with corners that animate over about 220 ms instead of
jumping. None of this is decoration; it is the dial turning well.

**In nohmi.** The completion feel (brand kit, "End well") and the dock join in the shared
redesign rules.

**Test.** Record the interaction in slow motion. Is anything ugly because it is late, jumpy or
half-finished? Fix that before adding anything pretty.

### 4. Good design makes a product understandable

> "It clarifies the product's structure."

**Then.** The SK 4 radio-phonograph (Rams with Hans Gugelot, 1956) put a clear lid over the
turntable. People called it "Snow White's coffin." You could see the mechanism, so you
understood the machine.

**Now.** An agent is a mechanism. Ryo Lu's "glass, not a black box" is the SK 4 lid for
software: show what the agent did, from which run, with undo next to the result. And every page
has the same structure, so a person who learns Finances already knows Mail: the answer, a ritual
if one is due, needs you, next, then the rest.

**In nohmi.** Shared page anatomy; "who did what" on every agent result (brand kit, "The person
stays the author").

**Test.** Can a first-time user say what the page is for in one sentence, and point to what the
agent changed?

### 5. Good design is unobtrusive

> Products "are tools. … Their design should therefore be both neutral and restrained, to leave
> room for the user's self-expression."

**Then.** Braun devices were gray, white and black so that the room, and the person, were the
color.

**Now.** In nohmi, the person's life is the color: their merchants, their meetings, their
people. The chrome stays monochrome ink, the type is the platform's own, and color marks which
workspace something belongs to, nothing more. One voice per workspace ("Finances"), not a cast
of characters. Settings follow the system's light or dark instead of offering a theme picker.

**In nohmi.** Native calm (brand kit). The workspace status line in the switcher and sidebar:
"5 overdue · 10 due," in plain text, not badges.

**Test.** Screenshot the page and remove the person's data. If what remains still draws the eye,
the tool is competing with its user.

### 6. Good design is honest

> "It does not attempt to manipulate the consumer with promises that cannot be kept."

**Then.** A Braun product did not pretend to be wood or chrome. A material was what it was.

**Now.** nohmi's most tempting lie is a calm screen. "Nothing needs you" over a bank sync that
failed yesterday is a promise that will be broken at the worst moment. So honesty here means:
never say all clear without proof, say in one line when a source is stale and what it affects,
and never promise an undo that can't happen (sent mail can't be unsent, so the copy doesn't say
it can). It also means no hooks: no streak warnings, no red badges for things that aren't asks,
no notification whose only job is to bring someone back.

**In nohmi.** Brand kit psychology rules 4 ("Never say all clear without proof") and 7 ("No
hooks"); a failed source is one line where its content would be, with Retry.

**Test.** Unplug the data source. Does the page still look calm? Then it is lying.

### 7. Good design is long-lasting

> "It avoids being fashionable and therefore never appears antiquated."

**Then.** The 606 shelf is a system of standard parts. People add to it for decades, move it
between homes, and never replace it.

**Now.** nohmi should be built like the 606, not like a season's furniture. Concepts are the
standard parts: one decision card for every workspace, one decision preview, one floating chat
button. A new workspace adds shelves, not a new system. And the look belongs to the platform:
nohmi uses the system face and the system's own glass, so when iOS changes, nohmi ages with it
instead of against it. What lasts longest is the data, which stays the person's and can leave
with them.

**In nohmi.** "Design concepts, not buttons" (principles rule 4); "The phone's own type and
gestures over a custom look" (brand kit).

**Test.** Imagine the next iOS redesign. Which parts of the screen would suddenly look old? Each
one is a part nohmi invented that the platform should have owned.

### 8. Good design is thorough down to the last detail

> "Nothing must be arbitrary or left to chance. Care and accuracy in the design process show
> respect towards the user."

**Then.** Rams's team designed the back of the radio and the underside of the shaver.

**Now.** The back of a nohmi screen is its states: empty, loading, stale, failed, and three
thousand items instead of three. A mock with three tidy rows proves nothing. Thoroughness is
also accessibility: under Reduce Motion the decision glint stays as a still border; the decision
preview is one button to a screen reader, not a pile of hidden controls.

**In nohmi.** "Design against the real thing" (principles rule 4); empty is a quiet line, never
a nested card or a dashed box (shared rules).

**Test.** List every state the page can be in. Is each one designed, or did it happen?

### 9. Good design is environmentally friendly

> "It conserves resources and minimises physical and visual pollution throughout the lifecycle
> of the product."

**Then.** Products that last, use less material, and don't clutter the landscape. In 1976 Rams
asked for "absolutely avoiding waste."

**Now.** nohmi's scarcest resource is the person's attention, and its pollution is
interruption. Every badge, count, sound and push spends some. Calm lives at the edge: the answer
goes on the lock screen, the widget or the Live Activity, so the person often never needs to
open the app. Upkeep agents run on a schedule and come back with one stack, not a drip of pings.

**In nohmi.** "Earn attention" (foundations); "Calm lives at the edge" (brand kit).

**Test.** Count the interruptions this feature can cause in a week. Would the person pay that
many moments for what it gives them?

### 10. Good design is as little design as possible

> "Less, but better – because it concentrates on the essential aspects, and the products are not
> burdened with non-essentials."

**Then.** The ET 66 calculator: numbers, four operations, one accent color for the equals key.

**Now.** This is the thesis in one rule. However many decisions wait, the page shows one: the top
card, with the edges of up to two more peeking beneath it and "1 of 3" beside the heading.
Decisions stack, never list. When nothing waits, the page says so and stops.

**In nohmi.** "Decisions stack, never list" (Cooper, December 8); the quiet state.

**Test.** Count the asks on the screen. Is it one? If it's more, what work did nohmi skip that
would have made it one?

## Where nohmi is not yet Rams

Rams's principles also cut against a few things nohmi has chosen. Naming them keeps the choices
honest.

- **The glint moves all the time.** Motion is the most expensive signal a screen can send, and
  the decision glint never stops. It earns that only because a decision is the one thing nohmi
  truly needs from the person. The rule that follows: the glint belongs to decisions and to
  nothing else, it keeps its slow seven-second lap, and nothing else on the page may move at
  rest.
- **Chat is a blank field.** A text box shows no structure; the person has to know what to ask.
  That fails principle 4 on its own. The redesign already answers it by docking the decision
  card above the field, so chat always opens on a concrete thing. Chat should never open empty
  when there is something to show.
- **Counts can become badges.** "5 overdue" is honest. A red circle with a 5 on it is a hook.
  Status lines must stay text, and a count appears only where it reflects a real ask.

## Rules for nohmi

Use these when proposing or reviewing a screen. Each comes from one principle above.

1. **Count asks, not pixels.** A design review starts by counting what the screen asks of the
   person. Fewer asks beats fewer elements. (10)
2. **One ask at a time.** Decisions show as a stack with one card on top. Never a list. (10)
3. **The model must remove a decision.** Any feature that uses a model names the choice it takes
   off the person. No "AI" labels, sparkles or chat-only surfaces. (1)
4. **Every page opens with its answer.** One sentence with the number that matters. Everything
   else is beneath it. (2)
5. **Beauty is execution.** Fix lag, jumps and unfinished states before adding visual polish.
   Motion confirms an action; it never decorates waiting. (3)
6. **Show the mechanism.** Every agent result names who did it and has undo beside it. (4)
7. **The person's data is the color.** Chrome stays monochrome; workspace color marks belonging
   only; never a decorative stripe on a card's left edge. (5)
8. **No calm without proof.** A stale or failed source is stated in one line where its content
   would be. Copy never promises an undo that can't happen. (6)
9. **Borrow the platform's look.** System type, system light and dark, system glass. Anything
   nohmi invents for looks has to justify why the platform's version wasn't enough. (7)
10. **Build parts, not pages.** Solve a new case with an existing concept (decision card, preview,
    ritual) before inventing a component. (7)
11. **Design every state.** Empty, loading, stale, failed, huge, Reduce Motion and screen reader
    are part of the design, not follow-up. (8)
12. **Interruptions have a budget.** A feature states how often it can interrupt and why each one
    is worth it. No notification exists to bring someone back. (9)
13. **Only decisions move.** The glint is reserved for decisions; nothing else animates at rest.
    (5, 9)

## Sources

- Dieter Rams, "Ten principles for good design," [Vitsœ](https://www.vitsoe.com/gb/about/good-design).
  All principle quotations come from this page.
- Dieter Rams, speech in New York, 1976, ["Design by Vitsœ"](https://www.vitsoe.com/design-by-vitsoe)
  ([PDF](https://www.vitsoe.com/files/assets/1000/17/VITSOE_Dieter_Rams_speech.pdf)).
- Vitsœ, ["Dieter Rams and Vitsœ"](https://www.vitsoe.com/us/about/dieter-rams), on the 606
  system and the origin of the principles.
- [Dieter Rams, Wikipedia](https://en.wikipedia.org/wiki/Dieter_Rams): Braun dates, ET 66, T3,
  SK 4, *Objectified*, and the 2010 Die Zeit interview about Ive's letter.
- Sophie Lovell, *Dieter Rams: As Little Design as Possible* (Phaidon, 2011), foreword by Jony
  Ive; summarized by [The Marginalian](https://www.themarginalian.org/2011/06/10/as-little-design-as-possible-the-work-of-dieter-rams/).
- Dieter Rams, *Less but Better* (*Weniger, aber besser*, 1995), the book-length statement of
  the philosophy.
- Gary Hustwit, *Objectified* (2009) and *Rams* (2018), documentaries.
- Ryo Lu, "Closer to the material," as cited in [design principles](../principles.md).
