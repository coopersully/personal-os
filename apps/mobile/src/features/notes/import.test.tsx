// @vitest-environment jsdom
import { ApiClientError } from "@personal-os/api-client";
import type { CreateNoteInput } from "@personal-os/domain";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { strToU8, zipSync } from "fflate";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { chooseImport, openImport } from "./import-files";
import { ImportPage } from "./import-page.web";
import { createImporter, type ImportState } from "./import-run";
import { resetImport } from "./import-state";

const h = vi.hoisted(() => ({
  api: { createNote: vi.fn(), addNoteFile: vi.fn() },
  invalidate: vi.fn(),
  push: vi.fn(),
  picturesFrom: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("react-native-svg", () => import("../../../test/svg"));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ bottom: 20, top: 0 }),
}));
vi.mock("expo-image", () => ({ Image: () => null }));
vi.mock("sonner-native", () => ({ toast: vi.fn() }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: h.invalidate }),
}));
vi.mock("expo-crypto", () => ({ randomUUID: () => crypto.randomUUID() }));
vi.mock("expo-router", () => ({ router: { push: h.push, setParams: vi.fn() } }));
vi.mock("../auth/context", () => ({ useAuth: () => ({ session: { api: () => h.api } }) }));
vi.mock("../shell/leave-page", () => ({ leavePage: (go: () => void) => go() }));
vi.mock("../links/pending", () => ({ offerLink: vi.fn() }));
vi.mock("./choose-pictures", () => ({ picturesFrom: h.picturesFrom }));
vi.mock("../../components/header-page", () => ({ useWorkspaceHeader: vi.fn() }));
vi.mock("../../components/icons", () => ({ Icon: () => null }));
vi.mock("../../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({
    label,
    ...props
  }: {
    label: string;
    disabled?: boolean;
    onPress: () => void;
  }) => (
    <button type="button" disabled={props.disabled} onClick={props.onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../tasks/page-parts", () => ({
  PageTitle: ({ title }: { title: string }) => <h1>{title}</h1>,
  RowGroup: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

const refusal = (status: number) =>
  new ApiClientError({ code: "no", message: "No", requestId: null, status } as never);
const png = strToU8("picture");
const notion = () =>
  new File(
    [
      zipSync({
        "Part-1.zip": zipSync({
          "Trip.md": strToU8("Lisbon\n\n![River](river.png) ![Old](old.heic)"),
          "Trip/Packing.md": strToU8("Coat, see [Trip](../Trip.md)"),
          "Books.csv": strToU8("Name,Pages\nDune,412"),
          "river.png": png,
          "old.heic": png,
          "tickets.pdf": strToU8("pdf"),
        }),
      }),
    ],
    "export.zip",
  );
/** Answers the browser's file window. */
function choosing(...files: File[]) {
  const click = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (
    this: HTMLInputElement,
  ) {
    Object.defineProperty(this, "files", { value: files });
    if (files.length) this.onchange?.(new Event("change"));
    else this.oncancel?.(new Event("cancel"));
  });
  return click;
}
const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole("button", { name })));
const made = () => h.api.createNote.mock.calls.map(([input]) => input as CreateNoteInput);

beforeEach(() => {
  h.api.createNote.mockReset().mockResolvedValue({});
  h.api.addNoteFile
    .mockReset()
    .mockImplementation(async ({ id }) => ({ id, width: 40, height: 30 }));
  h.picturesFrom.mockReset().mockImplementation(async ([file]: Blob[]) => {
    if (file?.type === "image/heic") throw new Error("no");
    return [{ data: "aGk=" }];
  });
  h.push.mockReset();
  resetImport();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("brings a Notion export in, hidden from agents, and says what stayed behind", async () => {
  choosing(notion());
  render(<ImportPage />);
  await press("Choose file");
  expect(await screen.findByText("3 pages, 1 collection and 2 pictures")).toBeVisible();
  expect(screen.getByText(/they stay behind: tickets.pdf/)).toBeVisible();
  await press("Import");
  expect(await screen.findByText(/came in$/)).toBeVisible();
  expect(screen.getByText("1 picture couldn’t be read.")).toBeVisible();
  const pages = made();
  expect(pages.map(({ title }) => title)).toEqual(
    [expect.stringMatching(/^Import, /), "Trip", "Packing", "Books", "Dune"].sort(
      (a, b) =>
        pages.findIndex(({ title }) => title === a) - pages.findIndex(({ title }) => title === b),
    ),
  );
  expect(pages.map((page) => page.private)).toEqual([true, false, false, false, false]);
  const trip = pages.find(({ title }) => title === "Trip");
  expect(trip?.markdown).toMatch(/!\[River\]\(nohmi:file\/[-0-9a-f]{36}#40x30\)/);
  expect(trip?.markdown).toContain("Old");
  expect(trip?.markdown).not.toContain("nohmi-picture");
  expect(h.invalidate).toHaveBeenCalledWith({ queryKey: ["notes"] });
  await press("Open them");
  expect(h.push).toHaveBeenCalledWith({
    pathname: "/notes/page",
    params: { id: pages[0]?.id },
  });
});

it("says so on the page when there is nothing in a file, or it can’t be opened", async () => {
  render(<ImportPage />);
  choosing(new File(["x"], "broken.zip"));
  await press("Choose file");
  expect(await screen.findByText(/^broken.zip can’t be opened/)).toBeVisible();
  choosing(new File(["x"], "photo.png"));
  await press("Choose folder");
  expect(await screen.findByText(/There are no pages in that/)).toBeVisible();
  choosing();
  await press("Choose file");
  expect(screen.queryByText(/There are no pages/)).toBeNull();
  expect(screen.getByRole("button", { name: "Choose file" })).toBeEnabled();
});

it("keeps the pictures of two exports apart when they have one name", async () => {
  const zip = (name: string, page: string, bytes: Uint8Array) =>
    new File([zipSync({ [`${page}.md`]: strToU8("![](image.png)"), "image.png": bytes })], name);
  const { files, picture } = await openImport([
    zip("One.zip", "Lisbon", new Uint8Array([1])),
    zip("Two.zip", "Porto", new Uint8Array([2, 2])),
  ]);
  const pictures = files.map(({ path }) => path).filter((path) => path.endsWith(".png"));
  expect(new Set(pictures).size).toBe(2);
  for (const path of pictures) await picture(path);
  expect(h.picturesFrom.mock.calls.map(([[file]]) => file.size)).toEqual([1, 2]);
  expect(files.some(({ path }) => /^Two .*Porto\.md$/.test(path))).toBe(true);
});

it("stops when nohmi can’t be reached, and goes on from there", async () => {
  h.api.createNote.mockResolvedValueOnce({}).mockRejectedValueOnce(refusal(401));
  choosing(new File(["One"], "One.md"), new File(["Two"], "Two.md"));
  render(<ImportPage />);
  await press("Choose file");
  fireEvent.click(await screen.findByRole("switch", { name: "Let agents read them" }));
  await press("Import");
  expect(await screen.findByText(/^It stopped/)).toBeVisible();
  expect(screen.getByText("1 of 3 pages")).toBeVisible();
  await press("Continue");
  expect(await screen.findByText("2 pages came in")).toBeVisible();
  const [top, one, again, two] = made();
  expect(top?.private).toBe(false);
  // The same page again, which nohmi knows by its id.
  expect(again?.id).toBe(one?.id);
  expect(two?.title).toBe("Two");
  await press("Import more");
  expect(screen.getByRole("button", { name: "Choose folder" })).toBeVisible();
});

it("waits when nohmi is busy, and keeps the title of a page it refuses", async () => {
  const states: ImportState[] = [];
  h.api.createNote
    .mockRejectedValueOnce(refusal(429))
    .mockResolvedValueOnce({})
    .mockRejectedValueOnce(refusal(400));
  h.api.addNoteFile.mockRejectedValueOnce(refusal(413));
  let id = 0;
  const page = { kind: "page" as const, fields: [], properties: {}, pictures: [] };
  const plan = {
    leftOut: [],
    pages: [
      { ...page, id: "a", parentId: null, title: "Top", markdown: "" },
      {
        ...page,
        id: "b",
        parentId: "a",
        title: "",
        markdown: "![x](nohmi-picture-0)",
        pictures: [{ path: "x.png", address: "nohmi-picture-0", caption: "x" }],
      },
    ],
  };
  await createImporter({
    api: h.api,
    picture: async () => ({ data: "" }),
    newId: () => {
      id += 1;
      return String(id);
    },
    tell: (state) => states.push(state),
    pause: 0,
  })(plan, true);
  expect(states.at(-1)).toMatchObject({
    at: "done",
    missed: { pages: ["Untitled"], pictures: 1 },
  });
  expect(made().map(({ markdown }) => markdown)).toEqual(["", "", "x", ""]);
});

it("says what stayed behind and why, and keeps the words over the fields", async () => {
  h.api.addNoteFile.mockRejectedValue(refusal(409));
  h.api.createNote.mockImplementation(async ({ properties }: CreateNoteInput) => {
    if (Object.keys(properties ?? {}).length) throw refusal(400);
    return {};
  });
  choosing(notion(), new File(["Name,Pages\nEmma,474"], "More.csv"));
  render(<ImportPage />);
  await press("Choose file");
  await press("Import");
  expect(await screen.findByText("4 pages and 2 collections came in")).toBeVisible();
  expect(screen.getByText(/^Notes had no room for 1 picture/)).toBeVisible();
  expect(screen.getByText("1 picture couldn’t be read.")).toBeVisible();
  expect(
    screen.getByText("These came without what was in their fields: Dune and Emma."),
  ).toBeVisible();
});

it("ends when the person signs out, and sends nothing more", async () => {
  let answer = () => {};
  h.api.createNote.mockImplementationOnce(
    () =>
      new Promise((done) => {
        answer = () => done({});
      }),
  );
  choosing(new File(["One"], "One.md"));
  render(<ImportPage />);
  await press("Choose file");
  await press("Import");
  expect(screen.getByText("0 of 2 pages")).toBeVisible();
  act(resetImport);
  await act(async () => answer());
  expect(h.api.createNote).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "Choose file" })).toBeVisible();
});

it("opens a folder as it is", async () => {
  const click = choosing(new File(["x"], "a.md"));
  const files = await chooseImport(true);
  expect((click.mock.contexts[0] as HTMLInputElement).webkitdirectory).toBe(true);
  const inFolder = new File(["y"], "b.md");
  Object.defineProperty(inFolder, "webkitRelativePath", { value: "Vault/b.md" });
  const opened = await openImport([...files, inFolder, new File([png], "p.png")]);
  expect(opened.files).toEqual([
    { path: "a.md", text: "x" },
    { path: "Vault/b.md", text: "y" },
    { path: "p.png" },
  ]);
  expect(await opened.picture("p.png")).toEqual({ data: "aGk=" });
  await expect(opened.picture("none.png")).rejects.toThrow();
  await waitFor(() => expect(h.picturesFrom).toHaveBeenCalledTimes(1));
});
