// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SetupCover } from "./cover";
import { answeredBefore, makingAccount, setupOpened } from "./draft";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", async () => ({
  ...(await import("../../../test/native")),
  StyleSheet: { absoluteFill: {} },
}));
vi.mock("expo-linear-gradient", () => ({ LinearGradient: () => <i>cover</i> }));
vi.mock("./scene", () => ({ graphite: ["#26262b", "#3a3a41"] }));
afterEach(cleanup);

it("covers the app from the moment an account is made until its setup is open", () => {
  render(<SetupCover />);
  expect(screen.queryByText("cover")).toBeNull();
  act(() => makingAccount(3));
  expect(screen.getByText("cover")).toBeVisible();
  expect(answeredBefore()).toBe(3);
  act(() => setupOpened());
  expect(screen.queryByText("cover")).toBeNull();
  // Opening it again changes nothing.
  act(() => setupOpened());
  expect(answeredBefore()).toBe(0);
});
