// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { CommitmentControls } from "./commitment-controls";

const glass = vi.hoisted(() => ({ enabled: false }));
vi.mock("@/features/desktop/glass", () => ({ hasGlass: () => glass.enabled }));
afterEach(() => {
  glass.enabled = false;
});

function renderControls(props: Partial<Parameters<typeof CommitmentControls>[0]>) {
  return render(
    <CommitmentControls
      kind="all"
      onDates={vi.fn()}
      onKind={vi.fn()}
      onPeriod={vi.fn()}
      period="week"
      range={{ from: "2026-10-05", through: "2026-10-11" }}
      {...props}
    />,
  );
}

describe("CommitmentControls", () => {
  it("names today's period and the selected commitment type", () => {
    renderControls({ kind: "tasks", period: "today" });
    expect(screen.getByRole("button", { name: "Commitment type" })).toHaveTextContent(/^tasks$/);
    expect(
      screen.getByRole("button", { name: "Commitment date range: today" }),
    ).toBeInTheDocument();
  });

  it("names a custom range by its dates and capitalizes the type in the Mac app", () => {
    glass.enabled = true;
    renderControls({ period: "custom" });
    expect(screen.getByRole("button", { name: "Commitment type" })).toHaveTextContent(
      "Tasks and reminders",
    );
    expect(
      screen.getByRole("button", {
        name: "Commitment date range: Oct 5, 2026 – Oct 11, 2026",
      }),
    ).toBeInTheDocument();
  });

  it("leaves the type empty for an unknown kind", () => {
    glass.enabled = true;
    renderControls({ kind: "events" });
    expect(screen.getByRole("button", { name: "Commitment type" })).toBeEmptyDOMElement();
    expect(screen.getByRole("button", { name: "Commitment date range: this week" })).toBeVisible();
  });
});
