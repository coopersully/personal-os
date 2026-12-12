// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { expect, it, vi } from "vitest";
import { MailMessageBody } from "./message-body";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const { open, error } = vi.hoisted(() => ({ open: vi.fn(), error: vi.fn() }));
vi.mock("react-native", () => ({
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Text: ({
    accessibilityRole,
    onPress,
    children,
  }: PropsWithChildren<{ accessibilityRole?: string; onPress?: () => void }>) => {
    if (accessibilityRole === "link")
      return (
        <button type="button" onClick={onPress}>
          {children}
        </button>
      );
    if (accessibilityRole === "header") return <h2>{children}</h2>;
    return <span>{children}</span>;
  },
  Linking: { openURL: open },
}));
vi.mock("sonner-native", () => ({ toast: { error } }));
vi.mock("../../theme", () => ({ spacing: { md: 12 }, useTheme: () => ({}) }));

it("shows native headings and reads image labels, and opens a web link only when pressed", async () => {
  const { container, rerender } = render(
    <MailMessageBody
      source={`<h1>Parcel update</h1><blockquote>Yesterday</blockquote><pre>TRACK</pre><p><a href="https://example.test/track">Track parcel</a><img src="https://example.test/pixel" alt="Carrier"></p>`}
    />,
  );
  expect(screen.getByRole("heading", { name: "Parcel update" })).toBeVisible();
  expect(screen.getByText("Carrier")).toBeVisible();
  expect(container.querySelector("iframe, img, script")).toBeNull();
  expect(open).not.toHaveBeenCalled();
  open.mockRejectedValueOnce(new Error("Unavailable"));
  fireEvent.click(screen.getByRole("button", { name: "Track parcel" }));
  expect(open).toHaveBeenCalledExactlyOnceWith("https://example.test/track");
  await waitFor(() => expect(error).toHaveBeenCalledWith("Couldn’t open this link."));
  rerender(<MailMessageBody source="Fallback" html="Welcome, <strong>Alex</strong>!" />);
  expect(screen.getByText("Alex")).toBeVisible();
  expect(screen.queryByText("Fallback")).toBeNull();
  rerender(<MailMessageBody source="Readable fallback" html="<script>hidden()</script>" />);
  expect(screen.getByText("Readable fallback")).toBeVisible();
  rerender(<MailMessageBody source="<img src='https://example.test/pixel'>" />);
  expect(screen.getByText("This message has no text content.")).toBeVisible();
});
