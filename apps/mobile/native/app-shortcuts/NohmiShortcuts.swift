import AppIntents

// Every Siri phrase the app registers, in one place: an app has exactly one AppShortcutsProvider
// and at most ten App Shortcuts. Mail owns two, Today owns three. Each phrase names the app
// through `\(.applicationName)`, which Siri reads as "nohmi" (the app's display name).
// src/features/widgets/app-shortcuts.test.ts holds this list to exactly these five.

struct NohmiShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    // Mail
    AppShortcut(
      intent: WhatNeedsMeIntent(), phrases: ["What needs me in \(.applicationName)?"],
      shortTitle: "What needs me?", systemImageName: "tray")
    AppShortcut(
      intent: DraftReplyIntent(), phrases: ["Draft a reply to \(\.$person) in \(.applicationName)"],
      shortTitle: "Draft a reply", systemImageName: "arrowshape.turn.up.left")
    // Today
    AppShortcut(
      intent: WhatNeedsMeTodayIntent(), phrases: ["What needs me today in \(.applicationName)?"],
      shortTitle: "What needs me today?", systemImageName: "sun.max")
    AppShortcut(
      intent: PlayBriefingIntent(), phrases: ["Play my \(.applicationName) briefing"],
      shortTitle: "Play my briefing", systemImageName: "play.circle")
    AppShortcut(
      intent: AddToNohmiIntent(), phrases: ["Add to \(.applicationName)"],
      shortTitle: "Add to nohmi", systemImageName: "plus.circle")
  }
}
