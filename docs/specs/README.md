# Feature specs

This folder holds plans for features that are not built yet. It exists because Linear's free plan
hit its issue limit, and a spec in the repository can be reviewed line by line in a pull request.

## How it works

- One file per feature, named for the feature in kebab-case, such as
  `friends-and-shared-projects.md`.
- Open each new spec, or a big change to one, as a draft pull request. Cooper comments on the
  lines, and the spec merges once its open questions are answered.
- Each spec covers the problem, user stories, what ships first and what waits, a data model
  sketch, how it touches agents and MCP, privacy, and open yes/no questions with a recommended
  answer.
- When a spec is approved, split the build into GitHub Issues on this repository and link them
  from the spec's **Tracking** section. Linear stays the record for work already filed there.
- A spec is a proposal. Once a decision is final, copy it into the canonical product docs
  (`docs/product/master-design.md` and the workspace charters), which describe the target
  product, and keep `docs/product/implementation-log.md` as the record of what actually shipped.

## Status values

Put one of these on the second line of each spec:

- **Draft**: still being written or discussed.
- **Approved**: questions answered, ready to split into issues.
- **Building**: issues are open and work has started.
- **Shipped**: everything in the first version is live. Keep the file as history.
- **Dropped**: decided against. Keep the file and say why at the top.

## Specs

| Spec | Status |
| --- | --- |
| [Friends and shared projects](friends-and-shared-projects.md) | Approved |
| [Notes workspace](notes-workspace.md) | Building |
