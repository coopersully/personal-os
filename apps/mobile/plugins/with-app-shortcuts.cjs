// Builds native/app-shortcuts into the app target. App Shortcuts (every workspace's Siri
// phrases) must be registered by the app itself; the widget extension cannot declare them. The
// Focus filter builds here for when the app is running and also into the App Intents extension
// (targets/intents), where iOS runs it while the app isn't.
const path = require("node:path");
const { IOSConfig, withXcodeProject } = require("expo/config-plugins");

const sources = [
  "native/app-shortcuts/MailShortcuts.swift",
  "native/app-shortcuts/CalendarShortcuts.swift",
  "native/app-shortcuts/MailFocusFilter.swift",
  "native/app-shortcuts/TodayShortcuts.swift",
  "native/app-shortcuts/FinanceShortcuts.swift",
  "native/app-shortcuts/NohmiShortcuts.swift",
];

module.exports = function withAppShortcuts(config) {
  return withXcodeProject(config, (next) => {
    const project = next.modResults;
    const { platformProjectRoot, projectRoot } = next.modRequest;
    const groupName = IOSConfig.XcodeUtils.getProjectName(projectRoot);
    for (const source of sources) {
      // Xcode resolves these source paths from the ios directory.
      const filepath = path.relative(platformProjectRoot, path.join(projectRoot, source));
      if (!project.hasFile(filepath))
        IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName, project });
    }
    return next;
  });
};
module.exports.sources = sources;
