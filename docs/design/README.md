# nohmi design system

nohmi is a calm, opinionated workspace for a person and their agents. The
system exists to make the product feel intentional at every scale, while making
its UI predictable to build and review.

Read the [brand kit](brand-kit.md) for the brand direction, the psychology behind it and its rules. Open the [visual brand kit](brand-kit.html) for the artwork, editable campaign covers, photo references and voice. Open the
[design kit](design-kit.html) in a browser for the identity placement, layout specimen and searchable component library.

## Source of truth

- [`principles.md`](principles.md) holds the rules for deciding what a workspace or
  feature should be: make it feel inevitable, benchmark the best apps, denoise, and
  prefer a clear yes or no when the decision supports it.
- [`research/`](research/README.md) holds design research essays (Jony Ive, Ryo Lu, Dieter Rams,
  calm technology and others) that explain where the principles come from. They are reading, not
  contract; where they differ, the principles and foundations win.
- [Component catalog](library/catalog.json) defines component selection, usage, implementation links and preview variations. The [authoring guide](library/README.md) explains how to add or update a story.
- [`system.md`](system.md) defines the cross-product visual language, interaction
  rules, component contracts, and the agent implementation protocol.
- [`pages/today.md`](pages/today.md) is the reference page specification. New
  page specifications use its structure: user job, information hierarchy, block
  contract, state matrix, and verification criteria.
- [`../engineering/settings-ui-standards.md`](../engineering/settings-ui-standards.md)
  remains the settings-specific extension of this system.

Design documentation is a product contract, not a mood board. A UI change that
introduces a shared pattern updates this directory in the same change.
