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
    "/docs/tasks/",
    "/docs/mail/",
    "/docs/calendar/",
    "/docs/finances/",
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
  expect(panel.getByText("Rowan")).toBeVisible();
  expect(panel.getByRole("link", { name: "mail guide" })).toHaveAttribute("href", "/docs/mail/");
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
    "/previews/tasks/index.html",
  );
  const card = within(screen.getByRole("region", { name: "You set the access." }));
  await user.click(card.getByRole("button", { name: "Write my own" }));
  expect(card.getByRole("button", { name: "Send reply" })).toBeDisabled();
  await user.type(card.getByRole("textbox", { name: "Your reply" }), "Friday works.");
  await user.click(card.getByRole("button", { name: "Send reply" }));
  expect(card.getByText("Friday works.")).toBeVisible();
  await user.click(card.getByRole("button", { name: "Try again" }));
  await user.click(card.getByRole("button", { name: "Tomorrow" }));
  expect(card.getByText("Deferred until tomorrow in preview")).toBeVisible();
});
