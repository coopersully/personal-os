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

Cooper asked on December 24, 2026 for an app that feels more expressive, with clean motion between
loading and content that a person can always skip. In `apps/mobile` this section replaces the 140 ms
reveal and the rule against staging above. Everything else on this page still applies.

- **A tap skips it.** `MotionRoot` wraps the app, and any touch finishes everything that is playing.
  The touch still reaches what is under it, so nobody waits for motion or taps twice. Start an
  animation with `playMotion`, and give it a `finish` that puts the final state in place. After a
  native-driven animation, `finish` must set the value to its end and then take it off the view. iOS
  ignores the opacity and position React gives a view that a native animation has moved, and it
  reports the stopped position late. The page slide, a sixth of a second long, is the one
  motion a tap doesn't cut short.
- **It plays once, for something that happened.** Content arrives when it takes the place of its
  placeholder. Cached content, a refresh and a return to a page don't move. `useDrawing` takes the drawing's name and plays once after the app
  opens. Name an empty drawing that shows while loading differently from the full one.
- **It never holds back data or a control.** Content is mounted and works from its first frame. The
  last block starts within a quarter of a second of the first.
- **Reduce Motion shows the final state at once.**

| Moment | Use | Time |
| --- | --- | --- |
| Content replaces a `Placeholder` | `Arrive` in place of the block's outer `View`. Shared cards, sections and rows already do | 320 ms, 45 ms between blocks |
| A drawing appears | `useDrawing` with `step` and `popStep`. The plain sky changes color as the words arrive | 1 second |
| A decision is answered | `DecisionStack`: the card leaves to the side of the answer and the next one comes forward | 180 and 320 ms |
| Something is checked off | `Pop` around its mark | 260 ms |
| A progress bar replaces a `Placeholder` or changes | `MeterFill` | 600 ms |

The pieces are in `components/motion.tsx`, `components/drawing.ts` and `components/drawing-steps.ts`,
and the times are `motion` in `theme.ts`. Amounts never count up, because that would show wrong
numbers on the way.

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
