// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { afterEach, expect, it, vi } from "vitest";
import MailReview from "../app/(workspaces)/mail/review";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("../components/screen", () => ({
  Screen: ({ children }: PropsWithChildren) => <main>{children}</main>,
}));
vi.mock("../components/settings-accent", () => ({
  SettingsAccentProvider: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("../features/decisions/mail-decisions", () => ({ MailDecisions: () => <p>One stack</p> }));
vi.mock("../features/mail/decided-senders", () => ({ DecidedSenders: () => <p>You decided</p> }));

afterEach(cleanup);

it("asks everything Mail asks above what was already decided", () => {
  render(<MailReview />);
  expect(screen.getByRole("main").textContent).toBe("One stackYou decided");
});
