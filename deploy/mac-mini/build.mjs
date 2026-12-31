#!/usr/bin/env node
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, statfsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { run } from "./commands.mjs";
import { validateDockerHost } from "./compose.mjs";
import { writePrivate } from "./safety.mjs";

// Build clean committed source, never an operator's ignored .env or dirty tree.
process.umask(0o077);
const apiOrigin = "https://api.nohmi.xyz";
let temporary;
try {
  const [revision, output, ...options] = process.argv.slice(2);
  if (!/^[a-f0-9]{40}$/.test(revision) || !output || existsSync(output))
    throw new Error("Supply a full existing commit and a new private image-manifest path.");
  if (
    options.length &&
    (options.length !== 4 || options[0] !== "--repository" || options[2] !== "--docker-host")
  )
    throw new Error(
      "Optional arguments must be --repository ABSOLUTE_PATH --docker-host DEDICATED_SOCKET.",
    );
  const repository = resolve(options[1] ?? new URL("../..", import.meta.url).pathname);
  const dockerHost = options[3] ?? process.env.DOCKER_HOST;
  validateDockerHost(dockerHost);
  const env = { ...process.env, DOCKER_HOST: dockerHost };
  delete env.DOCKER_CONTEXT;
  if ((await run("git", ["-C", repository, "rev-parse", `${revision}^{commit}`])) !== revision)
    throw new Error("Release must resolve to the exact supplied commit.");
  // The live database's virtual disk grows on this same volume, so never build it full.
  const { bavail, bsize } = statfsSync(tmpdir());
  if (bavail * bsize < 6 * 1024 ** 3)
    throw new Error("Building needs 6 GiB free on the host; the live release is unchanged.");
  // Query the dedicated engine, which may differ from the controller CPU.
  const platform = await run(
    "docker",
    ["--host", dockerHost, "version", "--format", "{{.Server.Os}}/{{.Server.Arch}}"],
    { env, timeout: 30_000 },
  );
  if (!["linux/arm64", "linux/amd64"].includes(platform))
    throw new Error("The dedicated builder requires ARM64 or AMD64 Linux containers.");
  // macOS reaches its temporary folder through a link. A script that checks whether it is the
  // program being run compares real paths, and would otherwise exit without doing anything.
  temporary = realpathSync(mkdtempSync(join(tmpdir(), "personal-os-release-build-")));
  const source = join(temporary, "source");
  mkdirSync(source);
  const archive = join(temporary, "source.tar");
  await run("git", ["-C", repository, "archive", revision], { output: archive });
  // Preserve Git's executable/read permissions despite our private host umask.
  // Nginx runs unprivileged and must read its root-owned copied configuration.
  await run("tar", ["-xpf", archive, "-C", source]);
  // The web export is built here, not in the engine's VM: Metro needs about 5 GB, more than
  // the VM that also runs the live services has.
  const web = join(temporary, "web");
  // Metro caches about 265 MB per build under TMPDIR, so it goes where the cleanup below reaches.
  const cache = join(temporary, "cache");
  mkdirSync(cache);
  const buildEnv = {
    ...env,
    CI: "1",
    COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
    EXPO_PUBLIC_API_BASE_URL: apiOrigin,
    EXPO_PUBLIC_API_URL: apiOrigin,
    EXPO_PUBLIC_APP_URL: "https://app.nohmi.xyz",
    NODE_OPTIONS: "--max-old-space-size=4096",
    TMPDIR: cache,
  };
  console.log(`Building the web export from ${revision}.`);
  // Corepack picks the pnpm version pinned by the folder it runs in, not by `--dir`.
  await run("corepack", ["pnpm", "install", "--frozen-lockfile"], {
    cwd: source,
    env: buildEnv,
    timeout: 1_800_000,
  });
  await run(
    process.execPath,
    [
      join(source, "scripts/build-web-release.mjs"),
      "--target",
      "production",
      "--revision",
      revision,
      "--output",
      web,
      "--max-workers",
      "2",
    ],
    { cwd: source, env: buildEnv, timeout: 1_800_000 },
  );
  // Nginx runs unprivileged and must read these files despite our private host umask.
  await run("chmod", ["-R", "a+rX", web]);
  rmSync(join(source, "node_modules"), { recursive: true, force: true });
  const images = {};
  for (const name of ["api", "mcp", "web"]) {
    console.log(`Building ${name} from ${revision} (private output capture).`);
    const tag = `personal-os-local/${name}:${revision}`;
    await run(
      "docker",
      [
        "--host",
        dockerHost,
        "build",
        "--platform",
        platform,
        "--target",
        name,
        "--label",
        `org.opencontainers.image.revision=${revision}`,
        "--build-arg",
        `VITE_API_BASE_URL=${apiOrigin}`,
        // Serve the export built above instead of the Dockerfile's own `web-export` stage.
        ...(name === "web" ? ["--build-context", `web-export=${web}`] : []),
        "--build-arg",
        `PERSONAL_OS_RELEASE_SHA=${revision}`,
        "-t",
        tag,
        source,
      ],
      { env, timeout: 3_600_000 },
    );
    images[name] = await run(
      "docker",
      ["--host", dockerHost, "image", "inspect", tag, "--format", "{{.Id}}"],
      { env },
    );
  }
  writePrivate(
    resolve(output),
    JSON.stringify({ revision, images, builtAt: new Date().toISOString() }, null, 2),
  );
  console.log("Application images built; private image manifest recorded.");
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (temporary) rmSync(temporary, { recursive: true });
}
