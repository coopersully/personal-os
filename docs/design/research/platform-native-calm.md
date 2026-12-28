# Platform-native calm: the frame is Apple's, the picture is ours

- Status: Research essay, December 10, 2026. Proposes rules; it does not change shipped behavior.
- Series: nohmi design research, essay 8 of 9 (see the series index in this folder)
- Audience: Anyone, person or agent, who designs or reviews a nohmi screen, widget or flow on
  iPhone, Mac or the web
- Read with: [design principles](../principles.md), [brand kit](../brand-kit.md),
  [foundations](../foundations.md), [mobile frontend standards](../mobile-frontend.md)

## Thesis

**nohmi should spend its originality only where nohmi is original.** The person already knows how
their phone works. Every control that behaves exactly like the phone costs them nothing to learn;
every control we reinvent costs them attention every time they use it. So the frame (navigation,
controls, type, materials, sheets, menus, gestures, haptics, light and dark) comes from the
platform, untouched. Our design effort goes into the picture inside the frame: the verdict, the
decision stack, the record. That is the part only nohmi can make, and it is the part people came
for.

Calm, on this reading, is not a look we paint on. It is the absence of things to learn.

## The thing you only notice when it's wrong

Swipe from the left edge of almost any iPhone app and the page slides back with your thumb. Tap the
current tab and the list scrolls to the top. Pull down on a sheet and it follows your finger, then
lets go. Nobody thinks about any of this. That is the point.

Now picture a tab bar that is almost native: the blur is a little too even, the selection pill
lands a frame late, dragging between tabs doesn't work, and the labels are a point too small. No
one can say what's wrong, but everyone feels it. The app now asks for a sliver of attention every
time it's used, just to confirm it's still behaving. This is why nohmi's
[mobile standards](../mobile-frontend.md#platform-and-shared-product) already say "use Apple's
actual native tab bar... Do not recreate it with a blurred custom bar." This essay argues that the
rule isn't a one-off about tab bars. It is the whole strategy.

## What Apple has said, three times

Apple's interface guidance has been restated three times in thirteen years, and each version
points the same way.

**2013: deference, clarity, depth.** iOS 7 removed the stitched leather and felt. The iOS 7 Human
Interface Guidelines named three themes, the first of which was "Deference. The UI helps users
understand and interact with the content, but never competes with it"
([iOS 7 HIG, archived copy](https://www.evl.uic.edu/datsoupi/420_14/docs/MobileHIG.pdf)). Jony Ive
introduced it with the line nohmi's principles already lean on: "True simplicity is derived from
so much more than just the absence of clutter and ornamentation. It's about bringing order to
complexity" ([TechCrunch, June 2013](https://techcrunch.com/2013/06/11/jony-ives-debutes-ios-7-bringing-order-to-complexity/amp/)).

**2025: hierarchy, harmony, consistency.** Liquid Glass was Apple's broadest design update since
then. Alan Dye described controls that "act as a distinct functional layer that sits above apps,"
that "give way to content," and that "fit perfectly concentric with the rounded corners of modern
hardware," "establishing greater harmony between hardware, software, and content"
([Apple Newsroom, June 2025](https://www.apple.com/uk/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design)).
The WWDC session "Get to know the new design system" broke that into three words
([WWDC25 session 356](https://developer.apple.com/videos/play/wwdc2025/356/)):

- **Hierarchy:** "Instead of relying on decoration, hierarchy should be expressed through layout
  and grouping."
- **Harmony:** "Think of it like playing in the same music key: your interface elements should
  complement the system's rhythm and tone, not clash with it."
- **Consistency:** "Components should always support the same set of core interactions," and
  "use the same symbols across devices to preserve meaning and build familiarity through
  repetition."

**2026: purpose first.** In June 2026 the HIG reintroduced a set of eight design principles:
purpose, agency, responsibility, familiarity, flexibility, simplicity, craft and delight
([HIG: Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles);
[WWDC26 session 250, "Principles of great design"](https://developer.apple.com/videos/play/wwdc2026/250/)).
Three lines from it could have been written about nohmi:

- "Simplicity isn't minimalism. Aim for a focused, useful experience that keeps the important
  things close by and lets the others fall away."
- "Things that look the same should behave the same." (the WWDC26 talk, on familiarity)
- "The way to make a design delightful isn't by adding confetti or tacking on extra flourishes at
  the end of your process." (the WWDC26 talk, on delight)

The common thread across all three: the interface serves the content, belongs to the device, and
behaves the same everywhere. None of these is a style. All three are ways of asking less of the
person.

## Why native is the calm choice

**People spend most of their time in other apps.** Jakob's Law was written about websites, but it
holds on a phone: "Users spend most of their time on other sites," so they "prefer your site to
work the same way as all the other sites they already know"
([Laws of UX](https://lawsofux.com/jakobs-law/)). A person spends minutes a day in nohmi and hours
in Messages, Safari and Mail. Every gesture we share with those apps is one they
have practiced a thousand times. Every gesture we invent is one they practice only with us.

**Calm technology means feeling at home.** Weiser and Brown's 1995 paper, which the brand kit
already cites for "calm lives at the edge," opens with "Information technology is more often the
enemy of calm." Their answer is technology that "engages both the center and the periphery of our
attention" and can "put us at home, in a familiar place"
([Designing Calm Technology](https://calmtech.com/papers/designing-calm-technology)). Amber Case's
later principles put the budget plainly: "Technology should require the smallest possible amount
of attention" and "The right amount of technology is the minimum needed to solve the problem"
([O'Reilly](https://oreilly.com/content/principles-calm-technology-we-are-not-bad-at-technology-technology-is-bad-at-us)).
A familiar control is the cheapest kind of familiar place.

**Native carries the person's settings.** System text styles get Dynamic Type and Bold Text for
free; custom fonts must "implement the same behaviors" by hand
([HIG: Typography](https://developer.apple.com/design/human-interface-guidelines/typography)).
System materials respect Reduce Transparency and Increase Contrast. A person who set their phone
to large text, dark mode and reduced motion has already told us how they want to be treated. A
native control honors that without our asking. A custom one forgets it until someone files a bug.

**Native gets better without us.** When iOS 26 shipped, "standard components from SwiftUI, UIKit,
and AppKit... pick up the appearance and behavior of this material automatically"
([Apple: Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/liquid-glass)).
Apps built from real system controls looked current on day one. Apps with hand-rolled chrome
looked a year old overnight and needed a redesign to catch up. Native is the only design choice
that improves while we sleep.

**Native is honest.** The HIG's materials page warns against overusing glass on custom controls
because "Liquid Glass seeks to bring attention to the underlying content"
([HIG: Materials](https://developer.apple.com/design/human-interface-guidelines/materials)). The
same instinct is nohmi's brand: "The product earns trust by being quiet and exact"
([brand kit](../brand-kit.md#the-direction-calm-in-the-product-warm-on-the-page)). Chrome that
draws attention to itself is spending trust nohmi hasn't earned yet.

## The frame and the picture

Here is the split, stated as plainly as possible.

| The frame: take it from the platform | The picture: this is nohmi's job |
| --- | --- |
| Tab bar, navigation stack, back gesture, sheets, menus, pickers, search field | What the person sees first in each workspace: the verdict ("Nothing needs you") |
| System type, Dynamic Type, text styles | The decision stack: one card, one yes or no, answer filled in |
| Liquid Glass for controls, standard materials beneath | The record: a charge, an email, an event, shown with its real data |
| Light and dark from the system, haptic patterns from the system | Undo, and the account of what was handled |
| Widget sizes and rendering modes, Siri and Shortcuts phrasing | Which one thing the glance shows, and in which words |

When a design review gets stuck, ask which column the thing under discussion is in. If it's in the
frame, the answer is "do what the platform does," and the discussion is over. If it's in the
picture, that's where the hours should go.

## Hierarchy, harmony and consistency, for nohmi

Apple's three 2025 words are useful because each one turns into checks we can run on a screen.

### Hierarchy: two layers, and the content layer is ours

Liquid Glass is "a distinct functional layer for controls and navigation elements... that floats
above the content layer," and the HIG is blunt: "Don't use Liquid Glass in the content layer"
([HIG: Materials](https://developer.apple.com/design/human-interface-guidelines/materials)).

For nohmi, that means:

- Glass belongs to the tab bar, the search capsule, the floating Save and the workspace selector.
  It never belongs to a decision card, a transaction row or the Today verdict.
- The content layer is flat, on `canvas` and `surface`, exactly as
  [foundations](../foundations.md#material-and-color) already says. Hierarchy there comes from
  "layout and grouping," not decoration. This is the same reason nohmi bans decorative left-edge
  accent bars on cards: a colored edge is decoration standing in for structure.
- One primary action per view, in ink. Apple's version is a tinted Done; ours is the ink Yes on the
  top card of the stack. Two equally loud buttons is a hierarchy that hasn't been decided yet.
- The most important content gets the top of the screen. On Today that's the sentence that says
  whether anything needs you, not a greeting.

### Harmony: in the device's key

Harmony is the quiet one. It is mostly things a person would never name but would feel if they
were missing.

- **Shape.** Apple's controls are concentric with the hardware's corners: an inner radius equals
  the outer radius minus the padding (WWDC25 session 356). Nested nohmi surfaces should follow the
  same arithmetic instead of using one radius everywhere. A 16-point card inside a sheet with 12
  points of padding sits inside a 28-point curve, not a 16-point one.
- **Light.** The app follows the system's light or dark setting. nohmi already decided this
  ("Following the system's light or dark" over "A theme picker," [brand kit](../brand-kit.md#opinions)). Harmony
  is why that decision is right: a person's whole phone changes at sunset, and nohmi should change
  with it.
- **Type.** System face on native, at system text styles, scaling with Dynamic Type. The brand kit
  already puts the platform face on iOS; harmony adds the requirement that every nohmi label still
  reads, and still fits, at the largest accessibility size.
- **Touch.** Haptics follow Apple's patterns: a selection tick when the workspace selector crosses
  a workspace, a success tap when a card lands. They never fire for decoration.
- **The edges of the system.** Widgets are where harmony is most tested, because the system takes
  over the rendering. In the tinted and clear Home Screen appearances, the system "desaturates the
  widget and its content," and on the Lock Screen the vibrant mode desaturates everything
  ([HIG: Widgets](https://developer.apple.com/design/human-interface-guidelines/widgets)). So a
  nohmi widget cannot rely on Finances green or Mail rose to say anything. The words have to carry
  it. This is the strongest argument for foundations' existing rule that the workspace label is
  required and color is only supplemental.

### Consistency: one concept, one behavior, everywhere

"Things that look the same should behave the same" is easy to agree with and easy to break across
four workspaces and three devices.

- **One decision, one gesture.** A decision card swipes right for yes and left for skip in Mail,
  Finances, Tasks and Calendar. Where swiping isn't possible, as in a Mac widget, the same No and
  Yes buttons sit in the same order. If one workspace needs a
  different gesture, the card concept is wrong, not the gesture.
- **One glyph, one meaning.** Archive is the same glyph on the Mail page, in the swipe, in the menu
  and in the Mac widget. This is already in [mobile standards](../mobile-frontend.md#glass-contrast-and-action-consistency):
  "Reuse the exact Trash/Archive glyphs from their destination pages."
- **One undo.** Every reversible action offers the same undo in the same place for the same time.
  A person should never have to wonder whether this one can be taken back.
- **One phrasing across surfaces.** If the widget says "3 charges need a category," the app, the
  notification and Siri say the same words. Consistency includes language.

## Where nohmi departs, and the rule for departing

Native-first is not native-only. nohmi already departs from the platform in a few places, and
should. The question is how to tell a good departure from a costly one.

**The rule:** depart only where the departure *is* the product, and build the departure out of
native parts.

Three departures, checked against it:

1. **The vertical workspace selector.** Apple has no vertical tab bar. nohmi has five workspaces
   that are really five small apps, and switching between them is the product's core move. So the
   departure is the product. It passes, and the [mobile standards](../mobile-frontend.md#platform-and-shared-product)
   already build it the right way: native glass, native haptic selection, no "fake glass shaders or
   custom tab indicator physics."
2. **The decision stack.** iOS has no built-in "one yes or no at a time" control. The stack is
   nohmi's central idea (make every decision a boolean), so it passes. Inside it, every piece is
   native: system type, a standard sheet for detail, system haptics on commit, Dynamic Type in
   the card.
3. **reicon instead of SF Symbols.** This is the honest tension. SF Symbols scale with Dynamic Type
   and match the system font's weights automatically
   ([HIG: Typography](https://developer.apple.com/design/human-interface-guidelines/typography)).
   reicon gives nohmi one icon language across iPhone, Mac and the web, which is a consistency win
   the platform can't give a cross-platform product. It passes only if we pay the cost SF Symbols
   would have paid for us: icons that grow with text size and weights that sit next to the system
   face without looking borrowed. If that cost stops being paid, this departure stops passing.

A departure that fails the rule looks like this: a custom date picker because the native one "looks
dated," a custom alert because the system one "feels generic."
Each one is a place where nohmi asks the person to learn something that isn't nohmi.

The pull-to-refresh mark is Cooper's exception (December 23, 2026). The gesture, distance and haptic stay
the system's; only the drawing in the gap is nohmi's, so there is nothing new to learn.

## Native on the Mac and the web

"Native" means the conventions of whatever the person is using, not "look like an iPhone
everywhere."

- **Mac.** Native is the menu bar, the keyboard, the window. The Mac glance belongs in the menu bar
  and in widgets, where Mac people already look. Every action has a keyboard path, and standard
  shortcuts (Command-F, Command-Z, Escape) do what they do in every other Mac app.
- **The web.** Native is the browser: the back button goes back, links are links that can open in
  a new tab, text can be selected and copied, and the address bar shows where you are. Geist on the
  web is the right call for exactly this reason. Faking San Francisco in a browser is a costume; a
  clean web face that behaves like the web is harmony with the web.
- **Across all three.** The picture stays identical: the same verdict, the same stack, the same
  words. The frame changes to fit each device. That is what the HIG means by "Approach every
  platform with intention... Give each platform you support the same level of care."

## Rules for nohmi

1. **Use the real control.** If the platform has a control for the job (tab bar, navigation stack,
   sheet, menu, picker, search field, toggle, date picker, share sheet), use it as shipped. Never
   recreate a system control with a lookalike.
2. **Glass is for controls only.** Liquid Glass goes on navigation and floating controls. Content
   (cards, rows, the verdict, the stack) sits on flat `canvas` and `surface`.
3. **Hierarchy from layout, never decoration.** Order, grouping, size, weight and space make
   hierarchy. No accent bars, no decorative left edges, no gradients, no shadows to signal
   importance.
4. **One primary action per view, in ink.** Everything else is secondary or lives in a menu.
5. **Follow every system setting.** Light and dark, Dynamic Type up to the largest accessibility
   size, Bold Text, Reduce Motion, Reduce Transparency and Increase Contrast. A screen that breaks
   under any of them is not done.
6. **Make nested corners concentric.** An inner radius is the outer radius minus the padding
   between them.
7. **Words carry the meaning, color only identifies.** Every widget, notification and glance must
   read correctly when the system strips its color (tinted, clear and Lock Screen modes).
8. **One concept, one behavior, everywhere.** The same card, gesture, glyph, undo and phrasing in
   every workspace and on every device.
9. **Haptics follow Apple's patterns.** Selection ticks for selection, a success tap for a landed
   decision, nothing for decoration.
10. **Depart only where the departure is the product,** and build it from native parts. Write the
    reason down in the nearest design doc when you do.
11. **Native means the device in front of the person.** iPhone conventions on iPhone, Mac
    conventions on the Mac, browser conventions on the web. The picture stays the same across all
    three.

## The native test

Ask before calling a screen done. Any "no" means keep going.

1. Is every control on this screen the platform's own, or a departure written down with its
   reason?
2. Is glass only on controls, and is the content layer flat?
3. Does the screen still read and fit at the largest Dynamic Type size, in dark mode, with Reduce
   Transparency on?
4. If you removed all color, would every glance, widget and notification still say the same thing?
5. Does the same action look and behave the same here as in every other workspace?
6. Would a person who has never opened nohmi know how to go back, dismiss and undo on this screen?

## Sources

- Apple, [Human Interface Guidelines: Design principles](https://developer.apple.com/design/human-interface-guidelines/design-principles)
  (reintroduced June 8, 2026), and [WWDC26 session 250, "Principles of great design"](https://developer.apple.com/videos/play/wwdc2026/250/).
- Apple, [WWDC25 session 356, "Get to know the new design system"](https://developer.apple.com/videos/play/wwdc2025/356/):
  hierarchy, harmony, consistency and concentricity.
- Apple Newsroom, ["Apple introduces a delightful and elegant new software design"](https://www.apple.com/uk/newsroom/2025/06/apple-introduces-a-delightful-and-elegant-new-software-design)
  (June 2025), Alan Dye on Liquid Glass.
- Apple, [Liquid Glass technology overview](https://developer.apple.com/documentation/technologyoverviews/liquid-glass),
  [HIG: Materials](https://developer.apple.com/design/human-interface-guidelines/materials),
  [HIG: Typography](https://developer.apple.com/design/human-interface-guidelines/typography),
  [HIG: Widgets](https://developer.apple.com/design/human-interface-guidelines/widgets).
- Apple, iOS 7 Human Interface Guidelines (2013), "Designing for iOS 7," via an
  [archived course copy](https://www.evl.uic.edu/datsoupi/420_14/docs/MobileHIG.pdf).
- Jony Ive, iOS 7 introduction film (WWDC 2013), quoted in
  [TechCrunch](https://techcrunch.com/2013/06/11/jony-ives-debutes-ios-7-bringing-order-to-complexity/amp/).
- Mark Weiser and John Seely Brown, [Designing Calm Technology](https://calmtech.com/papers/designing-calm-technology) (1995).
- Amber Case, [Principles of calm technology](https://oreilly.com/content/principles-calm-technology-we-are-not-bad-at-technology-technology-is-bad-at-us) (O'Reilly).
- Jon Yablonski, [Laws of UX: Jakob's Law](https://lawsofux.com/jakobs-law/), after Jakob Nielsen.
