// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FoldTitle, useFold } from "./fold";

const device = vi.hoisted(() => ({ getItemAsync: vi.fn(), setItemAsync: vi.fn() }));
vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("./chevron", () => ({ Chevron: ({ direction }: { direction: string }) => direction }));
vi.mock("./device-storage", () => device);

function Section({ aside }: { aside?: string }) {
  const fold = useFold("section.v1");
  return (
    <>
      <FoldTitle title="Waiting on" aside={aside} fold={fold} />
      {fold.open && <p>Rows</p>}
    </>
  );
}
const title = () => screen.getByRole("button", { name: /^Waiting on/ });

beforeEach(() => {
  device.getItemAsync.mockReset().mockResolvedValue(null);
  device.setItemAsync.mockReset().mockResolvedValue(undefined);
});
afterEach(cleanup);

it("starts folded, and the device keeps what the person opened", async () => {
  render(<Section aside="3" />);
  await act(async () => {});
  expect(title()).toHaveAttribute("aria-expanded", "false");
  expect(title()).toHaveAttribute("aria-label", "Waiting on, 3");
  expect(screen.queryByText("Rows")).toBeNull();
  fireEvent.click(title());
  expect(title()).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("Rows")).toBeTruthy();
  expect(device.setItemAsync).toHaveBeenLastCalledWith("section.v1", "true");
  fireEvent.click(title());
  expect(screen.queryByText("Rows")).toBeNull();
  expect(device.setItemAsync).toHaveBeenLastCalledWith("section.v1", "false");
});

it("opens as it was left, without a count when there is none", async () => {
  device.getItemAsync.mockResolvedValue("true");
  render(<Section />);
  expect(await screen.findByText("Rows")).toBeTruthy();
  expect(title()).toHaveAttribute("aria-label", "Waiting on");
});

it("keeps a tap made before the device answered", async () => {
  let answer: (saved: string | null) => void = () => {};
  device.getItemAsync.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  render(<Section />);
  fireEvent.click(title());
  await act(async () => answer("false"));
  expect(screen.getByText("Rows")).toBeTruthy();
});

it("still folds on a device that can't save", async () => {
  device.getItemAsync.mockRejectedValue(new Error("locked"));
  device.setItemAsync.mockRejectedValue(new Error("locked"));
  render(<Section />);
  await act(async () => {});
  fireEvent.click(title());
  await act(async () => {});
  expect(screen.getByText("Rows")).toBeTruthy();
});
