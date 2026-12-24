// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ steps: [] as string[], preview: vi.fn(), thumbnail: vi.fn() }));
vi.mock("expo", () => ({
  requireNativeModule: () => ({ previewFile: h.preview, thumbnailFile: h.thumbnail }),
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => "id" }));
vi.mock("expo-file-system", () => ({
  Paths: { cache: "cache" },
  Directory: class {
    exists = true;
    create = () => h.steps.push("folder");
    delete = () => h.steps.push("deleted");
  },
  File: class {
    uri = "file:///cache/agenda.pdf";
    create = () => h.steps.push("file");
    write = async (_data: string, options: { encoding: string }) =>
      h.steps.push(`write ${options.encoding}`);
  },
}));

import { openAttachmentFile as save } from "./attachment-file";
import { openAttachmentFile as preview } from "./attachment-file.ios";
import { attachmentPreview as browserPreview } from "./attachment-preview";
import { attachmentPreview } from "./attachment-preview.ios";

const content = { filename: "agenda.pdf", contentType: "text/html", data: btoa("hi"), size: 2 };

beforeEach(() => {
  h.steps = [];
  h.preview.mockReset();
});

it("deletes the iPhone copy once the viewer closes, however it closes", async () => {
  h.preview.mockImplementation(async () => h.steps.push("shown"));
  await preview(content);
  expect(h.steps).toEqual(["folder", "file", "write base64", "shown", "deleted"]);
  h.preview.mockRejectedValue(new Error("busy"));
  await expect(preview(content)).rejects.toThrow("busy");
  expect(h.steps.at(-1)).toBe("deleted");
});

it("saves through the browser as a download that never runs as a page", async () => {
  vi.useFakeTimers();
  const create = vi.fn((_blob: Blob) => "blob:one");
  const revoke = vi.fn();
  Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  await save(content);
  expect(create.mock.calls[0]?.[0].type).toBe("application/octet-stream");
  expect(click).toHaveBeenCalledOnce();
  vi.runAllTimers();
  expect(revoke).toHaveBeenCalledWith("blob:one");
  vi.useRealTimers();
});

it("draws the first page on iPhone, and deletes the file even when it can't", async () => {
  h.thumbnail.mockResolvedValue("data:image/png;base64,page");
  expect(await attachmentPreview(content)).toBe("data:image/png;base64,page");
  expect(h.thumbnail).toHaveBeenCalledWith("file:///cache/agenda.pdf", 340);
  expect(h.steps.at(-1)).toBe("deleted");
  h.steps = [];
  h.thumbnail.mockRejectedValue(new Error("unreadable"));
  await expect(attachmentPreview(content)).rejects.toThrow("unreadable");
  expect(h.steps.at(-1)).toBe("deleted");
});

it("shows only pictures in the browser, never a page or script", async () => {
  expect(await browserPreview({ ...content, contentType: "image/png" })).toMatch(
    /^data:image\/png/,
  );
  expect(await browserPreview(content)).toBeNull();
  expect(await browserPreview({ ...content, contentType: "image/svg+xml" })).toBeNull();
});
