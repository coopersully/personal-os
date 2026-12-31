// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { useBrowserMailSearch } from "./header-search.web";

const h = vi.hoisted(() => ({
  href: "/mail" as string | undefined,
  leave: vi.fn(),
  hasComposer: vi.fn(() => false),
  setParams: vi.fn(),
  navigate: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("expo-router", () => ({
  router: { setParams: h.setParams },
  useUnstableGlobalHref: () => h.href,
}));
vi.mock("../shell/navigate", () => ({ shellNavigate: h.navigate }));
vi.mock("./composer-guard", () => ({ hasOpenComposer: h.hasComposer, leaveConversation: h.leave }));

beforeEach(() => vi.clearAllMocks());

it("searches only where Mail is open", () => {
  for (const href of [undefined, "/tasks"]) {
    h.href = href;
    expect(renderHook(() => useBrowserMailSearch()).result.current).toBeNull();
  }
});

it("moves to the search in place, and only when there is something to save", () => {
  h.href = "/mail";
  const { result } = renderHook(() => useBrowserMailSearch());
  expect(result.current?.route).toBe("");
  result.current?.change(() => undefined);
  expect(h.navigate).not.toHaveBeenCalled();
  result.current?.change(() => "rent");
  expect(h.navigate).toHaveBeenCalledWith(expect.stringContaining("q=rent"), { replace: true });
});

it("asks a half-written reply first, and drops the move once the page has changed", () => {
  h.href = "/mail?thread=11111111-1111-4111-8111-111111111111";
  const view = renderHook(() => useBrowserMailSearch());
  view.result.current?.change(() => "rent");
  expect(h.navigate).not.toHaveBeenCalled();
  const move = h.leave.mock.lastCall?.[0] as () => void;
  view.unmount();
  move();
  expect(h.navigate).not.toHaveBeenCalled();
});

it("keeps a saved draft without a compose parameter mounted during a search", () => {
  h.href = "/mail?view=drafts";
  h.hasComposer.mockReturnValueOnce(true);
  const { result } = renderHook(() => useBrowserMailSearch());
  result.current?.change(() => "~mail-search-saved");
  expect(h.setParams).toHaveBeenCalledWith({ q: "~mail-search-saved" });
  expect(h.navigate).not.toHaveBeenCalled();
  expect(h.leave).not.toHaveBeenCalled();
});

it.each(["?compose=new", "?thread=11111111-1111-4111-8111-111111111111&compose=reply"])(
  "edits only the list search beside %s",
  (params) => {
    h.href = `/mail${params}`;
    const { result } = renderHook(() => useBrowserMailSearch());
    result.current?.change(() => "~mail-search-one");
    expect(h.setParams).toHaveBeenCalledWith({ q: "~mail-search-one" });
    result.current?.change(() => "");
    expect(h.setParams).toHaveBeenLastCalledWith({ q: undefined });
    expect(h.leave).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
  },
);

it("opens the inbox with a search from another Mail page, so Back returns there", () => {
  h.href = "/mail/overview";
  h.leave.mockImplementation((proceed: () => void) => proceed());
  const { result } = renderHook(() => useBrowserMailSearch());
  expect(result.current?.route).toBe("");
  result.current?.change(() => "rent");
  expect(h.navigate).toHaveBeenCalledExactlyOnceWith("/mail?q=rent", { replace: false });
  // The next key can come before the inbox is on screen.
  result.current?.change(() => "rents");
  expect(h.navigate).toHaveBeenLastCalledWith("/mail?q=rents", { replace: true });
  expect(h.setParams).not.toHaveBeenCalled();
});
