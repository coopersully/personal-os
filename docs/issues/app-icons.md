# App icons people can pick

Outcome: a person can choose how nohmi looks on their Home Screen, and can put a workspace there on
its own. Cooper asked for the first on December 25, 2026, then for a better drawn set, then for the
workspace icons.

## Pick an icon

- [x] 16 icons, counting today's Graphite, which stays the default
- [x] Picker in Settings, Look, with a ring around the current icon
- [x] Icon sets and their names added to the Xcode project on every prebuild
- [ ] Built in Xcode and changed on a simulator
- [ ] In a build on Cooper's iPhone

## Workspaces on the Home Screen

- [ ] A page for each workspace with that workspace's icon, which opens the app there
- [ ] A guide for adding them

## Acceptance

- One tap changes the icon, and Graphite brings back the app's own.
- When iOS refuses, the ring goes back and a toast says the icon is the same as before.
- The picker is hidden where the icon can't change: the browser, the Mac and older iPhone builds.
