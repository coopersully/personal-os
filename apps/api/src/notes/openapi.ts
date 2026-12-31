import {
  createNoteInputSchema,
  editNoteInputSchema,
  noteListQuerySchema,
  noteRecordKindSchema,
  noteRecordSearchSchema,
  noteRecordsInputSchema,
  saveNoteInputSchema,
  updateNoteInputSchema,
} from "@personal-os/domain";
import { z } from "zod";

const body = (schema: z.ZodType) => ({
  content: { "application/json": { schema: z.toJSONSchema(schema, { io: "input" }) } },
  required: true,
});
const query = (schema: z.ZodObject) => {
  const { properties = {}, required = [] } = z.toJSONSchema(schema, { io: "input" });
  return Object.entries(properties).map(([name, value]) => ({
    in: "query",
    name,
    required: required.includes(name),
    schema: value,
  }));
};
const id = (name: string) => ({
  in: "path",
  name,
  required: true,
  schema: { format: "uuid", type: "string" },
});

/** The Notes paths of the published contract. */
export function notesOpenApiPaths(security: readonly object[]) {
  return {
    "/v1/notes/pages": {
      get: {
        security,
        description:
          "Pages without their blocks. view is recent, folded, all, collections, templates, days or trash; parentId (or none) lists one level; q matches titles and words. An agent never gets a private page.",
        parameters: query(noteListQuerySchema),
        responses: { 200: { description: "Pages and the next offset" } },
      },
      post: {
        security,
        description:
          "Make a page from blocks, Markdown or HTML. Repeating a client-made id returns the page already made.",
        requestBody: body(createNoteInputSchema),
        responses: { 201: { description: "The page" } },
      },
    },
    "/v1/notes/days/{day}": {
      parameters: [
        { in: "path", name: "day", required: true, schema: { type: "string", format: "date" } },
      ],
      get: {
        security,
        description:
          "The person's page for a day. Until it is made, start holds its title, its events and the tasks due. Create it by posting the day.",
        responses: { 200: { description: "The page's id and what it starts with" } },
      },
    },
    "/v1/notes/pages/{id}": {
      parameters: [id("id")],
      get: { security, responses: { 200: { description: "The page with its blocks" } } },
      patch: {
        security,
        description:
          "Change anything but the blocks. Only the person can change private, which covers every page inside.",
        requestBody: body(updateNoteInputSchema),
        responses: { 200: { description: "The page" } },
      },
      delete: {
        security,
        description: "Delete a page in Trash, and the pages inside it, for good. The person only.",
        responses: { 204: { description: "Deleted" } },
      },
    },
    "/v1/notes/pages/{id}/content": {
      parameters: [id("id")],
      put: {
        security,
        description:
          "Save the title and blocks. A baseRevision that is no longer the latest answers 409 with the current revision; merge and save again.",
        requestBody: body(saveNoteInputSchema),
        responses: {
          200: { description: "The page at its new revision" },
          409: { description: "The page changed somewhere else" },
        },
      },
    },
    "/v1/notes/pages/{id}/edits": {
      parameters: [id("id")],
      post: {
        security,
        description: "Add, replace, move, remove or check blocks by id, in order, in one change.",
        requestBody: body(editNoteInputSchema),
        responses: { 200: { description: "The page at its new revision" } },
      },
    },
    "/v1/notes/pages/{id}/trash": {
      parameters: [id("id")],
      post: { security, responses: { 200: { description: "Moved to Trash with its pages" } } },
    },
    "/v1/notes/pages/{id}/restore": {
      parameters: [id("id")],
      post: { security, responses: { 200: { description: "Brought back with its pages" } } },
    },
    "/v1/notes/pages/{id}/versions": {
      parameters: [id("id")],
      get: { security, responses: { 200: { description: "Earlier versions, newest first" } } },
    },
    "/v1/notes/pages/{id}/versions/{versionId}": {
      parameters: [id("id"), id("versionId")],
      get: { security, responses: { 200: { description: "One version with its blocks" } } },
    },
    "/v1/notes/pages/{id}/versions/{versionId}/restore": {
      parameters: [id("id"), id("versionId")],
      post: {
        security,
        description: "Put a version back. The page as it was is kept as a version first.",
        responses: { 200: { description: "The page at its new revision" } },
      },
    },
    "/v1/notes/pages/{id}/connections": {
      parameters: [id("id")],
      get: {
        security,
        description:
          "Pages one link away. linked point here, mentioned write this page's title without a link, both with the sentences where they do. leads are the pages this one links to.",
        responses: { 200: { description: "The pages around this one" } },
      },
    },
    "/v1/notes/about/{kind}/{id}": {
      parameters: [
        {
          in: "path",
          name: "kind",
          required: true,
          schema: { type: "string", enum: noteRecordKindSchema.options },
        },
        id("id"),
      ],
      get: {
        security,
        responses: {
          200: { description: "Pages that point at a record, with the sentences where they do" },
        },
      },
    },
    "/v1/notes/records": {
      get: {
        security,
        description: "Records that can go on a page, by title and kind.",
        parameters: query(noteRecordSearchSchema),
        responses: { 200: { description: "Records the caller may read" } },
      },
      post: {
        security,
        description:
          "What each record is now. missing means it is gone; no_access means the caller may not read its workspace.",
        requestBody: body(noteRecordsInputSchema),
        responses: { 200: { description: "Records in the order asked for" } },
      },
    },
  };
}
