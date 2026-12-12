# Public site and private beta signup

[PR #522 — Public site](https://github.com/coopersully/personal-os/pull/522) and its signup split use this Markdown record for the December 12 assignment. Sources include the PR work map, [public contract](../engineering/public-documentation.md), [brand direction](../design/brand-kit.md), [rituals decision](../design/redesigns/rituals/spec.md), [migration policy](../engineering/database-migrations.md) and the local audit against main at `409f1dad`.

## Acceptance checklist

- [x] Check the live head, comments, checks, competing work and pinned main. The earlier CI run failed five Node shards and five browser shards. There were no inline review comments.
- [x] Split signup API, storage and invitation redemption from the landing page, public form and offline examples. Land signup first. Keep guide routing and essay text with [PR #555 — Docs hub](https://github.com/coopersully/personal-os/pull/555).
- [x] Preserve main and published waitlist ledger receipts. Exercise fresh installation, upgrades, restarts, legacy records and rejected drift on isolated PostgreSQL. Recheck slot 0187 against main immediately before integration.
- [x] Verify confirmation, existing contacts, expiry, duplicate profile retries, undelivered mail, throttling and email-bound invitation redemption with fake transports. Require a unique verified phone at redemption only.
- [x] Keep form values on failure and deliver truthful feedback through Sonner. Check the signup link in both shells.
- [ ] Preserve public previews, static links, CSS frames, illustrated manifesto and working mobile layout. Reconcile stage, streak and identity copy with current decisions.
- [ ] Check offline workspace examples, selection and usage guidance. Keep retired themes and agent portraits out of product guidance. Coordinate product foundations with [PR #504 — Apply the brand kit](https://github.com/coopersully/personal-os/pull/504).
- [ ] Review final diffs and record focused checks, format, lint, types, builds, browser evidence, publication URLs and remaining CI failures.
- [ ] Before merge obtain wording and visual approval, independent review, complete candidate verification and required metadata checks. No production changes or live provider sends.

## Signup evidence

[PR #570 — Verify waitlist requests and invited account signup](https://github.com/coopersully/personal-os/pull/570) targets main. It owns the API, database, signup links and registration. The public form must follow it. The database upgrade recognizes the original waitlist SQL hashes and timestamps after finance glance. It retains those receipts and schedules only missing main and signup SQL. Restore rehearsal uses the same ordering. Do not assume that old binaries understand this ledger.

- The original three failed mail sends followed by a fourth request reproduced false success. The fixed request returns a rate limit error on the fourth attempt with three transport calls. This limit is in process. Delivery acceptance does not establish inbox receipt.
- `pnpm exec vitest run --maxWorkers=1 --minWorkers=1 packages/database/src/baseline-migrations.integration.test.ts apps/api/src/app.integration.test.ts apps/web/src/app.test.tsx -t 'upgrades main|initializes the application schema|undelivered and expired|waitlist|owner-issued, one-time|invitation validation|invalid invitation on blur'` passed 13 selected tests, 339 skipped. PostgreSQL 17.5 ran locally with fake email and phone providers. Fresh installs, main and all four historical prefixes, restarts, preserved rows and tamper rejection passed.
- `node --test --test-name-pattern='both web shells remove signup secrets' apps/mobile/web-host/web-host.test.mjs` passed one test. Changed TypeScript and JavaScript files passed Biome with four warnings and thirteen suggestions.
- The prior GitHub failures included current user columns inserted into historical schemas. The fixture now declares the historical subset. Single-worker Vitest across ten changed integration files and the ledger unit file passed 26 selected cases, skipped 151 and timed out in three archive tests with two teardown errors.
- `pnpm exec vitest run --maxWorkers=1 --minWorkers=1 --testTimeout=60000 packages/database/src/baseline-migrations.integration.test.ts` passed all 10 on rerun, including adoption of both historical ledgers and rejection of incomplete history. No shared timeout or test threshold changed.
- Shared runner admitted `pnpm --dir apps/api typecheck` and `pnpm --dir apps/api build`. Both passed. The ledger probe compared the actual published SQL and main prefix, verified monotonic journal times and linked snapshots, and confirmed that a complete prior signup ledger schedules only calendar, project and ritual changes.
- `pnpm --dir apps/web typecheck` and `pnpm --dir packages/database typecheck` passed on the signup branch.

## Public site evidence

- `pnpm exec vitest run --maxWorkers=1 --minWorkers=1 --testTimeout=30000 apps/web/src/features/public-site apps/web/src/components/brand-marks.test.tsx` passed 63 tests in nine files. This includes a 200 HTML fallback during confirmation and form preservation on 429 and 503.
- The essay is unchanged apart from figure placeholders. About and the guide retain the same alpha stage. The landing page avoids claims about missing streaks or universal compatibility. Device frames and the existing guide routes remain shared with main.
- Removed unused campaign modules and duplicate photos after checking imports. Stone is a historical design comparison only. The public brand sheet uses Paper and Graphite, and agent figures are editorial illustrations.
