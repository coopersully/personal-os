# nohmi brand kit

- Status: Decided direction (Cooper, December 5, 2026). Assets marked "to do" below are still being made.
- Read with: [design principles](principles.md), [foundations](foundations.md), [system](system.md)

nohmi's brand makes one promise: **a little less to keep in your head.** Everything on this page is
a way of keeping that promise, or a rule against breaking it.

The [visual brand kit](brand-kit.html) holds the artwork, covers, photography credits and copy
examples. Where it disagrees with this page, this page wins.

## The direction: calm in the product, warm on the page

nohmi has two surfaces, and they do different jobs. We picked the
[Native calm and Paper directions](https://claude.ai/artifact/WnTEL445tcmT8zt1NQisW1) and gave each
one a surface.

| | The product (app, notifications, agent chat) | The page (website, campaigns, docs, manifesto) |
| --- | --- | --- |
| Job | Get the person in and out with nothing left on their mind | Make someone want breathing room enough to try it |
| Feels like | A native instrument: the phone's own type, a glance on the lock screen, a switch that clicks | A good paperback: warm paper, a serif voice, a photograph of a real afternoon |
| Type | Platform system face on native, Geist on the web, DM Mono for times and counts | Baskervville Italic for the wordmark and headlines, Geist for body |
| Color | Monochrome ink on neutral surfaces, plus workspace colors for identity only | Warm paper and ink, with photography carrying the color |
| Mark | The bold italic lowercase **n** on a flat graphite tile | The Baskervville Italic wordmark |
| Never | Serif display type, photography, decoration | App chrome pretending to be a product tour |

The product earns trust by being quiet and exact. The page earns interest by being human. Neither
borrows the other's tricks.

## Psychology: what nohmi does to a mind

These rules describe the effect nohmi has on a person's attention. Each one names the mechanism, so
an agent or designer can check a screen against it.

1. **Close open loops.** Unfinished things keep circling in the mind until they're written down
   somewhere trusted (the Zeigarnik effect, and the reason a written plan quiets it). Every
   surface ends in one of two states: one clear ask, or "nothing needs you," with what was handled
   shown honestly. Never end a screen on an ambiguous pile.
2. **Spend decisions, not attention.** Each choice costs willpower, and more options make each one
   slower (decision fatigue, Hick's law). nohmi does the narrowing. The person gets one yes or no
   with the recommended answer filled in and listed first. Defaults are powerful, so a default
   must always be the answer nohmi would defend if asked why.
3. **The person stays the author.** People trust automation they can see, predict and reverse,
   and stop trusting it the moment it surprises them. Show who did what (you, or which workspace),
   from which run, with undo next to the result. Prefer undo over confirmation dialogs.
4. **Never say all clear without proof.** A calm screen built on missing data is a lie that gets
   found out at the worst moment. When a sync is stale or a source is missing, say so in one line
   and say what it affects.
5. **Calm lives at the edge.** The best version of an answer is one the person never opens the
   app for (Weiser and Brown's calm technology). Put the glance on the lock screen, the widget or
   the Live Activity first, and the full app second.
6. **End well.** People judge a stretch of time by its best moment and how it ended (the
   peak-end rule). A checked-off task gets a small haptic and sound, and the list visibly clears.
   The day can end with "that's everything."
7. **No hooks.** nohmi is measured by what it takes off your mind, not by time in the app. These
   are banned outright:
   - Streak warnings, broken-streak messages, and anything that makes skipping feel like losing. A
     ritual may show its streak as a quiet number that resets silently (Cooper, December 8; see
     the [rituals spec](redesigns/rituals/spec.md)).
   - Red unread badges for anything that isn't a real ask
   - Variable rewards, confetti, points or levels
   - Guilt copy ("You missed your check-in!") and countdown pressure
   - Notifications that exist to bring someone back rather than to tell them something

   A ritual may show its streak as a quiet number ("12 days"). It never warns, never mentions a
   broken streak, and resets quietly after a skipped or missed day (Cooper, December 8, 2026;
   [rituals spec](redesigns/rituals/spec.md#decisions-cooper-december-8), decision 7).

## Opinions

nohmi takes sides. When a design choice could go either way, these settle it.

| We choose | Over |
| --- | --- |
| One yes or no, answer filled in | A menu of options |
| Showing what was handled | Hiding it to look minimal |
| Undo after the fact | "Are you sure?" before it |
| One voice per workspace ("Finances") | A cast of bots and characters |
| The phone's own type and gestures | A custom look that fights the platform |
| Following the system's light or dark | A theme picker |
| Sentence case, plain words | Brand-speak and exclamation marks |
| A real record as the example | Illustration or stock imagery inside the product |
| Skipping as an ordinary choice | Any cost for skipping |
| Saying "I don't know yet" | Inventing an answer |

## Identity

**Name.** nohmi, always lowercase, pronounced "know me." See [naming](../product/naming.md).

**Line.** "a little less to keep in your head." Always lowercase, with the period. Use it on
the page, the App Store and the manifesto. Inside the product, the line is the behavior, not a
slogan on screen.

**Mark.** The app icon and every product placement use a bold italic lowercase **n**, set in a
sans, white on a flat graphite tile (#1E1E22). Flat, because foundations ban decorative gradients
and the platform adds its own light. *To do:* draw the master and replace the Baskervville n in
`apps/web/public/icon.svg`, then run `node scripts/generate-app-mark.mjs`. Until then the shipped
Baskervville tile stays in place.

**Wordmark.** The [Baskervville Italic wordmark](brand-assets/wordmark-baskervville.svg) is the
only wordmark. It lives on the page: site header, covers, manifesto, sign-in masthead. The
EB Garamond, upright, plain italic and large variants are retired; don't use them in new work.

| Placement | Use |
| --- | --- |
| Home screen, favicon, notification, compact navigation | The n tile |
| Website header, covers, manifesto, sign-in masthead | The Baskervville wordmark |
| Product screens | Neither, unless the person needs to identify the app. The content is the brand. |

**Icons you can pick.** On iPhone, Settings, Look offers 24 app icons. Graphite stays the default and
the only mark nohmi uses for itself; the rest are the person's choice for their own Home Screen, so
they never appear in the App Store listing or stand for nohmi on the website or in the product. Cooper asked for them on
December 25, 2026, creative but close to the simple brand. Twelve are the n with a single idea in
two or three colors, not a recolor and not a scene, and they have to hold up at 60 points. A material
such as paper or walnut may show light and shadow; everything else stays flat.
Draw a new one in
`apps/mobile/app-icons/artwork.mjs`, name it in `catalog.json` there, then run
`pnpm --filter @personal-os/mobile app-icons`.

**Workspace icons.** The other twelve are the six workspaces in two sets. Cooper chose both from
[three directions](https://claude.ai/artifact/Jd6BB7u1MDjiMNzjXLGoXD) on December 28, 2026, so that a
workspace looks like an app of its own.

- **Solid** is the default: one white shape on the workspace's color, with a see-through partner.
- **Sun** is the other choice: the app's own skies, with the amber sun as a working part of each
  object, such as the seal on a letter, today on a calendar or the clasp of a wallet.

Both sets are available for Home Screen shortcuts. Notifications use Solid. Keep what matters
inside a centered circle, because those places may crop the square. Inside the app a workspace
keeps its [line or solid glyph](system.md). Draw both sets in `app-icons/workspaces.mjs`.

**Standalone iPhone apps.** noMail uses the pink folded envelope (Silk), noTasks the
checked list (Reminders), noCalendar the blue tear-off page (Flip), noFinances the
wallet (Cards) and noNotes the handwritten n (Autograph). The 31 on Flip is a fixed
part of the mark. The main app keeps Graphite and the picker keeps Solid and Sun.

Edit the [standalone SVGs](../../apps/mobile/app-icons/standalone) and run
`pnpm --filter @personal-os/mobile app-icons --standalone` to regenerate the opaque 1024px PNGs.

Give the tile at least a quarter tile of clear space. Give a mark-only link the accessible name of
its destination, and give a decorative mark empty alternative text.

## Showing a standard

Place optional reference beside its subject. Pair the actual asset or token with a precise
label or value and keep comparisons visible together. Apply the [contextual reference
review](system.md#contextual-references) in the [design kit](design-kit.html). Stone is
a legacy comparison only. Use the [full-bleed master](../../apps/web/public/icon-maskable.svg)
for platform masking and preserve its inset. For action feedback, follow the
[feedback contract](feedback.md).

## Color

**In the product,** follow [foundations](foundations.md#material-and-color): monochrome ink for
hierarchy and the primary action, status colors only for real states, and workspace colors
(Calendar blue, Tasks violet, Mail rose, Finances green) only to identify a workspace. The app
follows the system's light or dark setting. Paper is the light theme and Graphite is the dark
theme. Stone is retired as a product theme.

**On the page,** warm paper (#F6F2EA) and ink (#1C1A17), with photography carrying the color. Use
one dark ink button. No accent color is needed when the photo is doing its job.

## Type

| Surface | Face | Notes |
| --- | --- | --- |
| iOS and Android | The platform system face | Gets Dynamic Type, the right weights and the look people already trust |
| Web app | Geist | Already shipped in `apps/web/src/styles.css` |
| Times, dates, counts, ids | DM Mono | Tabular numbers when values line up or update in place |
| Page headlines and wordmark | Baskervville Italic | Large sizes only; never in the product |

Casing: sentence case everywhere in the product, including navigation, buttons, field labels and
captions. Only `nohmi` and the brand line stay lowercase. Decided by Cooper on December 21, 2026,
replacing the earlier lowercase labels. Preserve proper names, acronyms and anything the person
typed.

## Workspaces and agents

Each workspace has one voice. Every run, automation and chat about money speaks as **Finances**,
shown with the solid Finances workspace icon and its name. A small label under a message names the
run that sent it ("Morning upkeep · 8:02 AM"). See the
[agent chat skill](../../.agents/skills/nohmi-agent-chat/SKILL.md).

The walnut figures in the [visual kit](brand-kit.html#agents) are editorial artwork for the page,
such as a story about connecting your own agent. They are not avatars in the product, they never
carry status, and they don't stand in for a workspace. This follows the foundations rule against
mascots and the one-voice decision.

## Voice

**In the product,** name the record, its state and the action within reach, in as few words as
the decision needs.

| Write | Not |
| --- | --- |
| Spotify went up to $11.99. Keep it in Subscriptions? | Heads up! We noticed a change in one of your subscriptions. |
| Nothing needs you. 14 emails sorted, 3 charges filed. | You're all caught up! 🎉 |
| Chase hasn't synced since Tuesday. Balances may be off. | Something went wrong. |
| Finances replies on its next run, around 9 AM. | Finances is typing… |

**On the page,** describe what breathing room feels like, in first person where Cooper is
speaking. Show a specific use of someone's time: a ride, a half-finished pot, a book still open.
Use available light and one clear gesture. Keep the photo intact and set the headline on paper.
See the [photo references](brand-kit.html#photography).

## Feel

Tactile, quick and quiet. Checking something off gets a haptic, a short soft sound and a small
animation, and the item leaves the list. Motion explains a change of place or state and stays off
under reduced motion. Nothing on screen moves to get attention.

## Brand test

Before shipping anything a person will see, ask:

1. Does it leave the person with less to think about than before they saw it?
2. Is every ask a yes or no, with our recommendation first?
3. Could they ignore it completely without anything breaking or nagging?
4. Does it show what was handled, and say plainly what's missing?
5. Does it sound like one calm person, not a product or a mascot?
6. Is it using the right surface's look: native calm in the product, paper on the page?

## What changed from the first kit

The first kit (Paper, Stone and Graphite, the gradient Baskervville tile, five alternate wordmarks
and per-account walnut avatars) was strong on the page and too decorated for the product. This
version keeps its wordmark, line, photography and voice for the page, and moves the product to
native calm.

| Was | Now |
| --- | --- |
| Gradient graphite tile with a Baskervville n | Flat graphite tile with a bold italic sans n (to do) |
| Five wordmark variants | Baskervville Italic only |
| Paper, Stone and Graphite themes | Follow the system: Paper light, Graphite dark |
| A walnut portrait per agent account | One workspace identity per workspace; figures are page art only |
| Plus Jakarta Sans named in foundations | Geist on the web, system face on native |

Follow-up: draw the new n tile master and regenerate icons.
