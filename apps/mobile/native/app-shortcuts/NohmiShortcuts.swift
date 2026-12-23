import AppIntents

// Every Siri phrase the app registers, in one place: an app has exactly one AppShortcutsProvider
// and at most ten App Shortcuts. Mail, Calendar and Finances each own two, Today owns three. Each phrase names the app
// through `\(.applicationName)`, which Siri reads as "nohmi" (the app's display name).
// src/features/widgets/app-shortcuts.test.ts holds this list to exactly these nine.

struct NohmiShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    // Mail
    AppShortcut(
      intent: WhatNeedsMeIntent(), phrases: ["What needs me in \(.applicationName)?"],
      shortTitle: "What needs me?", systemImageName: "tray")
    AppShortcut(
      intent: DraftReplyIntent(), phrases: ["Draft a reply to \(\.$person) in \(.applicationName)"],
      shortTitle: "Draft a reply", systemImageName: "arrowshape.turn.up.left")
    // Calendar
    AppShortcut(
      intent: WhatsNextIntent(), phrases: ["What's next in \(.applicationName)?"],
      shortTitle: "What's next?", systemImageName: "calendar")
    AppShortcut(
      intent: WhenAmIFreeIntent(), phrases: ["When am I free today in \(.applicationName)?"],
      shortTitle: "When am I free?", systemImageName: "clock")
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
    // Finances
    AppShortcut(
      intent: AmIOkayIntent(),
      phrases: [
        "Am I okay in \(.applicationName)?", "How much do I have left in \(.applicationName)?",
      ],
      shortTitle: "Am I okay?", systemImageName: "dollarsign.circle")
    AppShortcut(
      intent: CanIAffordIntent(), phrases: ["Can I afford this in \(.applicationName)?"],
      shortTitle: "Can I afford this?", systemImageName: "cart")
  }
}
