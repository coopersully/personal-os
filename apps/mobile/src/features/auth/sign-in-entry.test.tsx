// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import SignInEntry from "./sign-in-entry.native";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
const h = vi.hoisted(() => ({ noteSignIn: vi.fn() }));
vi.mock("./sign-in", () => ({ SignIn: () => <h1>Sign in</h1> }));
vi.mock("./tour-memory", () => h);
afterEach(cleanup);

it("goes straight to sign-in and notes that this person came through it", () => {
  render(<SignInEntry />);
  expect(screen.getByRole("heading", { name: "Sign in" })).toBeVisible();
  expect(h.noteSignIn).toHaveBeenCalledOnce();
});
