// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { DecisionHeader } from "./decision-header";

it("labels a sample decision and makes a focusable heading when given a ref", () => {
  const heading = createRef<HTMLHeadingElement>();
  render(
    <DecisionHeader
      domain="mail"
      title="Archive newsletters?"
      summary="Three senders"
      sample
      heading={heading}
    />,
  );
  expect(screen.getByText("Demo example")).toBeVisible();
  expect(screen.getByText("Three senders")).toBeVisible();
  expect(heading.current).toHaveAttribute("tabindex", "-1");
});

it("omits the sample label and summary for a real decision", () => {
  render(<DecisionHeader domain="tasks" title="Plan week?" summary="" />);
  expect(screen.queryByText("Demo example")).toBeNull();
  expect(screen.getByRole("heading", { name: /Plan week\?/ })).not.toHaveAttribute("tabindex");
});
