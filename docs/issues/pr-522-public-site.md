# Public site and private beta signup

[PR #522 — Public site](https://github.com/coopersully/personal-os/pull/522) and its signup split use this Markdown record for the December 12 assignment. Sources include the PR work map, [public contract](../engineering/public-documentation.md), [brand direction](../design/brand-kit.md), [rituals decision](../design/redesigns/rituals/spec.md), [migration policy](../engineering/database-migrations.md) and the local audit against main at `409f1dad`.

## Acceptance checklist

- [x] Check the live head, comments, checks, competing work and pinned main. The earlier CI run failed five Node shards and five browser shards. There were no inline review comments.
- [ ] Split signup API, storage and invitation redemption from the landing page, public form and offline examples. Land signup first. Keep guide routing and essay text with [PR #555 — Docs hub](https://github.com/coopersully/personal-os/pull/555).
- [ ] Preserve main and published waitlist ledger receipts. Exercise fresh installation, upgrades, restarts, legacy records and rejected drift on isolated PostgreSQL. Recheck slot 0187 against main immediately before integration.
- [ ] Verify confirmation, existing contacts, expiry, duplicate profile retries, undelivered mail, throttling and email-bound invitation redemption with fake transports. Require a unique verified phone at redemption only.
- [ ] Keep form values on failure and deliver truthful feedback through Sonner. Check the signup link in both shells.
- [ ] Preserve public previews, static links, CSS frames, illustrated manifesto and working mobile layout. Reconcile stage, streak and identity copy with current decisions.
- [ ] Check offline workspace examples, selection and usage guidance. Keep retired themes and agent portraits out of product guidance. Coordinate product foundations with [PR #504 — Apply the brand kit](https://github.com/coopersully/personal-os/pull/504).
- [ ] Review final diffs and record focused checks, format, lint, types, builds, browser evidence, publication URLs and remaining CI failures.
- [ ] Before merge obtain wording and visual approval, independent review, complete candidate verification and required metadata checks. No production changes or live provider sends.
