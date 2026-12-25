import {
  answerCloudQuestionInputSchema,
  changeCloudFilesInputSchema,
  connectCloudInputSchema,
  idSchema,
  searchCloudFilesInputSchema,
  updateCloudAccountInputSchema,
} from "@personal-os/domain";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { z } from "zod";
import type { createCloudStorageFilesService } from "../cloud-storage-files-service.js";
import type { createCloudStorageService } from "../cloud-storage-service.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, personOrDirectedAgent, requireHuman } from "./support.js";

const base = "/v1/cloud-storage";

/**
 * Connecting, answering and access stay with the person. An agent they direct sees the accounts
 * they turned on for it, and changes files there only through a recorded request with Undo.
 */
export function registerCloudStorageRoutes({
  app,
  changesWaiting,
  files,
  mutationContext,
  readingWaiting,
  storage,
}: {
  app: Hono<AppEnv>;
  changesWaiting: () => void;
  files: ReturnType<typeof createCloudStorageFilesService>;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
  readingWaiting: () => void;
  storage: ReturnType<typeof createCloudStorageService>;
}): void {
  const fresh: MiddlewareHandler<AppEnv> = async (c, next) => {
    c.header("Cache-Control", "private, no-store");
    await next();
  };
  app.use(base, fresh);
  app.use(`${base}/*`, fresh);
  const reads = personOrDirectedAgent("storage:read");
  const writes = personOrDirectedAgent("storage:write");
  const idOf = (c: Context<AppEnv>, name = "id") => idSchema.parse(c.req.param(name));
  const everything = async (c: Context<AppEnv>) =>
    c.json(await storage.overview(c.get("principal")));

  app.get(base, reads, everything);
  app.post(`${base}/connect`, requireHuman, async (c) =>
    c.json({
      url: await storage.connect(
        c.get("principal").userId,
        await parseBody(
          c,
          z.unknown().transform((input) => connectCloudInputSchema.parse(input)),
        ),
      ),
    }),
  );
  app.post(`${base}/icloud`, requireHuman, async (c) => {
    await storage.addICloud(mutationContext(c));
    return everything(c);
  });
  app.post(`${base}/refresh`, reads, async (c) => {
    await storage.refresh(c.get("principal").userId);
    readingWaiting();
    return c.body(null, 202);
  });
  app.patch(`${base}/accounts/:id`, requireHuman, async (c) => {
    await storage.update(
      idOf(c),
      await parseBody(c, updateCloudAccountInputSchema),
      mutationContext(c),
    );
    return everything(c);
  });
  app.delete(`${base}/accounts/:id`, requireHuman, async (c) => {
    await storage.disconnect(idOf(c), mutationContext(c));
    return everything(c);
  });
  app.post(`${base}/accounts/:id/answers`, requireHuman, async (c) => {
    await storage.answer(
      idOf(c),
      await parseBody(c, answerCloudQuestionInputSchema),
      mutationContext(c),
    );
    return everything(c);
  });
  app.delete(`${base}/accounts/:id/answers/:kind`, requireHuman, async (c) => {
    const kind = answerCloudQuestionInputSchema.shape.kind.parse(c.req.param("kind"));
    await storage.takeBackAnswer(c.get("principal").userId, idOf(c), kind);
    return everything(c);
  });

  app.get(`${base}/files`, reads, async (c) =>
    c.json(
      await files.search(c.get("principal"), searchCloudFilesInputSchema.parse(c.req.query())),
    ),
  );
  app.get(`${base}/accounts/:id/file`, reads, async (c) =>
    c.json(
      await files.open(mutationContext(c), idOf(c), z.string().min(1).parse(c.req.query("file"))),
    ),
  );
  app.post(`${base}/changes`, writes, async (c) => {
    const change = await files.request(
      mutationContext(c),
      await parseBody(c, changeCloudFilesInputSchema),
    );
    if (change.status === "waiting") changesWaiting();
    return c.json({ change }, 202);
  });
  app.get(`${base}/changes/:id`, reads, async (c) =>
    c.json({ change: await files.change(c.get("principal"), idOf(c)) }),
  );
  app.post(`${base}/changes/:id/answer`, requireHuman, async (c) => {
    const { yes } = await parseBody(c, z.strictObject({ yes: z.boolean() }));
    await files.answer(mutationContext(c), idOf(c), yes);
    if (yes) changesWaiting();
    return everything(c);
  });
  app.post(`${base}/changes/:id/undo`, writes, async (c) => {
    const change = await files.undo(mutationContext(c), idOf(c));
    changesWaiting();
    return c.json({ change }, 202);
  });
}
