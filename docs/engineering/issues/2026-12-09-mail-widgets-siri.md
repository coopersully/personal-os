# Mail widgets and Siri issues, December 9, 2026

These are the issues for the Mail widgets and Siri stack (#497, #498, #500, #506, #514, #523). They
are kept here while both Linear workspaces are at the free-plan issue limit. When the limit lifts,
file each unfiled one in the Nohmi project under one parent, "Mail widgets and Siri", and link its
PR. Plan: [Mail widgets and Siri](https://claude.ai/artifact/978Ew5T97Zv1C94LakQrhZ), approved by
Cooper on December 7.

## Already filed

| Issue | PR | Delivers |
| --- | --- | --- |
| [NOH-274](https://linear.app/nohmi/issue/NOH-274) | #497 | One Mail glance (`GET /v1/mail/glance`, MCP `get_mail_glance`) for widgets and Siri |
| [NOH-275](https://linear.app/nohmi/issue/NOH-275) | #498 | Mac "Needs you" Mail widget and two Siri actions |

## To file

### iPhone widget target shared with Mac (#500)

- **Delivers:** the iPhone widget extension (`@bacons/apple-targets`), the "Needs you" widget on the
  Home Screen and Lock Screen, Mail's two Siri phrases ("What needs me?" and "Draft a reply to…"),
  and the signed-in session handoff through the shared Keychain and App Group. The widget Swift is
  shared with the Mac.
- **Verified:** Release simulator build with the expected App Intents metadata and entitlements; a
  simulator run showed the session handoff working; a signed archive built (nothing uploaded);
  focused tests and type checks. `pnpm audit --prod` passes with narrow overrides for the widget
  tooling's uuid and xmldom, and (added on #514) css-what 8.1.0 under react-native-svg's css-select.
- **Not verified:** no widget placed, no real glance seen in a widget, no Siri phrase spoken.

### New sender widget with Yes and No (#506)

- **Delivers:** a medium "New sender" widget on the Mac and iPhone that asks the inbox's
  new-sender question with No and Yes, offers Undo for ten minutes, and deletes nothing.
- **Verified:** Mac widget build and App Intents metadata, Swift unit tests for the request body,
  Undo window and heading, offline renders, iPhone simulator build.
- **Not verified:** no button tapped in a placed widget; whether "Answer a new sender" appears in
  Shortcuts from the iPhone widget extension.

### Waiting on widget and Siri reply drafts (#514)

- **Delivers:** a small and medium "Waiting on" widget on the Mac and iPhone whose rows open a reply
  for review, and "Draft a reply to…" saving a nohmi draft (reusing an unsent one) and opening it.
  Siri never sends.
- **Verified:** mobile tests for opening a reply, a saved draft and an already-sent draft from a
  link; Mac widget build and Swift tests; offline renders; iPhone simulator build.
- **Not verified:** Siri not spoken to and no widget row tapped on a device.

### Mail Focus filter and Shortcuts actions (#523)

- **Delivers:** an iPhone Mail Focus filter for accounts and how often Mail may interrupt, applied on
  the device through a `filter-criteria` value on every push; plain Shortcuts actions Get mail that
  needs me, Check mail now and Snooze thread, with no new Siri phrase. The Focus filter also
  builds into an App Intents extension (`apps/mobile/targets/intents`, bundle
  `app.personal-os.mobile.intents`), because iOS runs a Focus filter in the extension when nohmi
  isn't running; without it the widgets kept the previous Focus's accounts. Get mail that needs me
  refuses an older copy instead of returning it as current, returns up to six conversations with the
  total and whether some weren't listed, as properties a later Shortcuts action can read.
- **Verified:** API tests for the criteria on Mail and Finance pushes; type check; iPhone simulator
  build whose metadata lists the Focus filter and the three actions with two Siri phrases.
- **Not verified:** no Focus turned on, no filtered push received, actions not run in Shortcuts.
- **Apple developer portal (not yet done):** a device or TestFlight build needs an App ID for
  `app.personal-os.mobile.intents` (team 7J7HDVDCKQ) with App Groups (`group.app.personal-os.mobile`)
  and the shared Keychain group, and a provisioning profile for it, like the widgets extension's.

## Follow-ups not built

- A Mac Focus filter.
- A per-notification "can't wait" signal, so "Only when it can't wait" can do more than hold back
  new-mail pings.
- A Mac menu bar item for Mail.
- The ordinary iPhone and web composers still open a decision-owned draft from the Drafts list and
  then hit the 409 "Edit this reply from its Mail decision." on save; the drafts list's new
  `managedDecision` flag (#514, used by Siri) could route them to the decision instead.
- Control Center controls.
- A real-device check of every widget, Siri phrase, Focus filter and action on Cooper's iPhone.
- The Mac Mail widget loader (on main through #498) reads the snapshot's server and account, then
  the Keychain token for that server, with nothing tying the token to the account. A switch
  between those reads could show one account's Mail as another's. Mac widget writes (New sender
  answers and Undo) now confirm the token's account with `GET /v1/me` before sending, so only
  reads remain. The fix for reads needs the desktop app to write a token fingerprint into the
  snapshot, as the iPhone marker does. Not built.
