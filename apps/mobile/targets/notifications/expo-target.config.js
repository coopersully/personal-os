// The iPhone notification service extension, generated into the Xcode project by
// @bacons/apple-targets on every prebuild. iOS runs it when a push arrives, before showing it, and
// it adds the workspace's icon or the picture of whoever wrote. The pictures in `assets` are drawn
// by scripts/generate-app-icons.mjs.
//
// The Keychain group is needed because the app keeps the key that opens a sender there
// (src/features/notifications/alert-key.ts).

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => {
  const app = config.ios?.bundleIdentifier;
  if (!app) throw new Error("ios.bundleIdentifier is required for the notifications target.");
  return {
    type: "notification-service",
    name: "NohmiNotifications",
    displayName: "nohmi",
    bundleIdentifier: ".notifications",
    deploymentTarget: "17.0",
    frameworks: ["UserNotifications", "Intents", "UIKit", "CryptoKit"],
    entitlements: {
      "keychain-access-groups": [`$(AppIdentifierPrefix)${app}`],
    },
  };
};
