# Keep deploys moving when GitHub has no Apple silicon Mac

Outcome: a change merged to main deploys without waiting for a Mac that GitHub doesn't have.

On December 28, 2026, four main CI runs in a row (05c4a546b, 8a4f0070, 84e0d1b4, 24378a54) failed only
because `Desktop (macos-15)` got no machine: "The job was not acquired by Runner of type hosted even after
multiple attempts". Production stayed on 739d75a5. The Intel job in the same runs started at once.

- [x] Run `Desktop (macos-15)` on `macos-15-intel`: the same steps, tests and job name. Compiled Rust is
  cached per chip.
- [ ] The job passes on Intel on [#851](https://github.com/coopersully/personal-os/pull/851). It carries
  `ci:full`, because a pull request otherwise leaves this job to main.
- [ ] The job passes on Intel on main, and production deploys.
- Known gap: the desktop app's debug build and tests no longer run on Apple silicon in CI. `release.yml`
  still builds and packages for it. Go back to `macos-15` when GitHub's queue is normal again.
