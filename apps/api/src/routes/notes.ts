import {
  createNoteFileInputSchema,
  createNoteInputSchema,
  editNoteInputSchema,
  idSchema,
  noteDaySchema,
  noteListQuerySchema,
  noteRecordRefSchema,
  noteRecordSearchSchema,
  noteRecordsInputSchema,
  noteUpkeepAnswerSchema,
  noteUpkeepChangeSchema,
  noteUpkeepWorkQuerySchema,
  saveNoteInputSchema,
  updateNoteInputSchema,
} from "@personal-os/domain";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { ZodError, type z } from "zod";
import { AppError } from "../errors.js";
import type { NoteFiles } from "../notes/files.js";
import type { createNoteRecords } from "../notes/records.js";
import type { NotesService } from "../notes/service.js";
import type { NoteUpkeepService } from "../notes/upkeep.js";
import type { AppEnv, Principal } from "../types.js";
import { parseBody, requireFeatureAccess, requireScope } from "./support.js";

type NotesRouteOptions = {
  app: Hono<AppEnv>;
  notes: NotesService;
  files: NoteFiles;
  upkeep: NoteUpkeepService;
  records: ReturnType<typeof createNoteRecords>;
  mutationContext: (context: Context<AppEnv>) => { principal: Principal; requestId: string };
};

/** The largest page the contract allows, with room for its JSON or its HTML. */
const largestBody = 4 * 1024 * 1024;

/** Says which limit a page went over, since the person or their agent has to fix it. */
async function parseWords<T>(context: Context, schema: z.ZodType<T>): Promise<T> {
  try {
    return await parseBody(context, schema);
  } catch (error) {
    if (!(error instanceof ZodError)) throw error;
    throw new AppError(
      "invalid_request",
      error.issues[0]?.message ?? "This page can’t be saved as it is.",
      error.issues,
    );
  }
}

/** Register the Notes HTTP surface (docs/specs/notes-workspace.md). */
export function registerNotesRoutes({
  app,
  notes,
  files,
  upkeep,
  records,
  mutationContext,
}: NotesRouteOptions) {
  // Reading titles is a read, though its list of records travels in a body.
  app.post("/v1/notes/records", requireScope("notes:read"), async (context) => {
    const { records: refs } = await parseBody(context, noteRecordsInputSchema);
    return context.json({ records: await records.resolve(context.get("principal"), refs) });
  });
  app.use(
    "/v1/notes/*",
    requireFeatureAccess("notes"),
    bodyLimit({ maxSize: largestBody }),
    async (context, next) => {
      context.header("Cache-Control", "no-store");
      await next();
    },
  );
  const id = (context: Context, name = "id") => idSchema.parse(context.req.param(name));

  app.get("/v1/notes/records", async (context) =>
    context.json({
      records: await records.search(
        context.get("principal"),
        noteRecordSearchSchema.parse(context.req.query()),
      ),
    }),
  );
  app.get("/v1/notes/about/:kind/:id", async (context) =>
    context.json({
      pages: await notes.about(
        context.get("principal"),
        noteRecordRefSchema.parse(context.req.param()),
      ),
    }),
  );
  app.get("/v1/notes/pages/:id/connections", async (context) =>
    context.json({
      connections: await notes.connections(
        context.get("principal"),
        idSchema.parse(context.req.param("id")),
      ),
    }),
  );
  app.get("/v1/notes/days/:day", async (context) =>
    context.json({
      day: await notes.day(context.get("principal"), noteDaySchema.parse(context.req.param()).day),
    }),
  );
  app.get("/v1/notes/today/:day", async (context) =>
    context.json(
      await notes.today(context.get("principal"), noteDaySchema.parse(context.req.param()).day),
    ),
  );
  app.post("/v1/notes/files", async (context) =>
    context.json(
      {
        file: await files.add(
          context.get("principal"),
          await parseWords(context, createNoteFileInputSchema),
        ),
      },
      201,
    ),
  );
  app.get("/v1/notes/files/:id", async (context) =>
    context.json({ file: await files.get(context.get("principal"), id(context)) }),
  );
  app.get("/v1/notes/upkeep", async (context) =>
    context.json(await upkeep.list(context.get("principal"))),
  );
  app.get("/v1/notes/upkeep/work", async (context) => {
    const { since } = noteUpkeepWorkQuerySchema.parse(context.req.query());
    const from = since ? new Date(since) : new Date(Date.now() - 24 * 60 * 60_000);
    return context.json(await upkeep.work(context.get("principal"), from));
  });
  app.post("/v1/notes/upkeep", async (context) =>
    context.json(
      await upkeep.tidy(await parseBody(context, noteUpkeepChangeSchema), mutationContext(context)),
    ),
  );
  app.post("/v1/notes/upkeep/:id/answer", async (context) =>
    context.json({
      item: await upkeep.answer(
        id(context),
        (await parseBody(context, noteUpkeepAnswerSchema)).yes,
        mutationContext(context),
      ),
    }),
  );
  app.post("/v1/notes/upkeep/:id/undo", async (context) =>
    context.json({ item: await upkeep.undo(id(context), mutationContext(context)) }),
  );
  app.get("/v1/notes/pages", async (context) =>
    context.json(
      await notes.list(context.get("principal"), noteListQuerySchema.parse(context.req.query())),
    ),
  );
  app.post("/v1/notes/pages", async (context) =>
    context.json(
      {
        page: await notes.create(
          await parseWords(context, createNoteInputSchema),
          mutationContext(context),
        ),
      },
      201,
    ),
  );
  app.get("/v1/notes/pages/:id", async (context) =>
    context.json({ page: await notes.get(context.get("principal"), id(context)) }),
  );
  app.patch("/v1/notes/pages/:id", async (context) =>
    context.json({
      page: await notes.update(
        id(context),
        await parseWords(context, updateNoteInputSchema),
        mutationContext(context),
      ),
    }),
  );
  app.delete("/v1/notes/pages/:id", async (context) => {
    await notes.remove(id(context), mutationContext(context));
    return context.body(null, 204);
  });
  app.put("/v1/notes/pages/:id/content", async (context) =>
    context.json({
      page: await notes.save(
        id(context),
        await parseWords(context, saveNoteInputSchema),
        mutationContext(context),
      ),
    }),
  );
  app.post("/v1/notes/pages/:id/edits", async (context) =>
    context.json({
      page: await notes.edit(
        id(context),
        await parseWords(context, editNoteInputSchema),
        mutationContext(context),
      ),
    }),
  );
  app.post("/v1/notes/pages/:id/trash", async (context) =>
    context.json({ page: await notes.trash(id(context), mutationContext(context)) }),
  );
  app.post("/v1/notes/pages/:id/restore", async (context) =>
    context.json({ page: await notes.restore(id(context), mutationContext(context)) }),
  );
  app.get("/v1/notes/pages/:id/versions", async (context) =>
    context.json({ versions: await notes.versions(context.get("principal"), id(context)) }),
  );
  app.get("/v1/notes/pages/:id/versions/:versionId", async (context) =>
    context.json({
      version: await notes.version(context.get("principal"), id(context), id(context, "versionId")),
    }),
  );
  app.post("/v1/notes/pages/:id/versions/:versionId/restore", async (context) =>
    context.json({
      page: await notes.restoreVersion(
        id(context),
        id(context, "versionId"),
        mutationContext(context),
      ),
    }),
  );
}
