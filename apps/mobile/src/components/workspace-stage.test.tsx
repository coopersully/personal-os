// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { Children, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useShown, useShownInterval } from "../navigation/shown";
import { useWorkspaceMotion, WorkspaceMotion } from "../navigation/workspace-motion";
import { setMotionStill } from "./motion";
import { WorkspaceStage } from "./workspace-stage";

type Options = {
  transitionSpec: { config: { duration: number } };
  sceneStyleInterpolator: () => { sceneStyle: { opacity: unknown } };
};
type Fade = { value: number };
type TabsProps = {
  children?: ReactNode;
  tabBar: (props: object) => ReactNode;
  screenLayout: (props: { route: { name: string }; children: ReactElement }) => ReactNode;
  screenOptions: (props: { route: { name: string } }) => Options;
};
const h = vi.hoisted(() => ({
  path: "/",
  replace: vi.fn(),
  prefetch: vi.fn(),
  navigateToTab: vi.fn(),
  opens: (_path: string): boolean => true,
  app: { currentState: "active" },
  tabs: undefined as unknown,
  /** The workspace the tabs themselves have open. */
  open: "index",
  fades: [] as { value: number; to: number; duration: number; delay?: number }[],
  easing: undefined as undefined | ((t: number) => number),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../test/native")),
  // This stage is only on iPhone.
  Platform: { OS: "ios" },
  AppState: h.app,
  Easing: { out: () => (t: number) => t, quad: 0 },
  Animated: {
    Value: class {
      constructor(public value: number) {}
    },
    timing: (
      item: { value: number },
      { toValue: to, duration, delay, easing }: Record<string, number>,
    ) => ({
      start: () => {
        if (duration) h.easing = easing as unknown as (t: number) => number;
        h.fades.push({
          value: item.value,
          to: to as number,
          duration: duration as number,
          ...(delay && { delay }),
        });
        item.value = to as number;
      },
    }),
  },
}));
vi.mock("expo-router", () => ({
  router: { replace: h.replace, prefetch: h.prefetch },
  usePathname: () => h.path,
}));
vi.mock("react-native-safe-area-context", async () => {
  const { createContext, useContext } = await import("react");
  const SafeAreaInsetsContext = createContext({ top: 0, bottom: 0 });
  return { SafeAreaInsetsContext, useSafeAreaInsets: () => useContext(SafeAreaInsetsContext) };
});
vi.mock("../navigation/access", () => ({
  grantedScreens:
    () =>
    ({ children }: { children: ReactElement }) =>
      children,
  useWorkspaceAccess: () => ({ opens: (path: string) => h.opens(path) }),
}));
vi.mock("expo-router/js-tabs", () => {
  const Tabs = (props: TabsProps) => {
    h.tabs = props;
    // Like the real tabs, these draw only the pages declared as their children.
    const names = declared(props);
    return (
      <>
        {["index", "tasks", "mail"]
          .filter((name) => names.includes(name))
          .map((name) => (
            <section key={name} data-testid={name}>
              {props.screenLayout({ route: { name }, children: <Page name={name} /> })}
            </section>
          ))}
        {props.tabBar({
          state: {
            index: ["index", "tasks", "mail"].indexOf(h.open),
            routes: ["index", "tasks", "mail"].map((name) => ({ key: `${name}-1`, name })),
          },
          descriptors: { "tasks-1": { route: { key: "tasks-1" } } },
          navigateToTab: h.navigateToTab,
        })}
      </>
    );
  };
  return { Tabs: Object.assign(Tabs, { Screen: () => null }) };
});

const reads: string[] = [];
function Page({ name }: { name: string }) {
  const shown = useShown();
  const often = useShownInterval(1_000);
  useQuery({
    queryKey: [name],
    queryFn: () => {
      reads.push(name);
      return name;
    },
  });
  return <p>{`${shown ? "shown" : "hidden"} ${often}`}</p>;
}
let open: ((id: string) => void) | undefined;
function Header() {
  open = useWorkspaceMotion()?.switchWorkspace;
  return null;
}
const stage = (client: QueryClient) => (
  <QueryClientProvider client={client}>
    <WorkspaceMotion>
      <Header />
      <WorkspaceStage />
    </WorkspaceMotion>
  </QueryClientProvider>
);
const declared = ({ children }: TabsProps) =>
  Children.toArray(children).map((screen) => (screen as ReactElement<{ name: string }>).props.name);
const tabs = () => h.tabs as TabsProps;
const pass = (time: number) => act(() => vi.advanceTimersByTimeAsync(time));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.path = "/";
  h.open = "index";
  h.opens = () => true;
  h.app.currentState = "active";
  reads.length = 0;
  setMotionStill(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  setMotionStill(true);
});

it("keeps every workspace in place and says which one is shown", async () => {
  const client = new QueryClient();
  const view = render(stage(client));
  await pass(0);
  expect(screen.getByTestId("index").textContent).toBe("shown 1000");
  expect(screen.getByTestId("tasks").textContent).toBe("hidden false");
  h.path = "/tasks/projects";
  view.rerender(stage(client));
  expect(screen.getByTestId("tasks").textContent).toBe("shown 1000");
  // A page above the workspaces leaves the one under it shown.
  h.path = "/settings";
  view.rerender(stage(client));
  expect(screen.getByTestId("tasks").textContent).toBe("shown 1000");
});

it("declares every workspace, because the tabs leave out any page that isn't", () => {
  render(stage(new QueryClient()));
  expect(declared(tabs())).toEqual(["index", "tasks", "mail", "finances", "calendar", "notes"]);
});

it("fades only the upper of the two pages, because iOS stacks them in menu order", () => {
  const view = render(stage(new QueryClient()));
  const opacity = (name: string) =>
    (tabs().screenOptions({ route: { name } }).sceneStyleInterpolator().sceneStyle.opacity as Fade)
      .value;
  const all = () => ["index", "tasks", "mail", "finances", "calendar"].map(opacity);
  const go = (name: string) => {
    h.fades.length = 0;
    h.open = name;
    view.rerender(stage(new QueryClient()));
    return h.fades.map(({ value, ...fade }) => ({ ...fade, from: value }));
  };
  // Before any switch, each page is already as its first frame needs it.
  expect(all()).toEqual([1, 0, 0, 0, 0]);
  // Later in the menu: the new page fades in on top, and the one between them is out of sight.
  expect(go("mail")).toEqual([
    { from: 1, to: 1, duration: 0 },
    { from: 0, to: 1, duration: 0 },
    { from: 0, to: 1, duration: 180 },
  ]);
  expect(all()).toEqual([1, 1, 1, 0, 0]);
  // Earlier: the old page is on top, so it fades out over the new one, which is solid.
  // A page that is still fading in when it becomes the lower one is made solid.
  expect(go("tasks")).toEqual([
    { from: 1, to: 1, duration: 0 },
    { from: 1, to: 0, duration: 230 },
  ]);
  // It waits, still solid, for the few frames iOS needs to put the page under it back.
  expect([0, 0.2, 1].map((time) => h.easing?.(time))).toEqual([0, 0, 1]);
  expect(all()).toEqual([1, 1, 0, 0, 0]);
  // Drawing the same page again fades nothing.
  expect(go("tasks")).toEqual([]);
  // The page that is left is still drawn when the fade ends.
  const kept = () =>
    tabs().screenOptions({ route: { name: "mail" } }).transitionSpec.config.duration;
  expect(kept()).toBeGreaterThan(230);
  setMotionStill(true);
  // With Reduce Motion the tabs swap the pages, and the old one stays solid until it is gone.
  expect(go("index")).toEqual([
    { from: 1, to: 1, duration: 0 },
    { from: 1, to: 0, duration: 0, delay: 1_000 },
  ]);
  expect(go("tasks")).toEqual([
    { from: 1, to: 1, duration: 0 },
    { from: 0, to: 1, duration: 0 },
  ]);
  expect(kept()).toBe(0);
});

it("opens a workspace on the page it was left on", () => {
  const view = render(stage(new QueryClient()));
  open?.("tasks");
  expect(h.navigateToTab).toHaveBeenCalledExactlyOnceWith("tasks-1");
  open?.("finances");
  expect(h.replace).toHaveBeenCalledExactlyOnceWith("/finances");
  view.unmount();
});

it("loads the other workspaces one by one, only when it is quiet and they may be opened", async () => {
  h.opens = (path) => path !== "/mail";
  h.app.currentState = "background";
  render(stage(new QueryClient()));
  await pass(5_000);
  expect(h.prefetch).not.toHaveBeenCalled();
  h.app.currentState = "active";
  await pass(1_200);
  expect(h.prefetch.mock.calls).toEqual([["/tasks"]]);
  await pass(10_000);
  expect(h.prefetch.mock.calls).toEqual([["/tasks"], ["/finances"], ["/calendar"], ["/notes"]]);
});

it("loads the other pages in the open workspace's bar first", async () => {
  h.path = "/mail";
  h.open = "mail";
  const view = render(stage(new QueryClient()));
  await pass(20_000);
  // Decisions and Chat aren't always there. Today is the workspace the bar has no pages for.
  expect(h.prefetch.mock.calls.flat()).toEqual([
    "/mail/sorted",
    "/",
    "/tasks",
    "/finances",
    "/calendar",
    "/notes",
  ]);
  h.prefetch.mockClear();
  h.path = "/finances";
  view.rerender(stage(new QueryClient()));
  await pass(20_000);
  expect(h.prefetch.mock.calls.flat()).toEqual([
    "/finances/spending",
    "/finances/plan",
    "/finances/accounts",
  ]);
});

it("rereads what went stale when a workspace is opened again, and nothing else", async () => {
  const client = new QueryClient();
  const view = render(stage(client));
  await pass(0);
  expect(reads).toEqual(["index", "tasks", "mail"]);
  reads.length = 0;
  h.path = "/tasks";
  view.rerender(stage(client));
  expect(reads).toEqual([]);
  await pass(200);
  expect(reads).toEqual(["tasks"]);
  reads.length = 0;
  h.path = "/";
  view.rerender(stage(client));
  await pass(200);
  // Today draws on every workspace.
  expect(reads).toEqual(["index", "tasks", "mail"]);
});
