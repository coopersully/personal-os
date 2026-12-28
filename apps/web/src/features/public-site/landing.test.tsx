// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ProductLanding } from "./landing.js";

it("renders a working link to every workspace guide before JavaScript loads", () => {
  const html = renderToStaticMarkup(<ProductLanding />);
  const doc = new DOMParser().parseFromString(html, "text/html");
  const links = doc.querySelectorAll('nav[aria-label="Workspace guides"] a');
  expect(Array.from(links, (a) => a.getAttribute("href"))).toEqual([
    "/docs/guide/#today",
    "/docs/guide/#mail",
    "/docs/guide/#calendar",
    "/docs/guide/#tasks",
    "/docs/guide/#finances",
  ]);
});

it("switches the visible screen, guide link and named example with the keyboard", async () => {
  const user = userEvent.setup();
  render(<ProductLanding />);
  act(() => screen.getByRole("tab", { name: "today" }).focus());
  await user.keyboard("{ArrowRight}");
  const panel = within(screen.getByRole("tabpanel", { name: "mail" }));
  expect(panel.getByText("Sorted before you look.")).toBeVisible();
  expect(panel.getByRole("link", { name: "mail guide" })).toHaveAttribute(
    "href",
    "/docs/guide/#mail",
  );
});

it("answers the sample ask with undo beside the result", async () => {
  const user = userEvent.setup();
  render(<ProductLanding />);
  const ask = within(screen.getByRole("region", { name: "One question at a time." }));
  await user.click(ask.getByRole("button", { name: "Yes" }));
  expect(ask.getByText("Figma is in Subscriptions.")).toBeVisible();
  await user.click(ask.getByRole("button", { name: "Undo" }));
  await user.click(ask.getByRole("button", { name: "No" }));
  expect(ask.getByText("Left as a one-off charge.")).toBeVisible();
});

it("links the manifesto, data use and sign-up from the page", () => {
  render(<ProductLanding />);
  expect(screen.getByRole("link", { name: "read the manifesto" })).toHaveAttribute(
    "href",
    "/manifesto/",
  );
  expect(screen.getByRole("link", { name: "data and agent access" })).toHaveAttribute(
    "href",
    "/data-use/",
  );
  for (const link of screen.getAllByRole("link", { name: "use invite code" }))
    expect(link).toHaveAttribute("href", "/signup");
});
