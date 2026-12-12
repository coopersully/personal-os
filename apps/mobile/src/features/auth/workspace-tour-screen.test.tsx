// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { WorkspaceTourScreen } from "./workspace-tour-screen";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ announce: vi.fn(), statusBar: "" }));
vi.mock("expo-router", () => ({
  Stack: {
    Screen: ({ options }: { options: { statusBarStyle: string } }) => {
      h.statusBar = options.statusBarStyle;
      return null;
    },
  },
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 48, bottom: 12, left: 44, right: 34 }),
}));
vi.mock("../../components/setup-avatar", () => ({
  SetupAvatarMotion: ({ children }: PropsWithChildren) => children,
  SetupAvatar: ({ step }: { step: number }) => <span data-testid="avatar-step">{step}</span>,
}));
vi.mock("react-native", async () => {
  const native = await import("../../../test/native");
  const element =
    (tag: "div" | "section") =>
    ({
      children,
      testID,
      style,
      contentContainerStyle,
    }: PropsWithChildren<{ testID?: string; style?: unknown; contentContainerStyle?: unknown }>) =>
      tag === "div" ? (
        <div data-testid={testID} data-style={JSON.stringify(style)}>
          {children}
        </div>
      ) : (
        <section data-testid={testID} data-style={JSON.stringify(style ?? contentContainerStyle)}>
          {children}
        </section>
      );
  return {
    ...native,
    AccessibilityInfo: { announceForAccessibility: h.announce },
    View: element("div"),
    ScrollView: element("section"),
  };
});
vi.mock("../../components/glass-button", () => ({
  GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => (
    <button type="button" onClick={onPress}>
      {label}
    </button>
  ),
}));
vi.mock("../../theme", () => ({
  useTheme: () => ({ canvas: "white", surface: "white", ink: "black", line: "gray" }),
}));
vi.mock("./workspace-tour", () => ({
  tourTitles: ["Meet nohmi", "Tasks", "Calendar", "Mail", "Finances", "Today at a glance"],
  WorkspaceTour: ({ page }: { page: number }) => <p>Example content {page + 1}</p>,
}));
afterEach(() => {
  cleanup();
  h.announce.mockReset();
  h.statusBar = "";
});

it("keeps controls inside landscape safe areas and sets dark status-bar content", () => {
  render(<WorkspaceTourScreen onFinish={vi.fn()} />);
  expect(h.statusBar).toBe("dark");
  expect(screen.getByTestId("tour-header").getAttribute("data-style")).toContain(
    '"paddingLeft":64',
  );
  expect(screen.getByTestId("tour-header").getAttribute("data-style")).toContain(
    '"paddingRight":54',
  );
  expect(screen.getByTestId("tour-content").getAttribute("data-style")).toContain(
    '"paddingLeft":64',
  );
  expect(screen.getByTestId("tour-footer").getAttribute("data-style")).toContain(
    '"paddingRight":54',
  );
});

it("announces each new preview and keeps skip and finish actions available", () => {
  const onFinish = vi.fn();
  render(<WorkspaceTourScreen onFinish={onFinish} />);
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  expect(screen.getByRole("heading", { name: "Tasks" })).toBeTruthy();
  expect(h.announce).toHaveBeenLastCalledWith("Tasks, example 2 of 6");
  fireEvent.click(screen.getByRole("button", { name: "Previous preview" }));
  expect(screen.getByRole("heading", { name: "Meet nohmi" })).toBeTruthy();
  expect(h.announce).toHaveBeenLastCalledWith("Meet nohmi, example 1 of 6");
  fireEvent.click(screen.getByRole("button", { name: "Skip tour" }));
  expect(onFinish).toHaveBeenCalledOnce();
});

it("uses its completion label on the final example", () => {
  const onFinish = vi.fn();
  render(<WorkspaceTourScreen onFinish={onFinish} finishLabel="Sign in" />);
  for (let page = 0; page < 5; page += 1) {
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
  }
  expect(screen.getByRole("heading", { name: "Today at a glance" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(onFinish).toHaveBeenCalledOnce();
});
