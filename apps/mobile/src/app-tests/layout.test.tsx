// @vitest-environment jsdom
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import RootLayout from "../app/_layout";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("react-native-gesture-handler", () => ({
  GestureHandlerRootView: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));
vi.mock("expo-status-bar", () => ({ StatusBar: () => null }));
vi.mock("../components/app-toaster", () => ({ AppToaster: () => <div data-testid="feedback" /> }));
const h = vi.hoisted(() => ({
  status: "checking",
  user: undefined as { id: string } | undefined,
  restore: vi.fn(),
  error: vi.fn(),
  mounts: [] as string[],
}));
vi.mock("../features/auth/context", () => ({
  useOptionalAuth: () => null,
  AuthProvider: ({ children }: PropsWithChildren) => <>{children}</>,
  useAuth: () => ({ state: { status: h.status, user: h.user }, session: { restore: h.restore } }),
}));
vi.mock("../features/tasks/data", async () => {
  const { useEffect } = await import("react");
  return {
    MobileDataProvider: ({ children }: PropsWithChildren) => {
      useEffect(() => {
        const owner = h.user?.id ?? "signed-out";
        h.mounts.push(owner);
        return () => {
          h.mounts.push(`clear:${owner}`);
        };
      }, []);
      return <>{children}</>;
    },
  };
});
vi.mock("../components/launch-mark", async () => {
  const { useEffect } = await import("react");
  return {
    LaunchMark: ({ ready, onDone }: { ready: boolean; onDone: () => void }) => {
      useEffect(() => {
        if (ready) onDone();
      }, [ready, onDone]);
      return ready ? <span data-testid="mark-exit" /> : <span role="progressbar" />;
    },
    LaunchMarkStill: () => <span data-testid="mark-still" />,
  };
});
vi.mock("../features/links/opener", () => ({ LinkOpener: () => <div data-testid="links" /> }));
vi.mock("sonner-native", () => ({ toast: { error: h.error } }));
vi.mock("expo-router", () => ({
  Stack: Object.assign(({ children }: PropsWithChildren) => <>{children}</>, {
    Protected: ({ guard, children }: PropsWithChildren<{ guard: boolean }>) =>
      guard ? <>{children}</> : null,
    Screen: ({ name }: { name: string }) => <span data-testid="route">{name}</span>,
  }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  h.mounts = [];
});
it("blocks protected routes while checking or offline and reports failed retries through Sonner", async () => {
  h.status = "checking";
  const { rerender } = render(<RootLayout />);
  expect(screen.getByRole("progressbar")).toBeVisible();
  expect(screen.queryAllByTestId("route")).toHaveLength(0);
  expect(screen.getByTestId("feedback")).toBeVisible();
  h.status = "unavailable";
  h.restore.mockRejectedValueOnce(new Error("offline"));
  rerender(<RootLayout />);
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  expect(screen.getByTestId("mark-still")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Retry connection" }));
  await waitFor(() =>
    expect(h.error).toHaveBeenCalledWith("Couldn’t check your session. Please try again."),
  );
  expect(screen.queryByText("offline")).not.toBeInTheDocument();
  expect(screen.queryAllByTestId("route")).toHaveLength(0);
});
it("admits only the correct routes and remounts account data when the owner changes", () => {
  h.status = "signedOut";
  h.user = undefined;
  const { rerender } = render(<RootLayout />);
  expect(screen.getAllByTestId("route").map((node) => node.textContent)).toEqual(["sign-in"]);
  // A link is opened only for a signed-in user; until then it waits in the queue.
  expect(screen.queryByTestId("links")).not.toBeInTheDocument();
  h.status = "signedIn";
  h.user = { id: "one" };
  rerender(<RootLayout />);
  expect(screen.queryByText("sign-in")).not.toBeInTheDocument();
  // Expo registers an omitted file as an unprotected route, including on a signed-out launch.
  const privateRoutes = readdirSync(resolve("apps/mobile/src/app")).filter(
    (file) => /^[a-z][a-z-]*\.tsx$/.test(file) && file !== "sign-in.tsx",
  );
  for (const file of privateRoutes) expect(screen.getByText(file.slice(0, -4))).toBeVisible();
  expect(screen.getByText("(workspaces)")).toBeVisible();
  expect(screen.getByTestId("links")).toBeVisible();
  h.user = { id: "two" };
  rerender(<RootLayout />);
  expect(h.mounts).toEqual(["signed-out", "clear:signed-out", "one", "clear:one", "two"]);
  h.status = "signedOut";
  h.user = undefined;
  rerender(<RootLayout />);
  expect(h.mounts).toContain("clear:two");
  expect(screen.queryByText("task-editor")).not.toBeInTheDocument();
});
it("plays the launch mark out once the session settles and again on the next check", () => {
  h.status = "checking";
  h.user = undefined;
  const { rerender } = render(<RootLayout />);
  expect(screen.getByRole("progressbar")).toBeVisible();
  h.status = "signedIn";
  h.user = { id: "one" };
  rerender(<RootLayout />);
  // The routes render under the mark, and the mark leaves once its exit finishes.
  expect(screen.getByText("(workspaces)")).toBeVisible();
  expect(screen.queryByTestId("mark-exit")).not.toBeInTheDocument();
  expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  h.status = "checking";
  rerender(<RootLayout />);
  expect(screen.getByRole("progressbar")).toBeVisible();
});
