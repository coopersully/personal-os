// @vitest-environment jsdom
import type { MailMessage } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MailMessageBody } from "./message-body.ios";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("@tanstack/react-query", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/apps/web/package.json`)("@tanstack/react-query");
});

type DocumentProps = {
  document: string;
  style: { height: number };
  onHeight(event: { nativeEvent: { height: number } }): void;
  onLink(event: { nativeEvent: { url: string } }): void;
};
const h = vi.hoisted(() => ({
  open: vi.fn(),
  error: vi.fn(),
  download: vi.fn(),
  owner: "user-1" as string | undefined,
  dark: false,
  last: null as DocumentProps | null,
}));
vi.mock("expo", () => ({
  requireNativeView: () => (props: DocumentProps) => {
    h.last = props;
    return <article data-height={props.style.height}>native document</article>;
  },
}));
vi.mock("react-native", () => ({
  View: ({ children }: PropsWithChildren) => <div>{children}</div>,
  Linking: { openURL: h.open },
}));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
vi.mock("../../theme", () => ({ radius: { menu: 8 }, useTheme: () => ({ dark: h.dark }) }));
vi.mock("./data", () => ({
  useMail: () => ({ api: { downloadMailAttachment: h.download }, owner: h.owner }),
}));
vi.mock("./message-text", () => ({
  MailMessageText: ({ source }: { source: string }) => <p>plain: {source}</p>,
}));

function wrap(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{node}</QueryClientProvider>;
}

function message(attachments: MailMessage["attachments"]): MailMessage {
  return { id: "message-1", attachments } as unknown as MailMessage;
}

const image = (
  id: string,
  contentId: string | undefined,
  size = 10,
  contentType = "image/png",
) => ({
  id,
  contentId,
  contentType,
  filename: `${id}.png`,
  size,
});

beforeEach(() => {
  h.owner = "user-1";
  h.dark = false;
  h.last = null;
  h.open.mockReset().mockResolvedValue(undefined);
  h.error.mockReset();
  h.download.mockReset();
});
afterEach(cleanup);

it("falls back to readable text when the message has no presentable HTML", () => {
  render(wrap(<MailMessageBody source="Just a plain note" />));
  expect(screen.getByText("plain: Just a plain note")).toBeVisible();
  expect(h.last).toBeNull();
});

it("renders HTML from the source, grows to the reported height, and opens links", async () => {
  render(wrap(<MailMessageBody source="<p>Hello <b>there</b></p>" />));
  expect(screen.getByText("native document")).toBeVisible();
  expect(h.last?.document).toContain("Hello");
  expect(h.last?.style.height).toBe(1);

  act(() => h.last?.onHeight({ nativeEvent: { height: 0 } }));
  expect(h.last?.style.height).toBe(1);
  act(() => h.last?.onHeight({ nativeEvent: { height: 420 } }));
  expect(h.last?.style.height).toBe(420);

  // Without a compose handler a mailto link goes to the system handler.
  act(() => h.last?.onLink({ nativeEvent: { url: "mailto:alex@example.test" } }));
  expect(h.open).toHaveBeenCalledWith("mailto:alex@example.test");

  h.open.mockRejectedValueOnce(new Error("Unavailable"));
  act(() => h.last?.onLink({ nativeEvent: { url: "https://example.test/track" } }));
  await waitFor(() => expect(h.error).toHaveBeenCalledWith("Couldn’t open this link."));
});

it("routes mailto links to the composer and other links to the system", () => {
  const compose = vi.fn();
  render(
    wrap(<MailMessageBody source="plain" html="<p>Reply here</p>" onComposeEmail={compose} />),
  );
  act(() => h.last?.onLink({ nativeEvent: { url: "MAILTO:team@example.test" } }));
  expect(compose).toHaveBeenCalledExactlyOnceWith("MAILTO:team@example.test");
  expect(h.open).not.toHaveBeenCalled();
  act(() => h.last?.onLink({ nativeEvent: { url: "https://example.test" } }));
  expect(compose).toHaveBeenCalledTimes(1);
  expect(h.open).toHaveBeenCalledWith("https://example.test");
});

it("inlines only referenced, well-typed images whose download matches the attachment", async () => {
  h.download.mockImplementation(async (_message: string, id: string) => {
    if (id === "logo") return { size: 10, contentType: "image/png", data: "TE9HTw==" };
    if (id === "big-download") return { size: 999, contentType: "image/png", data: "QklH" };
    if (id === "wrong-type") return { size: 10, contentType: "image/gif", data: "R0lG" };
    throw new Error("Network down");
  });
  const html = [
    '<img src="cid:logo-cid" alt="Logo">',
    '<img src="cid:big-cid" alt="Big">',
    '<img src="cid:type-cid" alt="Type">',
    '<img src="cid:fail-cid" alt="Fail">',
    '<img src="cid:pdf-cid" alt="Pdf">',
  ].join("");
  render(
    wrap(
      <MailMessageBody
        source="fallback"
        html={html}
        message={message([
          image("logo", "logo-cid"),
          image("big-download", "big-cid"),
          image("wrong-type", "type-cid"),
          image("failing", "fail-cid"),
          image("pdf", "pdf-cid", 10, "application/pdf"),
          image("no-cid", undefined),
          image("empty", "logo-cid", 0),
          image("unreferenced", "elsewhere-cid"),
        ])}
      />,
    ),
  );
  await waitFor(() => expect(h.last?.document).toContain("data:image/png;base64,TE9HTw=="));
  expect(h.download.mock.calls.map((call) => call[1])).toEqual([
    "logo",
    "big-download",
    "wrong-type",
    "failing",
  ]);
  expect(h.last?.document).not.toContain("QklH");
  expect(h.last?.document).not.toContain("R0lG");
});

it("skips inline images beyond the total download budget", async () => {
  h.download.mockResolvedValue({ size: 6 * 1024 * 1024, contentType: "image/png", data: "QQ==" });
  render(
    wrap(
      <MailMessageBody
        source='<img src="cid:a"><img src="cid:b">'
        message={message([image("a", "a", 6 * 1024 * 1024), image("b", "b", 6 * 1024 * 1024)])}
      />,
    ),
  );
  await waitFor(() => expect(h.download).toHaveBeenCalledTimes(1));
  expect(h.download).toHaveBeenCalledWith("message-1", "a", expect.anything());
});

it("does not fetch inline images without a signed-in owner", () => {
  h.owner = undefined;
  render(
    wrap(
      <MailMessageBody source='<img src="cid:a" alt="A">' message={message([image("a", "a")])} />,
    ),
  );
  expect(screen.getByText("native document")).toBeVisible();
  expect(h.download).not.toHaveBeenCalled();
});
