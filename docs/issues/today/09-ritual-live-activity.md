# 09: Ritual Live Activity

- **Status:** in review. Replaces #518, rebuilt on main without the #517 widget stack.
- **Decisions:** 16; rituals spec decision 15

## Scope

A due ritual whose `liveActivity` setting is on (by default the morning, evening, Sunday plan and
payday templates) shows as a Live Activity on the Lock Screen and in the Dynamic Island: "Morning
check-in · ready · 3 steps", then "Whenever you're ready." once its window passes. There is no
countdown, streak or missed-day wording, and a tap opens the due ritual in Today. It lives in the
shared widget target. The Today ritual card starts, updates and ends it through
`syncRitualLiveActivity(ritual | null)`.

## Acceptance

- The card starts the activity when a ritual is due and its setting is on, and ends it on done,
  skip or expiry. A ritual whose setting is off never starts one.
- A ritual whose window has already passed never starts an activity.
- Null ends every activity. Unsupported platforms do nothing.
- `NSSupportsLiveActivities` is set through the app config.

## Verification

- `swift test --filter RitualActivityModel` passed; the iOS 17 simulator type-check of the widget
  target sources is clean.
- Mobile vitest for the module bridge and the ritual card wiring passed.
- Not run: no simulator, device or TestFlight run.

## Follow-ups

- Live Activities last at most 8 hours (12 on the Lock Screen); the card ends or refreshes them on
  each read, but a ritual left open in the background past that limit drops off the Lock Screen.
