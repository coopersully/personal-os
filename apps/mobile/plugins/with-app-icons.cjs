// Adds the alternate app icons to the generated Xcode project: one icon set each in the app's asset
// catalog, named in the build setting that makes Xcode list them in Info.plist. The app switches
// between picker icons through modules/app-icon. Archive copies promote a standalone alternate.
const fs = require("node:fs");
const path = require("node:path");
const { IOSConfig, withDangerousMod, withXcodeProject } = require("expo/config-plugins");
const catalog = require("../app-icons/catalog.json");
const workspaceIcons = require("../app-icons/standalone.json");

// Expo supplies Graphite. The workspace copies promote their own icon to primary after the build.
const alternates = [
  ...catalog.filter(({ id }) => id !== "Graphite").map(({ id }) => `AppIcon-${id}`),
  ...Object.values(workspaceIcons).map((name) => `AppIcon-${name}App`),
];

function writeIconSets(projectRoot, catalogPath) {
  for (const name of alternates) {
    const directory = path.join(catalogPath, `${name}.appiconset`);
    const filename = `${name}.png`;
    fs.mkdirSync(directory, { recursive: true });
    fs.copyFileSync(
      path.join(projectRoot, "app-icons", `${name.replace("AppIcon-", "")}.png`),
      path.join(directory, filename),
    );
    fs.writeFileSync(
      path.join(directory, "Contents.json"),
      `${JSON.stringify(
        {
          images: [{ filename, idiom: "universal", platform: "ios", size: "1024x1024" }],
          info: { author: "expo", version: 1 },
        },
        null,
        2,
      )}\n`,
    );
  }
}

/** Only the app's own configurations: the widgets and intents extensions have no icons. */
function nameAlternates(project) {
  const [, target] = IOSConfig.Target.findFirstNativeTarget(project);
  const configurations = IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
    project,
    target.buildConfigurationList,
  );
  for (const [, configuration] of configurations)
    configuration.buildSettings.ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES = `"${alternates.join(" ")}"`;
}

module.exports = function withAppIcons(config) {
  const written = withDangerousMod(config, [
    "ios",
    (next) => {
      const { platformProjectRoot, projectRoot } = next.modRequest;
      const name = IOSConfig.XcodeUtils.getProjectName(projectRoot);
      writeIconSets(projectRoot, path.join(platformProjectRoot, name, "Images.xcassets"));
      return next;
    },
  ]);
  return withXcodeProject(written, (next) => {
    nameAlternates(next.modResults);
    return next;
  });
};
module.exports.alternates = alternates;
module.exports.writeIconSets = writeIconSets;
