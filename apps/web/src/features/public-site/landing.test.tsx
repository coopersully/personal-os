// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { expect, it } from "vitest";
import { ProductLanding } from "./landing.js";

it("renders four working guide links before JavaScript loads", () => {
  const html = renderToStaticMarkup(
    <MemoryRouter>
      <ProductLanding />
    </MemoryRouter>,
  );
  const doc = new DOMParser().parseFromString(html, "text/html");
  const links = doc.querySelectorAll('nav[aria-label="Workspace guides"] a');
  expect(Array.from(links, (a) => a.getAttribute("href"))).toEqual([
    "/docs/guide/#tasks",
    "/docs/guide/#mail",
    "/docs/guide/#calendar",
    "/docs/guide/#finances",
  ]);
});

it("switches the visible screen, guide link and named example with the keyboard", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <ProductLanding />
    </MemoryRouter>,
  );
  act(() => screen.getByRole("tab", { name: "tasks" }).focus());
  await user.keyboard("{ArrowRight}");
  const panel = within(screen.getByRole("tabpanel", { name: "mail" }));
  expect(panel.getByText("Sorted before you look.")).toBeVisible();
  expect(panel.getByRole("link", { name: "mail guide" })).toHaveAttribute(
    "href",
    "/docs/guide/#mail",
  );
});

it("opens the native workspace and answers the sample ask with undo beside the result", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <ProductLanding />
    </MemoryRouter>,
  );
  expect(screen.getByTitle("Premiere night task workspace")).toHaveAttribute(
    "src",
    "/previews/tasks/index.html",
  );
  const ask = within(screen.getByRole("region", { name: "One question at a time." }));
  await user.click(ask.getByRole("button", { name: "Keep it" }));
  expect(ask.getByText("Kept in Subscriptions.")).toBeVisible();
  await user.click(ask.getByRole("button", { name: "Undo" }));
  await user.click(ask.getByRole("button", { name: "No" }));
  expect(ask.getByText("Removed from Subscriptions.")).toBeVisible();
});

it("links the manifesto, data use and sign-up from the page", () => {
  render(
    <MemoryRouter>
      <ProductLanding />
    </MemoryRouter>,
  );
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
