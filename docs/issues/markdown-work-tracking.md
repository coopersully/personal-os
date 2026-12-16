# Markdown work tracking

The PR owner maintains this checklist. Related PRs can share it.

- [x] Accept repository Markdown task links in CI, PR triage and merge evaluation.
- [x] Keep existing nohmi issue links valid without requiring Linear access.
- [x] Make the repository instructions, template and skills agree on optional Linear use.
- [x] Verify example Work maps, invalid links, and existing PR descriptions.

Offline replay accepted all 47 active PR descriptions in the December 12 audit, including
seven existing issue maps. The template and negative cases run in `bash .codex/scripts/check.sh`.

Acceptance requires one traceable task per effort, without an external ticket quota.
Existing PRs need the updated validator on their branch before rerunning checks.
No tracker migration, branch protection change or bulk PR edits are included.
