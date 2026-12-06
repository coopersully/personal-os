// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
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
  const links = doc.querySelectorAll("#workspaces .campaign-preview a");
  expect(Array.from(links, (a) => a.getAttribute("href"))).toEqual([
    "/docs/tasks/",
    "/docs/mail/",
    "/docs/calendar/",
    "/docs/finances/",
  ]);
});

it("shows all workspace stories and allows editing a reply in place", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <ProductLanding />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("tablist")).toBeNull();
  for (const name of ["Tasks", "Mail", "Calendar", "Finances"])
    expect(screen.getByRole("link", { name: `${name} guide` })).toBeVisible();
  const panel = within(screen.getByRole("region", { name: "Mail" }));
  await user.click(panel.getByRole("button", { name: "Draft reply" }));
  expect(panel.getByRole("textbox", { name: "Reply draft" })).toBeVisible();
  expect(panel.getByText("Rowan")).toBeVisible();
  expect(panel.getByRole("link", { name: "Mail guide" })).toHaveAttribute(
    "href",
    "/docs/mail/",
  );
});

it("opens the native workspace and sends or defers a sample cinema reply", async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <ProductLanding />
    </MemoryRouter>,
  );
  expect(screen.getByTitle("Premiere night task workspace")).toHaveAttribute(
    "src",
    "/previews/tasks/index.html?story=premiere",
  );
  const card = within(screen.getByRole("region", { name: "Review agent suggestions" }));
  await user.click(card.getByRole("button", { name: "Write my own" }));
  expect(card.getByRole("button", { name: "Send reply" })).toBeDisabled();
  await user.type(card.getByRole("textbox", { name: "Your reply" }), "Friday works.");
  await user.click(card.getByRole("button", { name: "Send reply" }));
  expect(card.getByText("Friday works.")).toBeVisible();
  await user.click(card.getByRole("button", { name: "Try again" }));
  await user.click(card.getByRole("button", { name: "Tomorrow" }));
  expect(card.getByText("Deferred until tomorrow in preview")).toBeVisible();
});
