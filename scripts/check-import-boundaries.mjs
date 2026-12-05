import { readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

const pureLibraries = new Set(["zod", "libphonenumber-js"]);
const extensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];

function testSource(path) {
  return /(?:^|[/\\])__tests__[/\\]|\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path);
}

function moduleArgument(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
  if (ts.isExternalModuleReference(node)) return node.expression;
  if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
    return node.argument.literal;
  if (ts.isCallExpression(node)) {
    const callee = node.expression;
    if (
      callee.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(callee) && callee.text === "require")
    )
      return node.arguments[0];
  }
}

const clientPackages = new Set([
  "@personal-os/api-client",
  "@personal-os/client-features",
  "@personal-os/design-tokens",
  "@personal-os/domain",
  "@personal-os/ui",
]);
// Generated design-token outputs are renderer-specific: each renderer reads only its own.
const rendererOnlyExports = new Map([
  ["@personal-os/design-tokens/native", "apps/mobile"],
  ["@personal-os/design-tokens/web", "apps/web"],
  ["@personal-os/design-tokens/web.css", "apps/web"],
]);
const transportPolicies = new Set([
  "apps/mobile/src/features/auth/session.ts",
  "apps/web/src/features/settings/dev/data-state-preview.tsx",
]);

function within(parent, file) {
  const path = relative(parent, file);
  return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

export function checkImports(repositoryRoot, directory) {
  const root = realpathSync(repositoryRoot);
  const owner = realpathSync(resolve(root, directory));
  const domain = directory === "packages/domain";
  const sourceDir = resolve(owner, "src");
  const manifest = JSON.parse(readFileSync(resolve(owner, "package.json"), "utf8"));
  const config = resolve(owner, "tsconfig.json");
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic(error) {
        throw new Error(ts.flattenDiagnosticMessageText(error.messageText, "\n"));
      },
    },
  );
  if (parsed.errors.length)
    throw new Error(ts.flattenDiagnosticMessageText(parsed.errors[0].messageText, "\n"));
  const cache = ts.createModuleResolutionCache(
    dirname(config),
    ts.sys.useCaseSensitiveFileNames ? (s) => s : (s) => s.toLowerCase(),
    parsed.options,
  );
  function allowedTarget(target) {
    const file = realpathSync(target);
    return within(domain ? sourceDir : owner, file) && !testSource(file);
  }

  function allowedImport(spec, resolved, file, mode) {
    const target = resolved && realpathSync(resolved.resolvedFileName);
    if (domain) {
      const library = resolved?.packageId?.name;
      return (
        (resolved?.isExternalLibraryImport &&
          pureLibraries.has(library) &&
          (spec === library || spec.startsWith(`${library}/`))) ||
        (target && allowedTarget(target))
      );
    }
    if (spec.startsWith("@personal-os/")) {
      const name = spec.split("/").slice(0, 2).join("/");
      const bridge = directory === "apps/mobile" && name === "@personal-os/web";
      // NodeNext and Bundler both honor the installed package's conditional exports.
      return (
        (clientPackages.has(name) || bridge) &&
        manifest.dependencies?.[name] &&
        exportedResolution(name, spec, file, target, mode)
      );
    }
    if (
      target &&
      (within(resolve(root, "apps"), target) || within(resolve(root, "packages"), target))
    ) {
      return allowedTarget(target);
    }
    if (spec.startsWith(".") || isAbsolute(spec)) {
      // Metro can resolve platform-specific files and images that TypeScript cannot.
      const candidate = target ?? resolve(dirname(file), spec);
      return within(owner, candidate) && !testSource(candidate);
    }
    return !target || !within(root, target) || within(resolve(root, "node_modules"), target);
  }

  const manifests = new Map();
  const exportOptions = {
    ...parsed.options,
    paths: undefined,
    baseUrl: undefined,
    resolvePackageJsonExports: true,
  };
  const exportCache = ts.createModuleResolutionCache(owner, (name) => name, exportOptions);
  function exportedResolution(name, spec, file, target, mode) {
    if (!manifests.has(name)) {
      manifests.set(
        name,
        JSON.parse(
          readFileSync(
            resolve(
              root,
              name === "@personal-os/web" ? "apps" : "packages",
              name.split("/")[1],
              "package.json",
            ),
            "utf8",
          ),
        ),
      );
    }
    if (!manifests.get(name).exports || !target) return false;
    const declared = ts.resolveModuleName(
      spec,
      file,
      exportOptions,
      ts.sys,
      exportCache,
      undefined,
      mode,
    ).resolvedModule;
    return (
      declared?.isExternalLibraryImport &&
      declared.packageId?.name === name &&
      realpathSync(declared.resolvedFileName) === target
    );
  }

  const errors = [];
  const files = ts.sys.readDirectory(sourceDir, extensions);
  if (!domain) {
    files.push(...ts.sys.readDirectory(resolve(owner, "types"), [".d.ts", ".d.cts", ".d.mts"]));
  }
  for (const file of files.filter((file) => !testSource(file))) {
    const source = ts.createSourceFile(
      file,
      ts.sys.readFile(file),
      {
        languageVersion: ts.ScriptTarget.Latest,
        impliedNodeFormat: ts.getImpliedNodeFormatForFile(file, cache, ts.sys, parsed.options),
      },
      true,
    );
    function report(
      pos,
      specifier,
      guidance = domain
        ? "Use a production domain module or a reviewed pure library."
        : "Use the typed API client for authenticated operations and declared workspace exports for shared code.",
    ) {
      const { line } = source.getLineAndCharacterOfPosition(pos);
      errors.push(
        `${relative(root, file)}:${line + 1}: ${specifier} crosses the import boundary. ${guidance}`,
      );
    }
    const inspectRoutes =
      !domain && !transportPolicies.has(relative(root, file).split(sep).join("/"));
    function visit(node) {
      if (
        inspectRoutes &&
        (ts.isStringLiteralLike(node) ||
          ts.isTemplateHead(node) ||
          ts.isTemplateMiddle(node) ||
          ts.isTemplateTail(node)) &&
        /(?:^|https?:\/\/[^/]+)\/v1(?:[/?#]|$)/.test(node.text)
      ) {
        report(
          node.getStart(source),
          node.text,
          "Put the product endpoint in @personal-os/api-client and call its typed method.",
        );
      }
      const arg = moduleArgument(node);
      if (arg) {
        if (!ts.isStringLiteralLike(arg)) {
          report(arg.getStart(source), "A computed module specifier");
        } else {
          const spec = arg.text;
          const mode = ts.getModeForUsageLocation(source, arg, parsed.options);
          const resolved = ts.resolveModuleName(
            spec,
            file,
            parsed.options,
            ts.sys,
            cache,
            undefined,
            mode,
          ).resolvedModule;
          const renderer = rendererOnlyExports.get(spec);
          if (renderer && renderer !== directory) {
            report(
              arg.getStart(source),
              spec,
              `Only ${renderer} may read this renderer-specific design-token output.`,
            );
          } else if (!allowedImport(spec, resolved, file, mode)) {
            report(arg.getStart(source), spec);
          }
        }
      }
      ts.forEachChild(node, visit);
    }
    for (const ref of source.referencedFiles) {
      const path = resolve(dirname(file), ref.fileName);
      if (!ts.sys.fileExists(path) || !allowedTarget(path)) report(ref.pos, ref.fileName);
    }
    for (const ref of source.typeReferenceDirectives) {
      if (domain || ref.fileName.startsWith("@personal-os/")) report(ref.pos, ref.fileName);
    }
    visit(source);
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const roots = process.argv.includes("--domain")
    ? ["packages/domain"]
    : ["packages/domain", "apps/web", "apps/mobile", "apps/mcp"];
  const errors = roots.flatMap((dir) => checkImports(resolve(import.meta.dirname, ".."), dir));
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("Import boundaries passed.");
  }
}
