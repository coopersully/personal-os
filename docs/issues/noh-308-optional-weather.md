# Keep Today usable when weather is unavailable

[NOH-308](https://linear.app/nohmi/issue/NOH-308/keep-today-usable-when-weather-is-unavailable). When the weather provider failed, Today was hidden behind the "Let's reconnect" dialog. The [Today state matrix](../design/pages/today.md#state-matrix) says unavailable weather gets a compact treatment and never blocks Today. Because the provider sometimes returns 503 in CI, browser tests across unrelated PRs also failed.

- [x] Mark the weather read as optional so its failure skips the reconnect gate. The weather card already hides without data.
- [x] Add a unit test for an optional read failing outside the gate, and confirm it fails without the change.
- [x] Rewrite the weather recovery browser test: Today stays usable during the outage, and weather appears after it recovers.
- [x] Stub weather in the desktop preferences browser tests that assert the weather card.
- [ ] Hosted CI passes, then merge.
