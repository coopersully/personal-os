// @vitest-environment jsdom
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import catalog from "../../../app-icons/catalog.json";
import workspaceIcons from "../../../app-icons/standalone.json";

const h = vi.hoisted(() => ({
  native: null as null | { current: ReturnType<typeof vi.fn>; set: ReturnType<typeof vi.fn> },
  error: vi.fn(),
}));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo", () => ({ requireOptionalNativeModule: () => h.native }));
vi.mock("../../components/action-toast", () => ({ actionToast: () => ({ error: h.error }) }));
vi.mock("../tasks/page-parts", () => ({
  SectionTitle: ({ title }: PropsWithChildren<{ title: string }>) => <h2>{title}</h2>,
}));

const show = async () => {
  vi.resetModules();
  const { AppIconPicker } = await import("./app-icon-picker");
  return render(<AppIconPicker />);
};
const icon = (name: string) => screen.getByRole("radio", { name });

beforeEach(() => {
  h.error.mockClear();
  h.native = { current: vi.fn(async () => null), set: vi.fn(async () => undefined) };
});
afterEach(cleanup);

it("shows nothing where the app can’t change its icon", async () => {
  h.native = null;
  expect((await show()).container).toBeEmptyDOMElement();
  const { currentAppIcon, setAppIcon } = await import("./app-icons");
  await expect(currentAppIcon()).resolves.toBe("Graphite");
  await expect(setAppIcon("Paper")).rejects.toThrow();
});

it("rings the icon on the Home Screen and changes it with one tap", async () => {
  h.native?.current.mockResolvedValue("AppIcon-Moon");
  await show();
  expect(screen.getAllByRole("radio")).toHaveLength(catalog.length);
  await waitFor(() => expect(icon("Moon")).toHaveAttribute("aria-checked", "true"));
  fireEvent.click(icon("Four lines"));
  await waitFor(() => expect(h.native?.set).toHaveBeenCalledWith("AppIcon-FourLines"));
  expect(icon("Four lines")).toHaveAttribute("aria-checked", "true");
  expect(icon("Moon")).toHaveAttribute("aria-checked", "false");
  // iOS confirms the change itself.
  expect(h.error).not.toHaveBeenCalled();
});

it("goes back to the app’s own icon by clearing the name, and ignores the current one", async () => {
  h.native?.current.mockResolvedValue("AppIcon-Mail");
  await show();
  await waitFor(() => expect(icon("Mail")).toHaveAttribute("aria-checked", "true"));
  fireEvent.click(icon("Mail"));
  fireEvent.click(icon("Graphite"));
  await waitFor(() => expect(h.native?.set.mock.calls).toEqual([[null]]));
});

it("puts the ring back and says so when iOS refuses", async () => {
  h.native?.set.mockRejectedValue(new Error("no"));
  await show();
  await waitFor(() => expect(icon("Graphite")).toHaveAttribute("aria-checked", "true"));
  fireEvent.click(icon("Keycap"));
  await waitFor(() => expect(h.error).toHaveBeenCalledOnce());
  expect(icon("Graphite")).toHaveAttribute("aria-checked", "true");
});

it("still offers every icon when the current one can’t be read", async () => {
  h.native?.current.mockRejectedValue(new Error("no"));
  await show();
  fireEvent.click(icon("Walnut"));
  await waitFor(() => expect(h.native?.set).toHaveBeenCalledWith("AppIcon-Walnut"));
});

const root = join(__dirname, "../../..");
const size = (file: string) => {
  const png = readFileSync(file);
  // Bytes 16 to 25 of a PNG hold its width, height, bit depth and color type (2 has no alpha).
  return [png.readUInt32BE(16), png.readUInt32BE(20), png[25]];
};

const standalone = Object.values(workspaceIcons).map((name) => `${name}App`);
const alternates = [
  ...catalog.filter(({ id }) => id !== "Graphite").map(({ id }) => id),
  ...standalone,
];

it("has opaque 1024px artwork for all apps and a picture for each picker choice", () => {
  const drawn = readdirSync(join(root, "app-icons")).filter((file) => file.endsWith(".png"));
  expect(drawn.sort()).toEqual(alternates.map((id) => `${id}.png`).sort());
  for (const id of alternates)
    expect(size(join(root, "app-icons", `${id}.png`))).toEqual([1024, 1024, 2]);
  for (const { id } of catalog)
    expect(existsSync(join(root, "assets/app-icons", `${id}.png`))).toBe(true);
});

it("has a picture for every icon, and both sets of every workspace", async () => {
  const { appIcons } = await import("./app-icons");
  expect(appIcons.filter(({ picture }) => picture === undefined)).toEqual([]);
  const ids = appIcons.map(({ id }) => id);
  for (const id of standalone) expect(ids).not.toContain(id);
  for (const workspace of ["Today", "Mail", "Tasks", "Calendar", "Finances", "Notes"])
    expect(ids).toEqual(expect.arrayContaining([workspace, `${workspace}Sun`]));
});

it("adds an icon set for each one and lists every name", () => {
  const plugin = createRequire(import.meta.url)(join(root, "plugins/with-app-icons.cjs")) as {
    alternates: string[];
    writeIconSets: (projectRoot: string, catalogPath: string) => void;
  };
  const directory = mkdtempSync(join(tmpdir(), "nohmi-icons-"));
  try {
    mkdirSync(join(directory, "Images.xcassets"));
    plugin.writeIconSets(root, join(directory, "Images.xcassets"));
    expect(plugin.alternates).toEqual(alternates.map((id) => `AppIcon-${id}`));
    for (const name of plugin.alternates) {
      const set = join(directory, "Images.xcassets", `${name}.appiconset`);
      const { images } = JSON.parse(readFileSync(join(set, "Contents.json"), "utf8"));
      const source = join(root, "app-icons", `${name.slice("AppIcon-".length)}.png`);
      expect(readFileSync(join(set, images[0].filename)).equals(readFileSync(source)), name).toBe(
        true,
      );
    }
  } finally {
    rmSync(directory, { recursive: true });
  }
});
