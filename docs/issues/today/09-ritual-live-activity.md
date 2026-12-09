# 09: Ritual Live Activity

- **Status:** in review (#518). Waits for #517 and Mail's widget target stack.
- **Pull request:** #518, base #517
- **Decisions:** 16

## Scope

A due morning or evening ritual can show as a Live Activity on the Lock Screen and in the Dynamic
Island: "Morning check-in · 4 steps", then "Whenever you're ready." once its window passes. There is
no countdown, streak or missed-day wording, and a tap opens the due ritual in Today. It lives in the
one shared widget target. The app starts, updates and ends it through
`syncRitualLiveActivity(ritual | null)`.

## Acceptance

- A ritual whose window has already passed never starts an activity.
- Null ends every activity. Unsupported platforms do nothing.
- `NSSupportsLiveActivities` is set through the app config.

## Verification

- `swift test` for the ritual activity model and the glance tests passed (16).
- The iOS 17 simulator type-check of the widget sources is clean.
- Mobile vitest (6 new tests) and the Info.plist test passed. `tsc` and biome pass.
- Not run: an Xcode/CocoaPods build, so it is unproven that CocoaPods follows the module's symlinked
  sources. No simulator, device or TestFlight.

## Follow-ups

- The Live Activity is app-started and not wired yet: the iPhone ritual card (#515) must call
  `syncRitualLiveActivity` when a ritual becomes due or changes, and with null on done, skip or
  expiry.
- Live Activities last at most 8 hours (12 on the Lock Screen), so the card must end or refresh them.
