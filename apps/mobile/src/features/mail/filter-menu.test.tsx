// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MailFilterMenu } from "./filter-menu";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => import("../../../test/native"));
vi.mock("../../components/icons", () => ({ Icon: ({ name }: { name: string }) => <i>{name}</i> }));
vi.mock("../../theme", () => ({ useTheme: () => ({ secondary: "gray", ink: "black" }) }));
vi.mock("expo-image", () => ({
  Image: ({ source }: { source: string }) => <span data-photo={source} />,
}));
vi.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
vi.mock("../../components/glass-surface", () => ({
  GlassSurface: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

// The native menu anchors under its trigger; the test double reports a fixed frame.
Object.assign(HTMLButtonElement.prototype, {
  measureInWindow(callback: (x: number, y: number, width: number, height: number) => void) {
    callback(20, 100, 120, 44);
  },
});

afterEach(cleanup);

const choices = (toggle = vi.fn()) => [
  { id: "all", name: "All mail", icon: "mail" as const, checked: true, toggle },
  {
    id: "work",
    name: "Work",
    icon: "mail" as const,
    photo: "https://example.test/work.png",
    checked: false,
    toggle,
  },
];

async function open(label: string) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: label }).getAttribute("aria-expanded")).toBe("true"),
  );
}

it("closes a conversation view menu once a view is chosen", async () => {
  const toggle = vi.fn();
  render(<MailFilterMenu title="All mail" choices={choices(toggle)} />);
  await open("All mail, choose conversation view");
  expect(screen.getByRole("radio", { name: "All mail" }).getAttribute("aria-checked")).toBe("true");
  fireEvent.click(screen.getByRole("radio", { name: "Work" }));
  expect(toggle).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(screen.queryByRole("radio", { name: "Work" })).toBeNull());
});

it("keeps the inbox menu open while inboxes are toggled, then closes on request", async () => {
  const toggle = vi.fn();
  render(<MailFilterMenu accounts title="Inboxes" choices={choices(toggle)} />);
  await open("Inboxes, choose inboxes");
  expect(document.querySelector("[data-photo]")?.getAttribute("data-photo")).toBe(
    "https://example.test/work.png",
  );
  fireEvent.click(screen.getByRole("checkbox", { name: "Work" }));
  expect(toggle).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("checkbox", { name: "Work" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Close inbox menu" }));
  await waitFor(() => expect(screen.queryByRole("checkbox", { name: "Work" })).toBeNull());
});
