# Security policy

nohmi handles private mail, calendars, tasks, goals, and financial records. Keep suspected vulnerabilities out of public issues and discussions.

## Report a vulnerability

Sign in to GitHub and use the [private vulnerability reporting form](https://github.com/coopersully/personal-os/security/advisories/new). If the form is unavailable, contact a project maintainer privately before sharing details.

Include the affected version or commit, the impact, and the steps needed to reproduce the issue using synthetic data. Redact tokens, credentials, account identifiers, and personal records from logs and screenshots.

Maintainers will acknowledge valid reports promptly, work on a fix privately, and coordinate an advisory and release when appropriate.

## Dependency security

The Node build in CI runs `pnpm audit --prod`. Approved exceptions, their owners, and the conditions for removing them are recorded in the [dependency audit policy](docs/engineering/code-standards.md#dependency-audit-exceptions). The active package-manager configuration lives in [pnpm-workspace.yaml](pnpm-workspace.yaml).

When a parent dependency changes, reassess its overrides. Remove an override only after checking that the resolved production graph stays patched without it. Before release, verify the dependencies in the deployed image and use authorized health checks. A passing audit alone cannot establish what was deployed.

The [October patch notes](https://github.com/coopersully/personal-os/blob/409f1dada2df9597acd64cba32b13f6e10e5c0e5/SECURITY.md#runtime-dependency-patch-boundaries) explain the Zod, body-parser and Nodemailer regression cases. Use the current policy above for exceptions.
