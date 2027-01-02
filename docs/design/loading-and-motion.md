# Loading and motion

This is the shared presentation contract. It does not change page content, request
ownership, authorization, or the meaning of missing evidence.

## Region ownership

Keep the workspace header and navigation mounted. Each independently fetched region
owns its initial skeleton, successful content/empty state, and read recovery. Start
independent reads together; reveal each useful region when its real data arrives.
Do not add waits, minimum skeleton durations, random progress, or serial animation
staging. Data delivered by one atomic read may reveal together; animation alone is
not a reason to split an API or fetch the same material twice.

Use `ContentSkeleton` for lists, compact settings rows, and summaries. Compose the
existing shadcn `Skeleton` for genuinely spatial content such as Calendar and Mail;
`WorkspaceSkeleton` owns those route geometries. Match the final content width,
row height, inset, and responsive columns. Use a bounded number of placeholders,
not one for every possible record. The owning region has one labelled `status`
and `aria-busy`; decorative skeleton descendants are hidden from accessibility.

Keep valid same-owner cached material visible during refresh. Mark refreshing
regions busy without replacing their controls or moving focus. Access denial or
owner changes must clear private material immediately, without an exit animation.
Successful absence uses `DataViewEmpty` and its centered icon, with no nested card
or dashed boundary. Initial failure uses the shared recovery component; other
failures follow the [five questions](feedback.md#five-questions). Never turn pending,
failed, or partial reads into an empty result.

On iPhone, iOS shows the nohmi mark on ink (`app.json`, `expo-splash-screen`) while the app
starts, and `LaunchMark` picks it up in the same place, so no blank screen comes between them.
Changing either one means changing the other; the images come from
`apps/mobile/scripts/generate-icon.mjs`. Today is the first page people see, so it also keeps a copy
of what it last showed that day. See [Today](pages/today.md#iphone-page-approved-december-22-2026).

## Shared motion

Use the existing theme tokens: 140 ms for material reveal and feedback, 220 ms for
spatial navigation, and `--motion-ease-spatial` for settling. Route movement is a
four-pixel translation with opacity; content regions fade without a second positional
animation. Shared Card, ItemGroup and Empty surfaces inherit a single outer-region
reveal. Nested surfaces do not accumulate reveals. Controls stay interactive as soon
as they mount, and a refresh of existing content does not replay entrance motion.

Skeletons use the existing shared pulse. Reduced motion disables the pulse and
material entrance, and preserves immediate usable layout. Animate opacity and
transform rather than page height, padding, or margins. Do not measure every card,
keep permanent `will-change` layers, add timers, or introduce a second animation
library. Existing Motion surfaces retain their interaction-specific layout behavior
and the global `MotionConfig reducedMotion="user"` policy.

A skeleton becomes content in the same owning region; this means stable approximate
geometry and a brief reveal, not stretching text or delaying content to simulate a
literal shape morph. Cached content and available siblings stay usable.

## Motion in the Expo app

Cooper asked on December 24, 2026 for an app that feels more expressive, and on December 25 for one
that feels seamless: every workspace switch flows, and animation only ever helps. On December 30 he
asked for pages in the bar to slide in the direction of travel, and for the pop to go, because it felt
childish. That replaces his December 25 choice of a pop and no slides. In `apps/mobile`
this section replaces the 140 ms reveal, the route slide and the rule against staging above.
Everything else on this page still applies.

The best loading state is the one nobody sees. Motion is for the one thing the page is about.

### Five questions

Ask for anything that loads, opens or changes. Questions 1 to 3 decide what shows while it loads, and
4 and 5 decide whether it moves. In each part, the first yes decides.

| | Question | What the person sees | In Expo |
| --- | --- | --- | --- |
| 1 | Is there something true to show already? | That, at once. New data takes its place quietly. | Nothing to do. Never swap content for a placeholder on a refresh |
| 2 | Is this the first load, and will something surely be there? | Nothing for 0.15 s, then a placeholder in the content’s own shape, in the page’s own color. After 4 s it says “Still loading…”. | `Placeholder`, or `waiting: true` on a picture |
| 3 | Might there be nothing to show? | Nothing until it is known. | Render nothing. No placeholder that vanishes, no empty heading |
| 4 | Did the page’s key element just get its answer? | It fades in where it stands. Opening a page that has its answer moves nothing. | `KeyElement`. A picture’s sentence and drawing already have it |
| 5 | Did something just happen that motion explains? | One short motion, from the table below. | `Arrive`, `DecisionStack`, `Pop`, `MeterFill` |

Anything else appears without motion.

### Worked examples

| What happened | What shows |
| --- | --- |
| Mail is opened from Tasks | Mail fades in over Tasks in 0.18 s, on the page and at the place it was left. The header and the bar hold still |
| A page in the bar is tapped | That page, where it was left, sliding in from its own side: from the right if it is further right in the bar, and from the left if not |
| A record is opened from a list | The system’s own push, and a swipe goes back |
| Finances is opened for the first time and the answer takes a second | Gray-green sky with bars where the words go. Then the sky clears to green and the words fade in |
| Spending is opened again after ten minutes | The last numbers, at once. The new ones replace them |
| A question might be waiting | Nothing until there is one |
| A read takes five seconds | The placeholder, with “Still loading…” over it, so nothing below moves |
| A read fails | The plain gray sky or an alert with **Retry**, never an endless placeholder |

### Rules

- **Load before the tap.** Once the first page has settled, the other workspaces load one at a time
  (`usePreloadedWorkspaces`), after the other pages in the open one's bar. A hidden page never asks for anything on a timer: read
  `refetchInterval` through `useShownInterval`, and start work that belongs to a visit with
  `useShown`. What went stale is read again when its workspace opens.
- **Come back to the same place.** Workspaces and the pages in the bar stay in place, with their
  scroll position. Don’t reset one on leaving it.
- **Only what changed moves, and it moves the way the person went.** Pages in the bar slide sideways,
  toward the side of the one that was tapped, joined to the page they replace. Workspaces have no left or right, so they fade. The
  header, the bar and rows never slide. A record opened above them keeps the system's push.
- **Nothing pops, bounces or overshoots into place.** The one exception is the small mark of something
  the person just checked off.
- **One key element on a page**, in at most two parts: the sentence, number or drawing that says what
  the page is about. Never a list, a button or a control.
- **A placeholder promises.** It has the shape and size of what comes, so nothing jumps. It has no
  invented words or numbers, and only a screen reader hears its name.
- **A waiting page keeps its own color.** Gray means “can’t tell”, so it is only for a failed read or
  a missing answer. Finances waits in gray-green (`checking`), because its green is already an answer.
- **A tap skips it.** `MotionRoot` wraps the app, and any touch finishes everything that is playing.
  The touch still reaches what is under it, so nobody waits for motion or taps twice. Start an
  animation with `playMotion`, and give it a `finish` that puts the final state in place. After a
  native-driven animation, `finish` must set the value to its end and then take it off the view. iOS
  ignores the opacity and position React gives a view that a native animation has moved, and it
  reports the stopped position late. A tap doesn’t cut short
  the workspace fade or the slide between pages. The header and the bar take touches the whole time,
  and tapping another page during a slide goes there next.
- **It never holds back data or a control.** Content is mounted and works from its first frame. The
  last block starts within a quarter of a second of the first.
- **A drawing draws itself once** after the app opens, the first time it is seen. `useDrawing` takes
  the drawing’s name. Name an empty drawing that shows while loading differently from the full one.
- **Reduce Motion shows the final state at once**, without the slide, the fade or the breathing.

| Moment | Use | Time |
| --- | --- | --- |
| Another workspace opens | `WorkspaceStage` fades the upper of the two pages: iOS stacks them in menu order, so the new page fades in over the last one, or the last one fades out over it | 180 ms, and 50 ms solid first when the last one fades out |
| Another page in the bar opens | `WorkspaceTabs`: the new page and the last one move together, edge to edge, like one wide page. Neither covers the other | 320 ms |
| The page's answer arrives | `KeyElement`, a fade in place | 320 ms |
| Content replaces a `Placeholder` | `Arrive` in place of the block’s outer `View`, a fade in place. Shared cards, sections and rows already do | 320 ms, 30 ms between blocks |
| A placeholder waits | `Pulse`, inside `Placeholder` | After 150 ms, in over 200 ms, then a slow breath |
| A drawing appears | `useDrawing` with `step`. The waiting sky clears as the words arrive | 1 second |
| A decision is answered | `DecisionStack`: the card leaves to the side of the answer and the next one comes forward | 180 and 320 ms |
| The last decision is answered | `DecisionsDone`: a ring closes round a check where the card was, then the room closes | 900 ms to read it |
| Something is checked off | `Pop` around its mark | 260 ms |
| A progress bar replaces a `Placeholder` or changes | `MeterFill` | 600 ms |

The pieces are in `components/motion.tsx`, `components/placeholder.tsx`, `components/workspace-stage.tsx`,
`components/drawing.ts` and `navigation/shown.tsx`, and the times are `motion` in `theme.ts`. Don’t
write a time in a screen. Amounts never count up, because that would show wrong numbers on the way.

### Where this comes from

- [Apple, Motion](https://developer.apple.com/design/human-interface-guidelines/motion): motion is
  purposeful, brief and optional, frequent interactions go without it, and people can cancel it.
- [Apple, Loading](https://developer.apple.com/design/human-interface-guidelines/loading): the best
  loading finishes before people notice it. Show something at once, and load ahead of need.
- [Apple, Designing Fluid Interfaces](https://developer.apple.com/videos/play/wwdc2018/803/) and
  [Animate with springs](https://developer.apple.com/videos/play/wwdc2023/10158/): respond on touch,
  let motion be interrupted, and keep bounce for things that deserve it.
- [Primer, Loading](https://primer.style/product/ui-patterns/loading/): no indicator for a wait
  shorter than a second or so, and more information the longer it lasts.
- nohmi’s own [principles](principles.md) and [brand kit](brand-kit.md): calm by default, one opinion
  per page.

## Evidence and verification

Check cold load, cached refresh, empty, failed read/retry, and access loss. Inspect
mobile/desktop geometry, keyboard focus, reduced motion, and lower content clearance.
Native-only and permission-gated surfaces need their actual host for acceptance;
browser screenshots cannot establish those results. Initial migration reuses the
existing workspace skeletons and shared data-view consumers. Independent data owners
retain their query boundaries; this is not a claim that every request is streamed.

The implementation is based on primary guidance reviewed October 25, 2026:

- [React Suspense](https://react.dev/reference/react/Suspense): reveal meaningful
  boundaries independently and retain already visible content during transitions.
  Ordinary query hooks do not become Suspense-enabled simply by adding a boundary.
- [shadcn Skeleton](https://ui.shadcn.com/docs/components/radix/skeleton): compose
  placeholders from the installed primitive to match the material being loaded.
- [web.dev animation guide](https://web.dev/articles/animations-guide): prefer
  compositor-friendly transform/opacity and measure before adding rendering hints.
- [W3C animation from interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions):
  nonessential motion must be suppressible. Information cannot rely on motion alone.
