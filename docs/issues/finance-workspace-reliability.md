# Finance workspace reliability

People should be able to confirm what they earn, reconcile bills and trust what is left before payday across nohmi. This checklist tracks [NOH-299 — Finance audit remediation](https://linear.app/nohmi/issue/NOH-299).

## Implementation and local acceptance

- [x] Map the 64 [audit findings](../product/finance-workspace-audit.md) to [implementation and regression coverage](../implementation/plans/2026-12-11-finance-reliability.md#implementation-and-regression-map) and resolve the 16 follow-up cases.
- [x] Ask the owner to distinguish a payroll switch, job change, concurrent jobs and split pay. Show rounded annual estimates separately and withhold the payday result until review.
- [x] Reconcile transaction evidence, transfers, recurring bills, reviews and replays. Preserve migration ancestry and test owner boundaries.
- [x] Check keyboard visibility and pay confirmation in the iOS simulator. Verify alphabetical accounts, a single web heading and usable controls at phone and desktop widths.
- [x] Verify all 20 [synthetic users](../engineering/qa-fixtures.md) on four dates and sign into each at both browser widths. Keep intentionally empty accounts empty.

## Delivery and dependencies

- [ ] Delivery owner checks independent review, current head and base, and full CI including native compilation and browser acceptance before the protected merge.
- [ ] After merge, the release owner verifies database rollout, provider recovery with an authorized connection, the signed desktop release and physical iPhone keyboard behavior. Local fixtures and simulator checks cannot establish production behavior.
