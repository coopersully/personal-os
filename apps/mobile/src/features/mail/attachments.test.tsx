// @vitest-environment jsdom
import type { MailAttachment, MailMessage } from "@personal-os/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  download: vi.fn(),
  open: vi.fn(),
  preview: vi.fn(),
  error: vi.fn(),
}));
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./data", () => ({ useMail: () => ({ api: { downloadMailAttachment: h.download } }) }));
vi.mock("./attachment-preview", () => ({
  attachmentPreview: h.preview,
  canPreview: () => true,
}));
vi.mock("./attachment-file", () => ({ openAttachmentFile: h.open }));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({ error: (options?: unknown) => h.error(title, options) }),
}));

import { fileKind } from "./attachment-kind";
import { fileSize, MessageAttachments } from "./attachments";

const file = (change: Partial<MailAttachment> = {}): MailAttachment => ({
  id: "file",
  filename: "agenda.pdf",
  contentType: "application/pdf",
  size: 2048,
  ...change,
});
const opened = { data: "", contentType: "", size: 0 };
/** A kind of file with no preview, so only a tap downloads it. */
const notes = file({ filename: "notes.docx", contentType: "application/octet-stream" });
const message = (attachments: MailAttachment[], bodyHtml?: string) =>
  ({ id: "m1", attachments, bodyHtml }) as MailMessage;

beforeEach(() => {
  vi.clearAllMocks();
  h.download.mockResolvedValue({ filename: "agenda.pdf", data: "", contentType: "", size: 0 });
  h.open.mockResolvedValue(undefined);
  h.preview.mockResolvedValue(null);
});

it("downloads and opens a file once for a double tap", async () => {
  render(<MessageAttachments message={message([notes])} />);
  const row = screen.getByRole("button", { name: "Open notes.docx. Document, 2 KB" });
  fireEvent.click(row);
  fireEvent.click(row);
  await waitFor(() => expect(h.open).toHaveBeenCalledOnce());
  expect(h.download).toHaveBeenCalledExactlyOnceWith("m1", "file");
  expect(h.error).not.toHaveBeenCalled();
});

it("offers a retry when the file could not be opened, with no message on the page", async () => {
  h.download.mockRejectedValueOnce(new Error("offline"));
  render(<MessageAttachments message={message([notes])} />);
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t open this attachment.", expect.anything()),
  );
  expect(screen.queryByText(/Couldn’t/)).toBeNull();
  h.error.mock.calls[0]?.[1].action.onClick();
  await waitFor(() => expect(h.open).toHaveBeenCalledOnce());
});

it("says a file is too large without downloading it", () => {
  render(<MessageAttachments message={message([file({ size: 11 * 1024 * 1024 })])} />);
  fireEvent.click(screen.getByRole("button"));
  expect(h.error).toHaveBeenCalledWith(expect.stringContaining("over 10 MB"), undefined);
  expect(h.download).not.toHaveBeenCalled();
});

it("does not list a picture the message already shows", () => {
  const picture = file({ id: "logo", contentType: "image/png", contentId: "logo@mail" });
  const view = render(
    <MessageAttachments message={message([picture], '<img src="cid:logo@mail">')} />,
  );
  expect(screen.queryByRole("button")).toBeNull();
  view.rerender(<MessageAttachments message={message([picture], "<p>No picture</p>")} />);
  expect(screen.getByRole("button")).toBeVisible();
});

it("writes sizes a person can read", () => {
  expect([0, 10, 2048, 3 * 1024 * 1024].map(fileSize)).toEqual([
    "",
    "Under 1 KB",
    "2 KB",
    "3.0 MB",
  ]);
});

it("shows the first page and opens the file it already downloaded", async () => {
  h.preview.mockResolvedValue("data:image/png;base64,page");
  render(<MessageAttachments message={message([file()])} />);
  expect(await screen.findByRole("img", { hidden: true })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Open agenda.pdf. PDF, 2 KB" }));
  await waitFor(() => expect(h.open).toHaveBeenCalledOnce());
  expect(h.download).toHaveBeenCalledOnce();
});

it("keeps the icon, says nothing and still opens when a preview can't be drawn", async () => {
  h.download.mockRejectedValueOnce(new Error("offline"));
  h.preview.mockRejectedValue(new Error("unreadable"));
  render(
    <MessageAttachments message={message([file(), file({ id: "other", filename: "b.pdf" })])} />,
  );
  await waitFor(() => expect(h.preview).toHaveBeenCalledOnce());
  expect(screen.queryByRole("img", { hidden: true })).toBeNull();
  expect(h.error).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /agenda/ }));
  await waitFor(() => expect(h.open).toHaveBeenCalledOnce());
});

it("never shows one message's file under another that reuses its id", async () => {
  h.preview.mockResolvedValueOnce("data:image/png;base64,first");
  const view = render(<MessageAttachments message={message([file()])} />);
  await screen.findByRole("img", { hidden: true });
  h.download.mockReturnValue(new Promise(() => {}));
  view.rerender(<MessageAttachments message={{ ...message([file()]), id: "m2" }} />);
  expect(screen.queryByRole("img", { hidden: true })).toBeNull();
  h.download.mockResolvedValue({ filename: "new.pdf", data: "", contentType: "", size: 0 });
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() =>
    expect(h.open).toHaveBeenCalledExactlyOnceWith({ ...opened, filename: "new.pdf" }),
  );
});

it("stops drawing previews when the conversation closes", async () => {
  const view = render(<MessageAttachments message={message([file()])} />);
  await waitFor(() => expect(h.download).toHaveBeenCalledOnce());
  const signal = h.download.mock.calls[0]?.[2] as AbortSignal;
  view.unmount();
  expect(signal.aborted).toBe(true);
});

it("names a file by its extension first, then its type, in plain words", () => {
  const label = (filename: string, contentType = "application/octet-stream") =>
    fileKind({ filename, contentType }).label;
  expect(label("Agenda.PDF")).toBe("PDF");
  expect(label("trip.heic")).toBe("Photo");
  expect(label("logo.png")).toBe("Image");
  expect(label("budget.xlsx")).toBe("Spreadsheet");
  expect(label("invite.ics")).toBe("Calendar invite");
  expect(label("", "image/jpeg; name=x")).toBe("Photo");
  expect(label("report", "application/pdf")).toBe("PDF");
  expect(label("backup.dmg")).toBe("DMG file");
  expect(label("LICENSE")).toBe("File");
  expect(label("x.constructor")).toBe("File");
});
