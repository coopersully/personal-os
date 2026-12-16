// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MessageBody } from "./message-body.web";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});

afterEach(cleanup);

it("shows the person's own words verbatim and renders agent replies as Markdown", () => {
  const view = render(<MessageBody text={"**Plan** the week"} mine color="#111" />);
  expect(screen.getByText("**Plan** the week")).toBeTruthy();
  view.unmount();
  render(<MessageBody text={"**Plan** the week"} mine={false} color="#111" />);
  expect(screen.getByText("Plan").tagName).toBe("STRONG");
  expect(screen.queryByText(/\*\*Plan\*\*/)).toBeNull();
});
