// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { PropsWithChildren, ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import MailOverview from "../app/(workspaces)/mail/overview";
import { InboxControls } from "../features/mail/inbox-controls";

vi.mock("react", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(`${process.cwd()}/package.json`)("react");
});
vi.mock("react-native", () => import("../../test/native"));
vi.mock("expo-router", () => ({
  Redirect: ({ href }: { href: string }) => <a href={href}>Continue</a>,
}));
vi.mock("../features/mail/thread-list", () => ({
  MailThreadList: ({ above, below }: Record<"above" | "below", ReactNode>) => (
    <main>
      {above}
      <p>Groups</p>
      {below}
    </main>
  ),
}));
vi.mock("../components/settings-accent", () => ({
  SettingsAccentProvider: ({ children }: PropsWithChildren) => <>{children}</>,
}));
vi.mock("../features/decisions/mail-decisions", () => ({ MailDecisions: () => <p>One stack</p> }));
vi.mock("../features/mail/decided-senders", () => ({ DecidedSenders: () => <p>You decided</p> }));

afterEach(cleanup);

it("puts decisions first, then the groups, then what was already decided", () => {
  render(
    <InboxControls.Provider value={{ views: [], chosen: "all", choose: () => {} }}>
      <MailOverview />
    </InboxControls.Provider>,
  );
  expect(screen.getByRole("main").textContent).toBe("One stackGroupsYou decided");
});

it("opens the inbox where the Mail workspace around it is missing", () => {
  render(<MailOverview />);
  expect(screen.getByRole("link")).toHaveAttribute("href", "/mail");
});
