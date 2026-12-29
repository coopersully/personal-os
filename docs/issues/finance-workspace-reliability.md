# Finance workspace reliability

People should be able to confirm what they earn, reconcile bills and trust what is left before payday across nohmi. This checklist tracks [NOH-299 — Finance audit remediation](https://linear.app/nohmi/issue/NOH-299).

## Implementation and local acceptance

- [x] Map the 64 [audit findings](../product/finance-workspace-audit.md) to [implementation and regression coverage](../implementation/plans/2026-12-11-finance-reliability.md#implementation-and-regression-map) and resolve the 16 follow-up cases.
- [x] Ask the owner to distinguish a payroll switch, job change, concurrent jobs and split pay. Show rounded annual estimates separately and withhold the payday result until review.
- [x] Reconcile transaction evidence, transfers, recurring bills, reviews and replays. Preserve migration ancestry and test owner boundaries.
- [x] Check keyboard visibility and pay confirmation in the iOS simulator. Verify alphabetical accounts, a single web heading and usable controls at phone and desktop widths.
- [x] Verify all 20 [synthetic users](../engineering/qa-fixtures.md) on four dates and sign into each at both browser widths. Keep intentionally empty accounts empty.

## Goal saves and calendar dates

- [x] Keep the same request key in setup and the goal editor when the first save may have succeeded and a retry was refused. A confirmed first refusal can start over.
- [x] Keep the original key and show an uncertain result when edits to an existing goal lose their reply and retries return a rate limit or conflict. The regression failed before the fix and all 50 goal tests passed afterward.
- [x] Reject impossible goal deadlines and custom Spending dates without throwing or losing the last valid selection. Keep each form’s optional fields and range limits.
- [x] Reproduce the changed key on the third save in both editors, an accepted February 29 in 2027 and an invalid month that threw in Spending. The seven focused suites passed 633 checks after repair, including a partial setup batch, correction to leap day and an invalid Spending link.

The [Finance rules](../design/pages/finances.md#goal-progress-and-hypothetical-scenarios) cover retries of unchanged input within an open editor. The checks use simulated responses and do not exercise a live bank.

## Delivery and dependencies

- [ ] Delivery owner checks independent review, current head and base, and full CI including native compilation and browser acceptance before the protected merge.
- [ ] After merge, the release owner verifies database rollout, provider recovery with an authorized connection, the signed desktop release and physical iPhone keyboard behavior. Local fixtures and simulator checks cannot establish production behavior.
