// Metro resolution rules that let the Expo project bundle shared workspace sources.
const { existsSync } = require("node:fs");
const { dirname, join, resolve } = require("node:path");

const appRoot = resolve(__dirname, "..");
const workspaceRoot = resolve(appRoot, "../..");
const webSourceRoot = join(workspaceRoot, "apps/web/src");

// Metro passes native paths, which use `\` on Windows. Compare them with `/` everywhere.
const slashed = (path) => path.replaceAll("\\", "/");
const mobileRoot = `${slashed(appRoot)}/`;
const packagesRoot = `${slashed(join(workspaceRoot, "packages"))}/`;
const webRoot = `${slashed(join(workspaceRoot, "apps/web"))}/`;

// One React renderer per bundle. Shared web sources and their dependencies otherwise resolve
// the web app's own React copy, and hooks fail across the two instances.
const singletonPackages = ["react", "react-dom"];

function isSingleton(moduleName) {
  return singletonPackages.some((name) => moduleName === name || moduleName.startsWith(`${name}/`));
}

/** Maps a NodeNext `.js` specifier to the TypeScript source that exists beside it. */
function typeScriptSource(absoluteSpecifier) {
  if (!absoluteSpecifier.endsWith(".js")) return null;
  const stem = absoluteSpecifier.slice(0, -3);
  for (const extension of [".ts", ".tsx"]) {
    if (existsSync(`${stem}${extension}`)) return `${stem}${extension}`;
  }
  return null;
}

/**
 * Returns the specifier Metro should resolve instead, or null to keep the original.
 * `originModulePath` is the importing file; relative results are absolute paths.
 */
function rewriteSpecifier(originModulePath, moduleName) {
  const origin = slashed(originModulePath);
  const fromWeb = origin.startsWith(webRoot);
  const fromShared = fromWeb || origin.startsWith(packagesRoot);
  if (fromWeb && (moduleName === "@" || moduleName.startsWith("@/"))) {
    // The web app's `@/` alias (apps/web/vite.config.ts and tsconfig paths).
    const target = join(webSourceRoot, moduleName.slice(2));
    return typeScriptSource(target) ?? target;
  }
  if (fromShared && moduleName.startsWith(".")) {
    return typeScriptSource(resolve(dirname(originModulePath), moduleName));
  }
  return null;
}

// The web UI is a web-only dependency. Expo Router's native route context still includes
// `.web.tsx` route files, so keep the DOM web UI out of native bundles entirely.
const webOnlyModules = new Set(["@personal-os/web/expo-host", "@personal-os/web/renderer"]);

// Web exports tree-shake the production graph (scripts/export-app.mjs). Two kinds of package
// source do not survive it, so the web bundle takes another build of the same version:
//
// - d3-format and d3-time-format declare `export var timeParse;` and assign it from a function.
//   Metro drops the unused declaration but keeps the assignment, and the Finance charts threw
//   "timeParse is not defined". Their UMD builds are CommonJS, which Metro does not shake.
// - zod's `z` namespace re-exports every locale (270 KiB), which Metro cannot shake through a
//   namespace object. Only English is ever configured (zod/v4/classic/schemas.js imports it
//   directly), so `z.locales` keeps `en` alone.
const umdBuilds = new Map([
  ["d3-format", "dist/d3-format.js"],
  ["d3-time-format", "dist/d3-time-format.js"],
]);
const zodLocales = join(__dirname, "zod-locales.js");
const zodOrigin = join(workspaceRoot, "packages/domain/package.json");

/** Returns the web replacement for a resolved package file, or null to keep it. */
function webBuildFor(moduleName, filePath) {
  const file = slashed(filePath);
  const umd = umdBuilds.get(moduleName);
  const sourceEntry = `/node_modules/${moduleName}/src/index.js`;
  if (umd && file.endsWith(sourceEntry)) {
    return join(filePath.slice(0, -"src/index.js".length), umd);
  }
  if (
    moduleName === "../locales/index.js" &&
    /\/node_modules\/zod\/v4\/locales\/index\.js$/.test(file)
  ) {
    return zodLocales;
  }
  return null;
}

function createResolveRequest() {
  const appOrigin = join(appRoot, "package.json");
  const resolveWeb = (context, moduleName, platform) => {
    const resolution = context.resolveRequest(context, moduleName, platform);
    const replacement =
      resolution.type === "sourceFile" ? webBuildFor(moduleName, resolution.filePath) : null;
    return replacement ? { type: "sourceFile", filePath: replacement } : resolution;
  };
  return (context, moduleName, platform) => {
    if (platform !== "web" && webOnlyModules.has(moduleName)) return { type: "empty" };
    if (platform === "web" && context.originModulePath === zodLocales) {
      return context.resolveRequest(
        { ...context, originModulePath: zodOrigin },
        moduleName,
        platform,
      );
    }
    if (isSingleton(moduleName) && !slashed(context.originModulePath).startsWith(mobileRoot)) {
      return context.resolveRequest(
        { ...context, originModulePath: appOrigin },
        moduleName,
        platform,
      );
    }
    const rewritten = rewriteSpecifier(context.originModulePath, moduleName);
    if (platform === "web" && !rewritten) return resolveWeb(context, moduleName, platform);
    return context.resolveRequest(context, rewritten ?? moduleName, platform);
  };
}

module.exports = {
  createResolveRequest,
  isSingleton,
  rewriteSpecifier,
  typeScriptSource,
  webBuildFor,
};
