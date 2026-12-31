// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { headingsOf } from "./headings";
import { line, notePage, uuid } from "./notes.test-support";
import { Outline } from "./outline.web";
import { firstWords, LinkPreview } from "./preview.web";
import { Runner } from "./runner.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("../../components/dropdown", () => ({
  DropdownSurface: ({ children }: React.PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("./look", () => ({ NoteIcon: () => null }));
vi.mock("./queries", () => ({
  pageKey: (id: string) => [id],
  useNoteRecords: () => undefined,
  noteTitle: ({ title }: { title: string }) => title,
}));
vi.mock("../auth/context", () => ({ useAuth: () => ({ session: { api: () => ({}) } }) }));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey: [id] }: { queryKey: string[] }) => ({
    data: id === uuid(2) ? shortlist : undefined,
  }),
}));
const shortlist = notePage(2, {
  title: "The shortlist",
  blocks: [line("a", `**Memmo** has the view, says [](nohmi:task/${uuid(9)}).`), line("b", "")],
});
afterEach(cleanup);

it("runs code in a frame of its own, hears only that frame and stops it from leaving", () => {
  const hear = vi.fn();
  render(<Runner html="<p>Hi</p>" height={90} onMessage={hear} />);
  const frame = screen.getByTitle("Result") as HTMLIFrameElement;
  expect(frame.getAttribute("sandbox")).toBe("allow-scripts");
  const data = JSON.stringify({ from: "nohmi-example", type: "height", height: 200 });
  const say = (source: Window | null, words: unknown) =>
    window.dispatchEvent(new MessageEvent("message", { source, data: words }));
  say(window, data);
  say(frame.contentWindow, "junk");
  expect(hear).not.toHaveBeenCalled();
  say(frame.contentWindow, data);
  expect(hear).toHaveBeenCalledWith({ type: "height", height: 200 });
  act(() => void frame.dispatchEvent(new Event("load")));
  expect(screen.getByTitle("Result")).toBeInTheDocument();
  act(() => void frame.dispatchEvent(new Event("load")));
  act(() => void frame.dispatchEvent(new Event("load")));
  expect(hear).toHaveBeenCalledWith(expect.objectContaining({ level: "error" }));
  expect(screen.queryByTitle("Result")).toBeNull();
});

const heading = (id: string, text: string, level = 2) => line(id, text, { type: "heading", level });
const rootOf = (html: string) => {
  const page = document.body.appendChild(document.createElement("div"));
  page.innerHTML = html;
  return { page, root: { current: page as never } };
};

it("lists the headings beside a page that has the room, and goes to the one pressed", () => {
  const blocks = [heading("a", "**Where** to stay"), heading("b", "Before", 3), heading("c", "")];
  const none = new Set<string>();
  // Two headings are outline enough on their own.
  expect(headingsOf(blocks, none, undefined)).toEqual([]);
  const { page, root } = rootOf('<p data-block="b"></p>');
  const jump = vi.fn();
  (page.firstChild as HTMLElement).scrollIntoView = jump;
  const three = headingsOf([...blocks, heading("d", "Booked")], none, undefined);
  expect(three.map(({ title }) => title)).toEqual(["Where to stay", "Before", "Booked"]);
  // A folded section keeps its headings to itself.
  const section = [line("s", "More", { type: "toggle" }), { ...heading("i", "Inside"), indent: 1 }];
  const more = [...blocks, heading("d", "Booked"), ...section];
  expect(headingsOf(more, none, undefined)).toHaveLength(4);
  expect(headingsOf(more, new Set(["s"]), undefined)).toHaveLength(3);
  const view = render(<Outline headings={three} root={root} width={1200} />);
  fireEvent.click(screen.getByLabelText("Before"));
  expect(jump).toHaveBeenCalledWith({ block: "start", behavior: "smooth" });
  view.rerender(<Outline headings={three} root={root} width={900} />);
  expect(screen.queryByLabelText("On this page")).toBeNull();
  view.rerender(<Outline headings={[]} root={root} width={1200} />);
  expect(screen.queryByLabelText("On this page")).toBeNull();
});

it("shows how a page begins when the pointer rests on its link", () => {
  expect(firstWords(shortlist)).toBe("Memmo has the view, says Task.");
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  const { page, root } = rootOf(
    `<div class="note-words"><a href="nohmi:page/${uuid(2)}">it</a><a href="https://x.example">x</a></div>`,
  );
  const [link, web] = page.querySelectorAll("a");
  const wait = () => act(() => vi.advanceTimersByTime(500));
  render(<LinkPreview root={root} />);
  fireEvent.mouseOver(web as HTMLElement);
  wait();
  expect(screen.queryByText("The shortlist")).toBeNull();
  fireEvent.mouseOver(link as HTMLElement);
  expect(screen.queryByText("The shortlist")).toBeNull();
  wait();
  expect(screen.getByText("Memmo has the view, says Task.")).toBeInTheDocument();
  fireEvent.mouseOver(page);
  expect(screen.queryByText("The shortlist")).toBeNull();
  // Passing over it opens nothing.
  fireEvent.mouseOver(link as HTMLElement);
  fireEvent.mouseOver(page);
  wait();
  expect(screen.queryByText("The shortlist")).toBeNull();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
