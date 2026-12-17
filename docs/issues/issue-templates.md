# Public issue templates

Rebuilds the still-useful intake part of the stale [PR #109 — contributor workflows](https://github.com/coopersully/personal-os/pull/109) on current main. Markdown tracks this assignment.

## Acceptance checklist

- [x] Compare PR #109 with main. Dependabot grouping, `SECURITY.md`, `CONTRIBUTING.md` and the PR template already exist on main and stay unchanged.
- [x] Add bug and proposal forms that warn against private data, and route vulnerabilities to private reporting, which is enabled for this repository.
- [x] List current surfaces in the bug form, including the iPhone and Mac apps.
- [x] Keep blank issues available so maintainers are not forced through a form.
- [x] Leave out the stale skill scanner, CodeRabbit configuration and the extra Scorecard, zizmor and Dependency Review workflows. They would add CI runs and fingerprints that have drifted.
- [ ] Hosted checks and independent review on the final head.

## Evidence and limits

- The three YAML files parse. The forms use only the existing `bug` and `enhancement` labels.
- GitHub validates issue forms when they are rendered; that is confirmed only after merge on the default branch.
