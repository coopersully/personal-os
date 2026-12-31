// @vitest-environment jsdom
import type { MailSetupAccount } from "@personal-os/domain";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("react-native", () => import("../../../test/native"));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("../../components/forms/form-rows", () => ({
  Action: ({ label }: { label: string }) => <button type="button">{label}</button>,
}));
vi.mock("../shell/leave-page", () => ({ leavePage: vi.fn() }));

import { MailAvailability } from "./availability";

afterEach(cleanup);
const account = (state: string, historyCoverage = "stale") =>
  ({
    accountId: "a",
    provider: "google",
    label: "Personal",
    email: "sam@example.com",
    health: { state },
    historyCoverage,
  }) as unknown as MailSetupAccount;

it("leaves a broken connection to the alert, and a short failure to nohmi", () => {
  const { rerender } = render(
    <MailAvailability accounts={[account("reconnect")]} broken={[{ id: "a" }]} />,
  );
  expect(screen.queryByRole("alert")).toBeNull();
  rerender(<MailAvailability accounts={[account("retrying")]} broken={[]} />);
  expect(screen.queryByRole("alert")).toBeNull();
  // Something only this page knows, such as a permission that was never given.
  rerender(<MailAvailability accounts={[account("reconnect")]} broken={[]} />);
  expect(screen.getByRole("button", { name: "Reconnect" })).toBeTruthy();
});

it("says what it knows itself until the server has answered", () => {
  render(<MailAvailability accounts={[account("retrying")]} />);
  expect(screen.getByText(/Mail may be out of date/)).toBeTruthy();
});
