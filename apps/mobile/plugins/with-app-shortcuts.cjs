// Builds native/app-shortcuts into the app target. App Shortcuts (Mail's two Siri phrases and
// Today's three) must be registered by the app itself; the widget extension cannot declare them.
const path = require("node:path");
const { IOSConfig, withXcodeProject } = require("expo/config-plugins");

const sources = [
  "native/app-shortcuts/MailShortcuts.swift",
  "native/app-shortcuts/TodayShortcuts.swift",
  "native/app-shortcuts/NohmiShortcuts.swift",
];

function withAppShortcuts(config) {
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
}

module.exports = withAppShortcuts;
module.exports.sources = sources;
