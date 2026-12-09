# 01: Record the December 7 Today decisions in the canonical docs

- **Status:** in review (#502)
- **Pull request:** #502, documentation only, base main
- **Decisions:** 1–20 and the onboarding flow

## Scope

Record the 20 decisions and the onboarding flow as target scope in `docs/product/master-design.md`
(6.2 and the ritual part of 6.6), `docs/design/pages/today.md`, `docs/product/workspaces.md` and the
`nohmi-rituals` skill. Keep target scope separate from shipped claims; the implementation log changes
only with the pull requests that ship behavior. Add this issue index.

## Acceptance

- Master design 6.2 states the briefing contract; the earlier card dashboard is labeled superseded
  where it conflicts.
- The ritual part of 6.6 states the resting card target and labels the full-viewport ritual and the
  30-second skip hold as current implementation until they are replaced.
- The Today page spec has the briefing hierarchy, ordering rules, setup flow and glance surfaces.

## Verification

- Prose-only change. Repository contract checks (`.codex/scripts/check.sh`, agent skill release
  contract, public brand contract) passed on the branch.

## Follow-ups

- None in this issue. Each later issue records its own follow-ups.
