// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { CalendarProfilePreferenceFields } from "./profile-preference-fields";

const api = vi.hoisted(() => ({ listCalendars: vi.fn() }));
vi.mock("@/api", () => ({ api }));

function renderFields(preferences: Record<string, string | number>, draft: boolean) {
  const onChange = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CalendarProfilePreferenceFields
        disabled={false}
        draft={draft}
        onChange={onChange}
        preferences={preferences}
        sourceIds={["home"]}
      />
    </QueryClientProvider>,
  );
  return onChange;
}

it("asks for a calendar while calendars load and clears an emptied draft buffer", () => {
  api.listCalendars.mockReturnValue(new Promise(() => {}));
  const onChange = renderFields({ beforeBufferMinutes: 10 }, true);
  const select = screen.getByRole("combobox", { name: "Default calendar" });
  expect(select).toBeDisabled();
  expect(screen.getByRole("option", { name: "Choose a calendar" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Buffer before events (minutes)"), {
    target: { value: "" },
  });
  expect(onChange).toHaveBeenLastCalledWith({});
});

it("keeps an emptied saved buffer as a blank value to validate", () => {
  api.listCalendars.mockReturnValue(new Promise(() => {}));
  const onChange = renderFields({ afterBufferMinutes: 5, defaultCalendarId: "gone" }, false);
  expect(screen.getByRole("option", { name: "Current calendar unavailable" })).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Buffer after events (minutes)"), {
    target: { value: "" },
  });
  expect(onChange).toHaveBeenLastCalledWith({ afterBufferMinutes: "", defaultCalendarId: "gone" });
});
