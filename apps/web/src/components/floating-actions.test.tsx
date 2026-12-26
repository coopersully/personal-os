// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { FloatingActionButton } from "./floating-actions";

describe("FloatingActionButton", () => {
  it("names its button with the full label", () => {
    render(<FloatingActionButton label="New task">+</FloatingActionButton>);
    expect(screen.getByRole("button", { name: "New task" })).toBeInTheDocument();
  });
});
