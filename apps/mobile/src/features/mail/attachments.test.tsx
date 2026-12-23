// @vitest-environment jsdom
import type { MailAttachment, MailMessage } from "@personal-os/domain";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  download: vi.fn(),
  open: vi.fn(),
  error: vi.fn(),
}));
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("./data", () => ({ useMail: () => ({ api: { downloadMailAttachment: h.download } }) }));
vi.mock("./attachment-file", () => ({ openAttachmentFile: h.open }));
vi.mock("../../components/action-toast", () => ({
  actionToast: (title: string) => ({ error: (options?: unknown) => h.error(title, options) }),
}));

import { fileSize, MessageAttachments } from "./attachments";

const file = (change: Partial<MailAttachment> = {}): MailAttachment => ({
  id: "file",
  filename: "agenda.pdf",
  contentType: "application/pdf",
  size: 2048,
  ...change,
});
const message = (attachments: MailAttachment[], bodyHtml?: string) =>
  ({ id: "m1", attachments, bodyHtml }) as MailMessage;

beforeEach(() => {
  vi.clearAllMocks();
  h.download.mockResolvedValue({ filename: "agenda.pdf", data: "", contentType: "", size: 0 });
  h.open.mockResolvedValue(undefined);
});

it("downloads and opens a file once for a double tap", async () => {
  render(<MessageAttachments message={message([file()])} />);
  const row = screen.getByRole("button", { name: "Open agenda.pdf, 2 KB" });
  fireEvent.click(row);
  fireEvent.click(row);
  await waitFor(() => expect(h.open).toHaveBeenCalledOnce());
  expect(h.download).toHaveBeenCalledExactlyOnceWith("m1", "file");
  expect(h.error).not.toHaveBeenCalled();
});

it("offers a retry when the file could not be opened, with no message on the page", async () => {
  h.download.mockRejectedValueOnce(new Error("offline"));
  render(<MessageAttachments message={message([file()])} />);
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
