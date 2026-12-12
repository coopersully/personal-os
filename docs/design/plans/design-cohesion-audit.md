# nohmi design cohesion audit

This is the December 7 design snapshot. See the [brand kit checklist](../../issues/pr-504-brand-kit.md) for delivery scope. The Today briefing contract supersedes the dashboard proposal.

- Date: December 7, 2026
- Scope: the Expo app (`apps/mobile`, main at 376e506a), checked against
  [brand kit](../brand-kit.md), [principles](../principles.md), [foundations](../foundations.md)
  and [loading and motion](../loading-and-motion.md). No code was changed.
- Where the old web code (`apps/web`) differs, it has its own section. Settings, sign-up, the
  public site and the Finance ledger still render from web code on the web build, so fixes there
  follow the migration unless noted.

## Summary

The app looks like five well-built apps that share a tab bar. The biggest gaps against the brand
are the ones a person feels:

- Checking something off has no haptic, sound or motion. It shows two toasts instead.
- Workspace colors are used for buttons, charts and fills, not identity only.
- Some copy and badges break the voice and "no hooks" rules.

Under that, native has no shared type ramp or motion tokens, so every workspace picks its own
sizes, headers, loading states and section styles.

## Questions for Cooper

Decided: Cooper answered all ten as recommended on December 7, 2026.

1. **Make filled primary buttons (save, send, add) monochrome ink, and keep workspace color for
   the tab bar, workspace icons, selected navigation and the workspace's own record icons?**
   Recommended: yes. Foundations says ink for primary action and selection. mobile-frontend.md
   currently allows workspace tint for both, so I'd update it to match.
2. **Remove the Appearance theme picker and always follow the system's light or dark?**
   Recommended: yes. The brand kit picks following the system over a theme picker. Existing
   explicit choices would reset to system.
3. **Drop the Mail inbox unread-count badge, and keep badges only for real asks (Mail review
   queue, Finances questions waiting on you)?** Recommended: yes. An unread count isn't an ask,
   and red unread badges are on the banned list.
4. **Let the completion animation and haptic replace the "Completing…" loading toast, keeping one
   result toast with Undo?** Recommended: yes. Today every check-off shows a loading toast and
   then a success toast. This needs a small change to the Sonner rule in AGENTS.md and
   feedback.md.
5. **Add a short, soft completion sound that respects the silent switch, with no in-app
   setting?** Recommended: yes. The brand kit asks for it, and following the system avoids
   another setting.
6. **On native, show times, dates and counts in the system face with tabular digits, and keep
   DM Mono for the web only?** Recommended: yes. Native calm favors the phone's own type, and
   Expo doesn't load DM Mono today anyway.
7. **Keep Today's sky hero, but replace "Your day, at a glance." with the day's actual state
   (for example "3 things need you" or "Nothing needs you")?** Recommended: yes. The sky carries
   real time and weather, so it isn't decoration, but the line is a slogan.
8. **Replace the permanent-delete confirmations for transactions and goals with a soft delete
   and ten-second Undo, as a later phase that needs API work?** Recommended: yes.
9. **Build shared primitives first (type ramp, motion tokens, page header, section, segmented
   control, read state), then adopt them one workspace per PR, with Calendar and Tasks PRs left
   for you to merge by hand?** Recommended: yes.
10. **Fix the "You're all caught up" copy on the web build too now, rather than waiting for the
    migration?** Recommended: yes. It's a one-line change per screen.

## Prioritized findings

### P0: brand contract breaks a person will feel

1. **Completing things doesn't feel like anything.** Haptics appear only on workspace navigation
   (`workspace-header.tsx`, `workspace-dock.tsx`). Task completion (`tasks/task-completion.ts`,
   `tasks/task-row.tsx`) fills the circle instantly with no motion, haptic or sound, shows a
   loading toast then a success toast, and the row disappears on refetch with no transition.
   Mail archive and Finance review swipes have no haptic at the commit point. The brand kit's
   Feel section and principle 6 ask for a haptic, a sound, a small animation and the item
   visibly leaving. See the proposal below.
2. **Workspace color goes beyond identity.** It's used for the save and add button
   (`forms/form-save.tsx` through `settings-accent`), the Finances send button
   (`conversation-composer.tsx`), selected segments in Calendar and Finances (`calendar/ui.tsx`,
   `finances/ui.tsx`), budget and spending bars as the "normal" state (`budget-overview.tsx`,
   `spending-chart.tsx`, `spending-views.tsx`, `today-spending.tsx`), green card fills and chat
   bubbles hard-coded as `#e4f1e8` and `#173b2a` (`finances/ui.tsx`, `finances/conversation.tsx`,
   `finance-decisions.tsx`), the selected task row tint (`task-row.tsx`), and Mail sender
   avatars that mix Mail and Tasks colors (`sender-avatar.tsx`). Foundations and the brand kit
   say identity only; mobile-frontend.md says otherwise (Question 1).
3. **Theme picker.** `settings/appearance.tsx` and `theme.ts` honor a chosen light or dark
   theme. The brand kit picks following the system (Question 2).
4. **Voice breaks.** "You're all caught up" in Tasks (`task-list.tsx:579`) and Mail
   (`thread-list.tsx:672`), and "You're caught up" on web Reviews. The brand kit's own example
   replaces exactly this with "Nothing needs you." plus what was handled.
5. **Hook badge.** The Mail inbox tab shows a red unread count (`mail-navigation.ios.tsx:190`).
   The review badge beside it is a real ask and can stay (Question 3).

### P1: cohesion across workspaces

6. **No type ramp on native.** 18 font sizes and three weights are set inline.
   - Page titles: 28/700 in Tasks, Finances, Calendar and Mail; 28/600 in `workspace-page.tsx`
     and `detail-content.tsx`; 26/700 in the Mail reader; 24 in Mail review; 34/600 with tight
     tracking on Today.
   - Section headers: 19/600 in Finances and sheets, 17/600 in Calendar, 13 secondary in Tasks.
   - Row titles: 17 in Tasks and forms, 16 in `RecordRow` and Mail threads, 15 for Mail subjects.
   - Proposal: one `textStyle` token set that mirrors the iOS text styles (large title 34,
     title 28, title 2 22, title 3 20, headline 17/600, body 17, callout 16, subheadline 15,
     footnote 13, caption 12) and is the only place sizes live.
7. **Duplicated primitives.**
   - Two `Copy` components (Finances, Calendar).
   - Two `Segments` plus a shared `SegmentedControl`.
   - Three section headers (`finances/ui.tsx Section`, `calendar/ui.tsx SectionTitle`,
     `forms/form-rows.tsx Section`).
   - Two `Card`s (Finances, Calendar).
   - Five page headers (`tasks/ui.tsx Heading` with an icon, `FinanceScreen`, the Calendar
     workspace, the Mail thread list, `WorkspacePage`).
   - Six row components with different title sizes and padding (`RecordRow`, `SettingsRow`,
     `TaskRow`, `ThreadRow`, `ListRow`, form `NavigationRow`).
8. **Four loading and read-failure patterns.** Tasks `State` (spinner and text), Finances
   `ReadState` (Sonner retry), Goals `ReadState` (inline "Unable to load. Retry", which also
   breaks the Sonner rule) and Mail's `MailLoading` skeleton. 21 files use `ActivityIndicator`
   where loading-and-motion.md asks for region skeletons that match the final layout. Only Mail
   follows it.
9. **About 80 hard-coded colors outside tokens.** Toaster colors (`app-toaster.tsx`), press
   overlays `#ffffff12` and `#0000000a` repeated in four files, Mail swipe actions, the Finances
   green fills, the Today budget chip `#fff3be`, `guided-setup-page.tsx` defaulting to a blue
   palette with a navy title that ignores dark mode, managed Mail setup passing pink, task list
   colors from Tailwind's palette (`list-presentation.ts`, `list-appearance.tsx`) with a hex text
   field, and the sign-in tour phone frame.
10. **Eight discard-changes dialogs with five different messages,** while
    `forms/use-dirty-dismiss.ts` already exists. For example "Your unsaved changes will be
    lost.", "Unsaved edits will be lost.", "Your unsaved limit will be lost." and "The splits
    have not been saved."
11. **Text glyphs as icons.** `row-actions.tsx`, `row-actions.ios.tsx` and
    `tasks/options-menu.tsx` draw "⋮" and "⌄" as text. The icon contract says reicon only.
12. **Archive is painted as destructive.** Mail's swipe archive uses the destructive red
    (`swipe-conversation.ios.tsx:62`). Archive is safe and reversible; red should mean delete.
13. **Confirm before, instead of undo after.** Transaction delete, goal delete and ritual data
    purge use "cannot be undone" dialogs. The purge is a real irreversible bulk action and can
    keep its dialog. The other two should become soft delete with Undo (Question 8).
14. **Three animation systems.** React Native `Animated`, Reanimated 4, and `PanResponder`
    swipes on the JS thread (`useNativeDriver: false`) in Finance review cards and Mail, while
    gesture-handler is installed. `Collapsible` in `dashboard-ui.tsx` animates height and
    ignores reduced motion. Only four components check reduced motion, and native has no motion
    tokens to match the web's 140 ms and 220 ms.

### P2: small details

15. Expo on the web doesn't load Geist, so the Expo shell renders in the browser's system face.
    The brand kit says Geist on the web.
16. The boot screen (`app/_layout.tsx:40`) sets "nohmi" in plain 26/600 text. It should show
    the n tile, or nothing.
17. `CardOptions` reuses the "Close settings" accessibility label for every card's options sheet
    (`dashboard-ui.tsx`).
18. Tabular digits are applied in only 13 places. Balances, times and counts that update in
    place should all use them.
19. The new flat n tile is still to do per the brand kit; the shipped icon is the glass orb.

## Where the old web code differs

- **Type:** web loads Geist and uses DM Mono for times and counts in about a dozen places. Expo
  loads neither.
- **Motion:** web uses `motion/react` with a global `MotionConfig reducedMotion="user"` and the
  140 and 220 ms tokens. Expo has no global reduced-motion policy or tokens.
- **Loading:** web uses shared skeletons (`ContentSkeleton`, `WorkspaceSkeleton`) and
  `DataViewEmpty`. Expo mostly uses spinners.
- **Color:** web follows foundations more closely (ink primary buttons), so the two builds
  disagree on primary-action color today.
- **Copy:** web Reviews says "You're caught up" (`features/reviews/flow.tsx:346`,
  `page.tsx:317`).
- **Themes:** brand assets still carry the retired Stone theme
  (`brand-assets/shadcn-themes.css`, already a follow-up in the kit).
- **Still web-only on the web build:** Settings, sign-up, the public site and the Finance
  ledger. I'd leave those alone except for the copy fix and theme picker removal, which are
  shared.

## Completion animation proposal

The goal is to close the loop: the person should feel the thing leave their mind at the moment
it leaves the list. It's the same every time, small, and over in under a second.

### Why it works

- **Immediate, causal feedback.** A response within about 100 ms reads as caused by the tap. The
  check draws on press, before the network answers, and rolls back on failure.
- **Closure.** Unfinished items keep circling (the Zeigarnik effect). Seeing the item go is what
  lets the mind drop it, so the row must leave, not just change state.
- **Peak-end.** People remember the best moment and the end. The check is the small peak; a
  quiet "Nothing needs you." when a list empties is the end.
- **No variable reward.** The same animation every time, with no confetti, counts or streaks.
  Unpredictable rewards are what make apps compulsive, and those are banned.
- **Quiet senses.** A light haptic and a soft click confirm the action without looking, which
  matters one-handed.

### The sequence for a task

1. **Press (0 ms):** the circle springs to 0.9 scale, with a light impact haptic.
2. **Check (0 to 180 ms):** the circle fills with ink (not violet, per Question 1), the
   checkmark stroke draws in, and the scale settles to 1. The soft sound plays.
3. **Settle (180 to 700 ms):** the title gets a strikethrough and fades to secondary. The row
   holds so the person sees what they did and can catch a mis-tap.
4. **Leave (700 to 920 ms):** the row fades and slides 8 pt toward the trailing edge, then
   siblings close the gap with a layout transition. The row's own height is never animated.
5. **Result:** one Sonner toast, "Completed · Undo", for ten seconds. Undo fades the row back
   into place.
6. **Empty list:** when the last open item leaves, the empty state fades in: "Nothing needs
   you." with what was done, for example "4 tasks done today." No celebration.

### The same concept elsewhere

- **Mail archive or done:** a selection haptic when the swipe crosses the commit threshold, so
  the person knows before letting go. The row continues off in the swipe direction and siblings
  close up. Inbox zero shows "Nothing needs you. 14 sorted today."
- **Finance review cards:** a selection haptic at the threshold; the card leaves with at most 4°
  of rotation and the next card rises 8 pt into place. The end of the stack shows what was
  filed, with Undo.
- **Reminders and Calendar invites:** the same check and leave as tasks.

### Reduced motion

No scale, translation, rotation or stroke drawing. The check fills instantly, the row
cross-fades out over 120 ms, and siblings snap into place. Haptics and sound stay, since they
aren't motion, and both follow the system's haptic and silent settings. Expo on the web follows
`prefers-reduced-motion` the same way.

### How to build it

- Add native motion tokens to `@personal-os/design-tokens`: `feedback` 140 ms, `spatial` 220 ms,
  `hold` 520 ms, and one spring.
- Build one `useCompletionFeedback()` hook (haptic, sound, reduced motion) and one
  `CompletionCheck` plus `LeavingRow` on Reanimated 4 layout animations, then use them in Tasks,
  Reminders, Mail and Finance reviews.
- Move the Mail and Finance swipes from `PanResponder` to gesture-handler so they run on the UI
  thread.
- Tests assert the haptic and sound calls, one result toast with Undo, no loading toast, no
  inline result copy, and the reduced-motion path.

## Proposed build order

1. Shared foundations: type ramp and motion tokens, `PageHeader`, `Section`, one
   `SegmentedControl`, one `ReadState` with skeletons, tokens for press states and the toaster,
   and reicon overflow and chevron glyphs.
2. Completion feedback: the hook, check and leaving row, adopted in Tasks first.
3. Workspace adoption, one PR each: Today, Mail, Finances, Calendar, Tasks, Settings. Calendar
   and Tasks PRs are never auto-merged.
4. Copy, badge and theme picker fixes. These are small and can go first if Questions 2, 3 and 10
   are yes.
5. Later: soft delete and Undo for transactions and goals, and Geist on Expo web.
