import type { ConfigContext, ExpoConfig } from "expo/config";

const remindersUse =
  "Copy open reminders into your nohmi Tasks Inbox once. Your Apple reminders stay unchanged.";

export default ({ config }: ConfigContext): ExpoConfig => {
  const environment = process.env.PERSONAL_OS_APNS_ENVIRONMENT;
  if (environment !== undefined && environment !== "sandbox" && environment !== "production")
    throw new Error("PERSONAL_OS_APNS_ENVIRONMENT must be sandbox or production.");
  // Universal Links: a signed build claims record links on its HTTPS web origin. Development
  // builds without that origin keep no associated-domains entitlement.
  const appUrl = process.env.EXPO_PUBLIC_APP_URL;
  const linkHost = appUrl?.startsWith("https://") ? new URL(appUrl).host : null;
  // Links sent while the app was at an earlier address still open in the production app.
  const linkHosts =
    linkHost === "app.nohmi.xyz" ? [linkHost, "nohmi.xyz", "nohmi.coopersully.me"] : [linkHost];
  // Widgets and Siri read the session the app shares through these groups. The widget target
  // (targets/widgets) derives the same values from the bundle ID.
  const bundleIdentifier = config.ios?.bundleIdentifier;
  if (!bundleIdentifier) throw new Error("ios.bundleIdentifier is required.");
  const appGroup = `group.${bundleIdentifier}`;
  const keychainGroup = `$(AppIdentifierPrefix)${bundleIdentifier}`;
  return {
    ...config,
    name: config.name ?? "nohmi",
    slug: config.slug ?? "personal-os",
    extra: { ...config.extra, apnsEnvironment: environment ?? null },
    ios: {
      ...config.ios,
      ...(linkHost ? { associatedDomains: linkHosts.map((host) => `applinks:${host}`) } : {}),
      infoPlist: {
        ...config.ios?.infoPlist,
        PersonalOsAppGroup: appGroup,
        PersonalOsKeychainAccessGroup: keychainGroup,
        // The one-time copy setup offers (modules/reminder-import).
        NSRemindersFullAccessUsageDescription: remindersUse,
        NSRemindersUsageDescription: remindersUse,
        // The due ritual's Live Activity (modules/ritual-activity, drawn by targets/widgets).
        NSSupportsLiveActivities: true,
        // Lets nohmi ask iOS which of its workspace apps are here (scripts/workspace-apps.mjs).
        LSApplicationQueriesSchemes: [
          ...((config.ios?.infoPlist?.LSApplicationQueriesSchemes as string[] | undefined) ?? []),
          ...["mail", "tasks", "calendar", "finances", "notes"].map((app) => `personal-os-${app}`),
        ],
        // Notifications that show a workspace's icon or a sender (targets/notifications).
        NSUserActivityTypes: ["INSendMessageIntent"],
      },
      entitlements: {
        ...config.ios?.entitlements,
        "com.apple.security.application-groups": [appGroup],
        // The app's own identifier group, so its existing Keychain items keep their default group.
        "keychain-access-groups": [keychainGroup],
        "com.apple.developer.usernotifications.communication": true,
        // A broken connection shows through a Focus or a scheduled summary, where the person allows it.
        "com.apple.developer.usernotifications.time-sensitive": true,
        ...(environment
          ? { "aps-environment": environment === "sandbox" ? "development" : "production" }
          : {}),
      },
    },
  };
};
