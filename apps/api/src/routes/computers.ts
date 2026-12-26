import { readFile } from "node:fs/promises";
import {
  answerComputerQuestionSchema,
  computerReportSchema,
  icloudNamesSchema,
  idSchema,
  pairComputerSchema,
  runComputerActionSchema,
  setComputerAccessSchema,
  updateComputerSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import type { createComputerService } from "../computers/service.js";
import { AppError } from "../errors.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, personOrDirectedAgent, requireHuman } from "./support.js";

type Computers = ReturnType<typeof createComputerService>;

/** The person's computers. An app the person directs sees the ones they turned on for it. */
export function registerComputerRoutes({
  app,
  computers,
  mutationContext,
}: {
  app: Hono<AppEnv>;
  computers: Computers;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
}) {
  const base = "/v1/computers";
  const directed = personOrDirectedAgent();
  for (const path of [base, `${base}/*`])
    app.use(path, async (c, next) => {
      c.header("Cache-Control", "private, no-store");
      await next();
    });
  const id = (c: Context<AppEnv>) => idSchema.parse(c.req.param("id"));
  app.get(base, directed, async (c) => c.json(await computers.overview(c.get("principal"))));
  app.post(`${base}/pairings`, directed, async (c) =>
    c.json(await computers.startPairing(mutationContext(c)), 201),
  );
  app.post(`${base}/answers`, requireHuman, async (c) =>
    c.json(
      await computers.answer(mutationContext(c), await parseBody(c, answerComputerQuestionSchema)),
    ),
  );
  app.patch(`${base}/:id`, requireHuman, async (c) =>
    c.json(
      await computers.update(mutationContext(c), id(c), await parseBody(c, updateComputerSchema)),
    ),
  );
  app.delete(`${base}/:id`, requireHuman, async (c) =>
    c.json(await computers.remove(mutationContext(c), id(c))),
  );
  app.put(`${base}/:id/access`, requireHuman, async (c) =>
    c.json(
      await computers.setAccess(
        mutationContext(c),
        id(c),
        await parseBody(c, setComputerAccessSchema),
      ),
    ),
  );
  app.post(`${base}/:id/actions`, directed, async (c) =>
    c.json(
      {
        action: await computers.run(
          mutationContext(c),
          id(c),
          await parseBody(c, runComputerActionSchema),
        ),
      },
      202,
    ),
  );
}

/** The scripts a computer runs. They hold no secret, so anyone may read them. */
const scripts = {
  "setup/macos": "setup-macos.sh",
  "setup/windows": "setup-windows.ps1",
  "reporter/macos": "reporter-macos.js",
  "reporter/windows": "reporter-windows.ps1",
} as const;

/**
 * What a computer itself calls, with a token that opens nothing else. Nobody is signed in here, so
 * these stand outside the signed-in routes and carry their own limits.
 */
export function registerComputerReportRoutes({
  app,
  apiBaseUrl,
  computers,
  scriptFolder,
}: {
  app: Hono<AppEnv>;
  apiBaseUrl: string;
  computers: Pick<Computers, "icloudNames" | "pair" | "report">;
  scriptFolder: URL;
}) {
  const base = "/v1/computer-reports";
  const upTo = (maxSize: number) =>
    bodyLimit({
      maxSize,
      onError: () => {
        throw new HTTPException(413, { message: "This report is too large." });
      },
    });
  const limit = upTo(128 * 1024);
  const tokenOf = (c: Context<AppEnv>) => {
    const authorization = c.req.header("authorization");
    if (!authorization?.startsWith("Computer "))
      throw new AppError("unauthorized", "This computer is no longer in nohmi.");
    return authorization.slice("Computer ".length).trim();
  };
  for (const [path, file] of Object.entries(scripts))
    app.get(`${base}/${path}`, async (c) => {
      const text = await readFile(new URL(file, scriptFolder), "utf8");
      return c.text(text.replaceAll("__NOHMI_API__", apiBaseUrl.replace(/\/$/, "")), 200, {
        "Cache-Control": "no-store",
      });
    });
  app.post(`${base}/pair`, limit, async (c) =>
    c.json(await computers.pair(await parseBody(c, pairComputerSchema), c.get("requestId")), 201),
  );
  app.post(base, limit, async (c) =>
    c.json(await computers.report(tokenOf(c), await parseBody(c, computerReportSchema))),
  );
  // A thousand names at a time, each up to a kilobyte and twice that once written as JSON.
  app.post(`${base}/icloud-names`, upTo(4 * 1024 * 1024), async (c) => {
    await computers.icloudNames(tokenOf(c), await parseBody(c, icloudNamesSchema));
    return c.body(null, 204);
  });
}
