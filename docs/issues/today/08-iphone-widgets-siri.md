# 08: iPhone Today widgets, Siri and Shortcuts

- **Status:** in review (#517). Waits for Mail's widget target stack (#497 → #498 → #500).
- **Pull request:** #517, base Mail's #500 (`cooper/mail-iphone-widget`); merges #505 for the glance API
- **Decisions:** 11, 12, 13, 14, 18, 19, 20

## Scope

- **Widgets.** Lock screen inline and rectangular, home small and medium, on the one shared widget
  target. The medium widget checks off a task or reminder, or answers a yes/no, without opening the
  app.
- **Locked phone.** Counts only, with an opt-in "Show titles on lock screen" setting on a new
  "Widgets & Siri" settings screen.
- **Siri.** Three phrases: "What needs me today in nohmi?", "Play my nohmi briefing" and "Add to
  nohmi". Add to nohmi asks what to add and saves it to the Tasks inbox. With Mail's two phrases the
  app has five.
- **Shortcuts.** Get Today briefing, Get needs-you count and Start check-in. Siri reads only.
- **Shared code.** The Today glance reads Mail through Mail's own glance, so there is one
  need-a-reply rule. `TodayGlance.swift` is byte-identical to #513's; the iPhone-only code is in
  `TodayGlanceWidget.swift`.

## Acceptance

- A cached or stale glance never reads as clear. An unknown verdict kind never reads as clear.
- Each phrase contains "nohmi", and there is exactly one shortcut provider.
- Check-off, yes/no and Add to nohmi require an unlocked phone.

## Verification

- `swift test` for the Today and Mail glance tests passed.
- The iOS 17 simulator type-check is clean for the widget and app-shortcut sources.
- Mobile vitest passed, including the phrase list, the widget bundle, settings and links.
- `tsc` for apps/mobile and apps/api and biome pass.
- Not run: an Xcode build, so the App Intents phrase metadata is not checked. No simulator, device or
  TestFlight.

## Follow-ups

- iOS does not let an app create the alarm or CarPlay automations (decision 20). The settings screen
  explains how to add each one with "Play my nohmi briefing".
- Large and circular widgets come later (decision 12).
