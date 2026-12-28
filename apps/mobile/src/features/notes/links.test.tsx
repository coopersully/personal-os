// @vitest-environment jsdom
import type { NoteExample, NoteRecordKind } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CodeFoot } from "./code-block";
import { copyText } from "./copy-text";
import type { ExampleMessage } from "./example";
import { InlineText } from "./inline-text";
import { line, record, uuid } from "./notes.test-support";
import { newNote, openRecord } from "./open";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({
  desktop: false,
  say: (_message: ExampleMessage) => {},
  html: "",
  openURL: vi.fn(async (_url: string) => {}),
  push: vi.fn(),
  link: vi.fn(),
  write: vi.fn(async (_text: string) => {}),
  loading: vi.fn(() => "toast"),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  Linking: { openURL: h.openURL },
  // Words here can be links, which the shared stand-in does not draw.
  Text: ({
    children,
    style,
    onPress,
  }: React.PropsWithChildren<{ style?: unknown; onPress?: () => void }>) => {
    const look = Object.assign({}, ...[style].flat().filter(Boolean)) as React.CSSProperties;
    return onPress ? (
      <button type="button" onClick={onPress} style={look}>
        {children}
      </button>
    ) : (
      <span style={look}>{children}</span>
    );
  },
}));
vi.mock("expo-router", () => ({ router: { push: h.push } }));
vi.mock("expo-clipboard", () => ({ setStringAsync: h.write }));
vi.mock("sonner-native", () => ({ toast: h }));
vi.mock("../links/pending", () => ({ offerLink: h.link }));
vi.mock("../shell/desktop-host", () => ({
  isDesktopHost: () => h.desktop,
  desktopServerOrigin: async () => "https://nohmi.example",
}));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/dropdown", () => import("../../../test/dropdown"));
vi.mock("./runner", () => ({
  Runner: ({ html, height, onMessage }: { html: string; height: number; onMessage: never }) => {
    h.say = onMessage;
    h.html = html;
    return <div data-testid="result">{height}</div>;
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  h.desktop = false;
});
afterEach(cleanup);

it.each([
  ["page", { pathname: "/notes/page", params: { id: "x" } }],
  ["task", { pathname: "/task-editor", params: { id: "x", kind: "task" } }],
  ["project", { pathname: "/tasks/project", params: { projectId: "x", view: "all" } }],
  ["goal", { pathname: "/task-goal", params: { id: "x" } }],
  ["event", { pathname: "/calendar-event", params: { id: "x" } }],
  ["account", { pathname: "/finance-account", params: { id: "x" } }],
] as [NoteRecordKind, object][])("opens a linked %s where it lives", (kind, path) => {
  openRecord({ kind, id: "x" });
  expect(h.push).toHaveBeenCalledWith(path);
});
it("opens an email over the page, and a plain new page", () => {
  openRecord({ kind: "mail", id: "x" });
  expect(h.link).toHaveBeenCalledWith({ kind: "conversation", id: "x" });
  newNote();
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/notes/page",
    params: { id: expect.any(String), new: "1" },
  });
});

describe("words on a page", () => {
  it("draws each mark", () => {
    render(
      <InlineText source="**b** *i* ~~s~~ `c` <u>u</u> <mark>m</mark> <kbd>k</kbd> H<sub>2</sub>" />,
    );
    const look = (words: string) => screen.getByText(words).style;
    expect(look("b").fontWeight).toBe("700");
    expect(look("i").fontStyle).toBe("italic");
    expect(look("s").textDecorationLine).toBe("line-through");
    expect(look("u").textDecorationLine).toBe("underline");
    expect(look("c").fontFamily).toContain("monospace");
    expect(look("m").backgroundColor).not.toBe("");
    expect(look("2").fontSize).toBe("12px");
  });

  it("opens links outside and records inside nohmi, and says when it can't", async () => {
    const at = `nohmi:task/${uuid(5)}`;
    render(
      <InlineText
        source={`[site](https://example.com) ~~[old](https://example.com/old)~~ [ ](${at})`}
        records={new Map([[at, record("task", uuid(5), "Buy milk")]])}
      />,
    );
    fireEvent.click(screen.getByText("site"));
    expect(h.openURL).toHaveBeenCalledWith("https://example.com");
    expect(h.push).not.toHaveBeenCalled();
    expect(screen.getByText("old").style.textDecorationLine).toBe("underline line-through");
    h.openURL.mockRejectedValueOnce(new Error("no app"));
    await act(async () => void fireEvent.click(screen.getByText("site")));
    expect(h.error).toHaveBeenCalledWith("Couldn’t open this link", expect.anything());
  });

  it("never opens an address that is code", () => {
    render(<InlineText source="[tap](javascript:alert(1))" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

it("says what was copied, and when it was not", async () => {
  await act(async () => copyText("one"));
  expect(h.write).toHaveBeenCalledWith("one");
  h.write.mockRejectedValueOnce(new Error("blocked"));
  await act(async () => copyText("two"));
  expect(h.error).toHaveBeenCalledWith("Couldn’t copy", expect.anything());
});

describe("running code", () => {
  const block = line("a", "console.log(1)", { type: "code", language: "js" }) as Parameters<
    typeof CodeFoot
  >[0]["block"];
  const foot = (example: NoteExample, beforeRun = async () => {}) => (
    <CodeFoot
      block={block}
      example={example}
      pageId="page"
      beforeRun={beforeRun}
      onLanguage={() => {}}
    />
  );
  const run = () =>
    act(async () => void fireEvent.click(screen.getByRole("button", { name: /^Run/ })));

  it("shows what the code says, as tall as it asks within reason", async () => {
    render(foot([{ language: "js", text: "console.log(1)" }]));
    await run();
    act(() => h.say({ type: "height", height: 9000 }));
    expect(screen.getByTestId("result")).toHaveTextContent("560");
    act(() => h.say({ type: "height", height: 10 }));
    expect(screen.getByTestId("result")).toHaveTextContent("80");
    for (const level of ["log", "warn", "error"] as const)
      act(() => h.say({ type: "log", level, text: `a ${level}` }));
    expect(screen.getByText("a warn")).toBeVisible();
    expect(screen.getByText("a error").style.color).not.toBe(screen.getByText("a log").style.color);
  });

  it("clears the result once the code changes", async () => {
    const view = render(foot([{ language: "html", text: "<p>One</p>" }]));
    await run();
    expect(h.html).toContain("<p>One</p>");
    view.rerender(foot([{ language: "html", text: "<p>Two</p>" }]));
    expect(screen.queryByTestId("result")).toBeNull();
  });

  it("opens the page in a browser from the Mac app, where scripts can't run", async () => {
    h.desktop = true;
    const saved = vi.fn(async () => {});
    render(foot([{ language: "js", text: "1" }], saved));
    await run();
    expect(saved).toHaveBeenCalled();
    expect(h.openURL).toHaveBeenCalledWith("https://nohmi.example/notes/page?id=page");
    expect(screen.queryByTestId("result")).toBeNull();
    h.openURL.mockRejectedValueOnce(new Error("no browser"));
    await run();
    expect(h.error).toHaveBeenCalledWith("Couldn’t open your browser", expect.anything());
    cleanup();
    render(foot([{ language: "css", text: "p {}" }]));
    await run();
    expect(screen.getByTestId("result")).toBeVisible();
  });
});
