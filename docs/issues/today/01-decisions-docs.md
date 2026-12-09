# 01: Record the December 7 Today decisions in the canonical docs

- **Status:** ready; merges as #502
- **Pull request:** #502, documentation only, base main
- **Decisions:** 1–20 and the onboarding flow

## Scope

Record the 20 decisions and the onboarding flow as target scope in `docs/product/master-design.md`
(6.2 and the ritual part of 6.6), `docs/design/pages/today.md`, `docs/product/workspaces.md` and the
`nohmi-rituals` skill. Where Cooper's December 8 ritual answers in
`docs/design/redesigns/rituals/spec.md` differ, adopt them. Allow a quiet streak number in the brand
kit. Record the Markdown tracking exception in `docs/engineering/work-context.md`. Keep target scope separate from shipped claims; the implementation log changes
only with the pull requests that ship behavior. Add this issue index.

## Acceptance

- Master design 6.2 states the briefing contract; the earlier card dashboard is labeled superseded
  where it conflicts.
- The ritual part of 6.6 states the resting card target and labels the full-viewport ritual and the
  30-second skip hold as current implementation until they are replaced.
- The Today page spec has the briefing hierarchy, ordering rules, setup flow, glance surfaces and a
  numbered table of the 20 decisions that matches every cited number.
- Ritual text follows the December 8 answers: one-tap skip with Undo, no snooze, quiet streak
  number, people's own rituals, per-ritual notifications, Live Activity defaults, Mac floating card
  opt-in, nothing floating on the web.

## Verification

- The classifier (`node .github/scripts/ci-scope.mjs`) treats `docs/issues/**` as source, so full
  hosted CI on the head is the verification. Repository contract checks (`.codex/scripts/check.sh`,
  agent skill release contract, public brand contract) also run locally on the branch.

## Follow-ups

- None in this issue. Each later issue records its own follow-ups.
