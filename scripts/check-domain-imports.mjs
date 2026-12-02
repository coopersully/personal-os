import { realpathSync } from "node:fs";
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

export function checkDomainImports(root) {
  const sourceDir = realpathSync(resolve(root, "packages/domain/src"));
  const config = resolve(sourceDir, "../tsconfig.json");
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
    const path = relative(sourceDir, realpathSync(target));
    return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path) && !testSource(path);
  }

  const errors = [];
  for (const file of ts.sys
    .readDirectory(sourceDir, extensions)
    .filter((file) => !testSource(file))) {
    const source = ts.createSourceFile(file, ts.sys.readFile(file), ts.ScriptTarget.Latest);
    function report(pos, specifier) {
      const { line } = source.getLineAndCharacterOfPosition(pos);
      errors.push(
        `${relative(root, file)}:${line + 1}: ${specifier} crosses the domain import boundary. Use a production domain module or a reviewed pure library; compose infrastructure in its owner.`,
      );
    }
    function visit(node) {
      const arg = moduleArgument(node);
      if (arg) {
        if (!ts.isStringLiteralLike(arg)) {
          report(arg.getStart(source), "A computed module specifier");
        } else {
          const spec = arg.text;
          const resolved = ts.resolveModuleName(
            spec,
            file,
            parsed.options,
            ts.sys,
            cache,
          ).resolvedModule;
          const library = resolved?.packageId?.name;
          const approved =
            resolved?.isExternalLibraryImport &&
            pureLibraries.has(library) &&
            (spec === library || spec.startsWith(`${library}/`));
          if (!approved && !(resolved && allowedTarget(resolved.resolvedFileName)))
            report(arg.getStart(source), spec);
        }
      }
      ts.forEachChild(node, visit);
    }
    for (const ref of source.referencedFiles) {
      const path = resolve(dirname(file), ref.fileName);
      if (!ts.sys.fileExists(path) || !allowedTarget(path)) report(ref.pos, ref.fileName);
    }
    for (const ref of source.typeReferenceDirectives) report(ref.pos, ref.fileName);
    visit(source);
  }
  return errors;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const errors = checkDomainImports(resolve(import.meta.dirname, ".."));
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log("Domain import boundaries passed.");
  }
}
