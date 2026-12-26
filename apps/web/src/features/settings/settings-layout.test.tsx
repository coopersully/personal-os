// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { SettingsPageLayout } from "./settings-layout";

it("names the page with one heading above its content", () => {
  render(
    <SettingsPageLayout title="Desktop app">
      <p>Settings content</p>
    </SettingsPageLayout>,
  );
  expect(screen.getAllByRole("heading")).toEqual([
    screen.getByRole("heading", { level: 1, name: "Desktop app" }),
  ]);
  expect(screen.getByText("Settings content")).toBeVisible();
});
