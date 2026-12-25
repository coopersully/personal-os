// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import BrowserSearch from "../app/search.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => <span>to {href}</span>,
}));

it("leaves the phone's Search page for the browser's own search", () => {
  render(<BrowserSearch />);
  expect(screen.getByText("to /")).toBeTruthy();
});
