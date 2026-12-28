import { expect, it } from "vitest";
import { attachmentPreview, canPreview } from "./attachment-preview";

it("previews only the pictures a browser can show", async () => {
  const content = { contentType: "image/png", data: "page", filename: "a.png", size: 4 };
  expect(canPreview(content)).toBe(true);
  expect(await attachmentPreview(content)).toBe("data:image/png;base64,page");
  const heic = { ...content, contentType: "image/heic" };
  expect(canPreview(heic)).toBe(false);
  expect(await attachmentPreview(heic)).toBeNull();
});
