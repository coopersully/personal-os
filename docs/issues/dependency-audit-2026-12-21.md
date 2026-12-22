# Dependency audit: plist and parse5 (2026-12-21)

Two high advisories published on 2026-12-21 failed `pnpm audit --prod` in every Node build.

- [x] GHSA-rwwr-mcmf-whxp: `plist` `<5.0.1`, reached only through Expo build tooling
  (`@expo/config-plugins` > `xcode` > `simple-plist`). Override to 5.0.1. `simple-plist` still
  loads it through `require`, and a build/parse round trip passes.
- [x] GHSA-wp8c-jm64-5g84: `parse5` `>=7.0.0 <8.1.1` through `rehype-raw` > `hast-util-raw@9.1.0`.
  Override `hast-util-raw` to 9.2.2, which depends on `parse5@^8.1.0`. `jsdom` already used
  `parse5@8.1.1`.
- [x] `pnpm audit --prod` reports no known vulnerabilities; the rich event notes tests pass.
- [x] Raise `engines.node` to `>=22.12`: `plist@5` is ESM-only and `simple-plist` loads it with
  `require`, which Node enables by default from 22.12. CI (22.x latest), the Dockerfile (22.18)
  and local Node are already newer.
- [x] Hosted Desktop and macOS package builds confirm Expo prebuild with `plist@5.0.1` (#681 and
  #685 heads, both green; the overrides landed on main with #681).
- [x] `check_node_toolchain` in `.codex/scripts/environment.sh` enforces Node 22.12 too.
- [ ] Remove both overrides once upstream ranges include the fixed releases.
