// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { MailAppBarTitle } from "./workspace-header";

it("changes mailbox scope without dropping account or search filters and clears the old reader", async () => {
  function Header() {
    const location = useLocation();
    return (
      <>
        <MailAppBarTitle />
        <output aria-label="Route">{location.search}</output>
      </>
    );
  }
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(["managed-mail-hosts"], { schedules: [] });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter
        initialEntries={["/mail?account=personal&account=work&q=receipt&thread=old&mailbox=custom"]}
      >
        <Header />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Mail view: Mailbox" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Unread" }));
  expect(screen.getByRole("button", { name: "Mail view: Unread" })).toBeVisible();
  let route = new URLSearchParams(screen.getByLabelText("Route").textContent ?? "");
  expect(route.getAll("account")).toEqual(["personal", "work"]);
  expect(route.get("q")).toBe("receipt");
  expect(route.get("unread")).toBe("1");
  expect(route.has("thread")).toBe(false);
  expect(route.has("mailbox")).toBe(false);
  await user.click(screen.getByRole("button", { name: "Mail view: Unread" }));
  await user.click(screen.getByRole("menuitemradio", { name: "Sent" }));
  route = new URLSearchParams(screen.getByLabelText("Route").textContent ?? "");
  expect(route.get("view")).toBe("sent");
  expect(route.has("unread")).toBe(false);
});

it("names a desktop mailbox and switches back to an unambiguous inbox", async () => {
  vi.stubGlobal("isTauri", true);
  try {
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(["managed-mail-hosts"], { schedules: [] });
    client.setQueryData(["mailboxes"], [{ id: "custom", name: "Travel" }]);
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/mail?mailbox=custom"]}>
          <MailAppBarTitle />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Mail · Travel" }));
    await user.click(screen.getByRole("menuitemradio", { name: "Inbox" }));
    expect(screen.getByRole("button", { name: "Conversations" })).toBeVisible();
  } finally {
    vi.unstubAllGlobals();
  }
});
