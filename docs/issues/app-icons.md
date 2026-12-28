# App icons people can pick

Outcome: a person can choose how nohmi looks on their Home Screen, and can put a workspace there on
its own. Cooper asked for the first on December 25, 2026, then for a better drawn set, then for the
workspace icons.

## Pick an icon

- [x] 16 icons, counting today's Graphite, which stays the default
- [x] Picker in Settings, Look, with a ring around the current icon
- [x] Icon sets and their names added to the Xcode project on every prebuild
- [x] Built in Xcode for the simulator, with every icon set in the app
- [x] Changed on a simulator, and back to Graphite; the ring is right after a relaunch
- [ ] In a build on Cooper's iPhone

## Workspaces on the Home Screen

- [x] A page for each workspace (`/open/mail/`) with that workspace's icon, which opens the app there
- [x] A setup page in the iPhone app (Settings, Look, Workspace icons) that opens each one to add
- [x] The same guide on the public site at `/home-screen/`
- [x] Both paths kept on nohmi.xyz when the app moves to app.nohmi.xyz
- [x] Mail added from Safari on iOS 27: right icon and name, and the steps name the buttons iOS shows
- [x] Opened from the Home Screen on a simulator, with "Open as Web App" on (no prompt) and off (Safari
      asks each time)

## Workspace icons that look like apps

Cooper asked for these on December 28, 2026, and chose from
[three directions](https://claude.ai/artifact/Jd6BB7u1MDjiMNzjXLGoXD): Solid is the default and Sun is
available too.

- [x] Solid and Sun drawn for Today, Mail, Tasks, Calendar, Finances and Notes
- [x] Both sets in the app icon picker; Solid replaces the first Mail, Tasks, Calendar and Finances
- [x] A Solid or Sun choice on the Workspace icons page, and both sets on `/home-screen/`
- [x] `/open/<workspace>/` wears Solid, so an address someone already added still works
- [ ] In a build on Cooper's iPhone

## Notifications that name their workspace

Cooper asked for these with the icons and said "Ship it and continue" on December 28, 2026.

- [x] iPhone pushes are titled Mail, Finances or Today and carry that workspace's icon
- [x] One new email shows who wrote, with their company's icon or their initial. The name is encrypted
  for that iPhone, and an alert that speaks for several emails names nobody
- [x] Due task and reminder alerts are titled Tasks and carry its icon
- [x] Mac notifications name their workspace on the second line. Their picture stays nohmi's icon
- [x] The payload has the `body` key expo-notifications reads, so a tap reaches the right page
- [x] No more notifications than before: the hourly and daily ceilings are unchanged
- [x] Independent review: no blocking defects; its four smaller findings are fixed
- [x] Nothing is donated to Siri, so iOS keeps no history of who wrote. Apple's guide does donate, so
  the simulator check must show the picture without it
- [ ] Seen on a simulator or an iPhone, locked and unlocked
- [ ] In a build on Cooper's iPhone, after production serves the new payload

## Acceptance

- One tap changes the icon, and Graphite brings back the app's own.
- When iOS refuses, the ring goes back and a toast says the icon is the same as before.
- A workspace's page opens the app at that workspace on an iPhone, and the website anywhere else.
- The guide never adds the steps page: its address drops `?add` before the person taps Share.
- The picker is hidden where the icon can't change: the browser, the Mac and older iPhone builds.
