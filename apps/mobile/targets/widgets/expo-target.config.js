// The iPhone widget extension, generated into the Xcode project by @bacons/apple-targets on every
// prebuild. Files in `_shared` also build into the app, so Siri and widgets read Mail the same way.
// The App Group and Keychain group derive from the app's bundle ID; app.config.ts derives the
// same values for the app itself.

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => {
  const app = config.ios?.bundleIdentifier;
  if (!app) throw new Error("ios.bundleIdentifier is required for the widget target.");
  // The Mail workspace color from @personal-os/design-tokens (workspaceMail).
  const mail = { color: "#d4005a", darkColor: "#ff84b5" };
  const today = { color: "#202024", darkColor: "#fafafa" };
  // The Calendar workspace color from @personal-os/design-tokens (workspaceCalendar).
  const calendar = { color: "#005be6", darkColor: "#78aaff" };
  // The Tasks workspace color (workspaceTasks), for the today checklist.
  const tasks = { color: "#7928ff", darkColor: "#b69aff" };
  // The Finances workspace color (workspaceFinances).
  const finances = { color: "#007f3d", darkColor: "#71d5a0" };
  return {
    type: "widget",
    name: "NohmiWidgets",
    displayName: "nohmi",
    bundleIdentifier: ".widgets",
    deploymentTarget: "17.0",
    frameworks: ["SwiftUI", "WidgetKit", "AppIntents", "ActivityKit"],
    colors: {
      $accent: mail,
      MailAccent: mail,
      CalendarAccent: calendar,
      TodayAccent: today,
      TasksAccent: tasks,
      FinancesAccent: finances,
    },
    entitlements: {
      "com.apple.security.application-groups": [`group.${app}`],
      "keychain-access-groups": [`$(AppIdentifierPrefix)${app}`],
    },
  };
};
