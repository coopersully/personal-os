// The iPhone App Intents extension, generated into the Xcode project by @bacons/apple-targets on
// every prebuild. iOS calls Mail's Focus filter here when a Focus changes while nohmi isn't
// running (WWDC22 "Meet Focus filters"); the filter writes the App Group the widgets read and
// reloads them. The files here are links to the app's and widgets' sources, so nothing is copied.
//
// The Keychain group is needed because choosing accounts for the filter lists them through the
// signed-in session, which iOS may do in this extension.

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => {
  const app = config.ios?.bundleIdentifier;
  if (!app) throw new Error("ios.bundleIdentifier is required for the intents target.");
  return {
    type: "app-intent",
    name: "NohmiIntents",
    displayName: "nohmi",
    bundleIdentifier: ".intents",
    deploymentTarget: "17.0",
    frameworks: ["AppIntents", "WidgetKit"],
    entitlements: {
      "com.apple.security.application-groups": [`group.${app}`],
      "keychain-access-groups": [`$(AppIdentifierPrefix)${app}`],
    },
  };
};
