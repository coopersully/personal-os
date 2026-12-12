// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { OccasionCard } from "./occasion-card";

const start = {
  accentColor: "blue",
  startDateTime: "2026-12-12",
  startLabel: "Dec 12",
  title: "Retreat",
};

it("opens a single all-day occasion with one date", async () => {
  const onOpen = vi.fn();
  render(
    <OccasionCard
      {...start}
      endDateTime={start.startDateTime}
      endLabel={start.startLabel}
      onOpen={onOpen}
    />,
  );
  expect(screen.getByText("Dec 12 · All day")).toHaveAttribute("datetime", start.startDateTime);
  await userEvent.click(
    screen.getByRole("button", { name: "All day Retreat. Dec 12, all day. Open details" }),
  );
  expect(onOpen).toHaveBeenCalledOnce();
});

it("announces both dates of a longer occasion separately from its calendar", () => {
  render(
    <OccasionCard
      {...start}
      aside="Work"
      endDateTime="2026-12-14"
      endLabel="Dec 14"
      onOpen={vi.fn()}
    />,
  );
  expect(
    screen.getByRole("button", {
      name: "All day Retreat. Starts Dec 12. Ends Dec 14. Open details",
    }),
  ).toHaveTextContent("Work");
  expect(screen.getByText("Starts Dec 12")).toHaveAttribute("datetime", start.startDateTime);
  expect(screen.getByText("Ends Dec 14")).toHaveAttribute("datetime", "2026-12-14");
});
