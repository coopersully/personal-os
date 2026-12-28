# The app at app.nohmi.xyz, and a new landing page

Cooper asked on December 25, 2026: update the landing page from the newest mockups, move the web app to
`app.nohmi.xyz`, and leave the root for the landing page and documents.

Pull request: [#798](https://github.com/coopersully/personal-os/pull/798).

Constraint: the API and MCP addresses used by the iPhone and Mac apps do not change.

## Code

- [x] The landing shows the current iPhone screens, with a tab for each workspace and one live decision.
- [x] The guide uses the same screens. The old premiere captures and the embedded task preview are gone.
- [x] The guide's text describes the app as it is now: Today's sentence, rituals, Got it and Waiting on in
      Mail, habits and goals, bills and payday, Off/Read/Change access, connecting each app, turning on
      upkeep, own automations, widgets and Siri. It had last been rewritten on December 13.
- [x] The landing is its own static page with its own small script; the app's root opens Today or sign-in.
- [x] The web image serves the site or the app by host name. App links on `nohmi.xyz` redirect, account
      links mailed earlier included, and documents on `app.nohmi.xyz` redirect to the site.
- [x] Browsers that installed the app's service worker on `nohmi.xyz` get one that removes itself.
- [x] iPhone links on all three addresses open the app from the next build.
- [ ] Complete verification and merge.

## Live move

Follow [the app's own address](../../deploy/mac-mini/README.md#the-apps-own-address).
Live since December 25, 2026, 20:03 UTC, on `4043728d`.

- [x] Add DNS and tunnel ingress for `app.nohmi.xyz`.
- [x] Back up the runtime, install the controller and gateway, and set the new origins.
- [x] Check both sites, redirects, sign-in, the waitlist form, app links, the API and MCP.
- [ ] Ship iPhone and Mac builds with the new origin. Until then, an iPhone build from earlier today
      does not open finance notification links that point to the new address.

Browser drafts and device-only website preferences stay with the old address; this loss is accepted, as
it was for the last move.
