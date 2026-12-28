# Today and ritual redesign

Cooper approved the [design](https://claude.ai/artifact/ENGKjo3wfVk6ecb9jyzJxj) on December 22, 2026.
The rules are in [Today](../design/pages/today.md#iphone-page-approved-december-22-2026) and
[rituals](../design/redesigns/rituals/spec.md#card-and-opened-ritual-on-iphone-cooper-december-22-2026).

The opened ritual and its card were replaced on December 24. See
[Rituals in any order](rituals-any-order.md).

## Today and opened rituals

- [x] The title says what the day needs, with one line of detail and never a check time.
- [x] The due ritual is a glass card last in the header; the whole card opens it.
- [x] Alerts share one style, with an X at the top right and the primary button at the bottom right.
- [x] Empty sections and check-time lines are gone. Handled for you lists real work with Undo.
- [x] Short rituals open one step at a time, longer ones as a path.
- [x] Timer, choice, typed, task-pick, read and decide steps each have their own screen.
- [x] Checked in the iPhone simulator, light and dark, with large text (December 22).
- [x] Fixed from that check: the sun keeps to its dot, one alert at a time, alert buttons stack at
      large text sizes, waiting evening choices are in view, lists fade above the buttons, the
      buttons clear the keyboard, long names wrap, and a proposed time is answered with the same
      words in both places. Rechecked in the simulator the same day.
- [ ] Dark appearance under a light sky: the search bar looks muddy and a grey band sits behind the
      status bar. The bar's glass follows the app's appearance, not the sky.

## Live Activity

- [x] Shows the current step and what is left, with names hidden by a setting.
- [x] A check button finishes the current step without opening the app. A step that did not save
      comes back and says so.
- [x] One design for morning, evening and any ritual that turns it on, and in the Dynamic Island.
- [x] Tapping it opens the ritual itself, not only Today.
- [x] Checked on the Lock Screen and Dynamic Island in the simulator (December 22). It needs a new
      iPhone build.
- [x] Rechecked after the fixes from that check: long names, long lists, hidden names, a swiped-away
      activity and signing out.
- [ ] Tried on a locked iPhone with Face ID.

## Acceptance

- [x] Focused tests cover titles, alerts, handled rows, step order, every step kind and saving.
