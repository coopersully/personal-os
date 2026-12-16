// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { EventDialog } from "./app.js";
import { calendar, mocks, user } from "./app.test-support.js";

function renderDialog(close = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["me"], user);
  render(
    <QueryClientProvider client={client}>
      <EventDialog calendars={[calendar]} close={close} event={undefined} user={user} />
    </QueryClientProvider>,
  );
  return close;
}

describe("EventDialog", () => {
  it("rejects an end time that is not after the start", async () => {
    const browser = userEvent.setup();
    renderDialog();
    fireEvent.change(screen.getByLabelText("Starts"), { target: { value: "2026-07-13T15:00" } });
    fireEvent.change(screen.getByLabelText("Ends"), { target: { value: "2026-07-13T14:00" } });
    await browser.type(screen.getByLabelText(/Title|Event/), "Backwards block");
    fireEvent.submit(screen.getByLabelText("Ends").closest("form") as HTMLFormElement);
    expect(await screen.findByText("End time must be after start time.")).toBeInTheDocument();
    expect(mocks.createEvent).not.toHaveBeenCalled();
  });

  it("closes when dismissed", async () => {
    const browser = userEvent.setup();
    const close = renderDialog();
    expect(screen.getByRole("dialog", { name: "Shape a block of time" })).toBeInTheDocument();
    await browser.keyboard("{Escape}");
    await waitFor(() => expect(close).toHaveBeenCalled());
  });
});
