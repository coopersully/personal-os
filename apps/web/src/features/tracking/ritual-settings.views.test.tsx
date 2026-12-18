// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SettingsFeedbackContext } from "../../lib/settings-feedback";
import { showRitualPreview } from "../desktop/ritual-bridge.js";
import { RitualSettings } from "./ritual-settings.js";

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), dismiss: vi.fn() } }));
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  history: vi.fn(),
  desktop: false,
}));
vi.mock("../desktop/bridge.js", () => ({ isDesktop: () => mocks.desktop }));
vi.mock("./ritual-local.js", () => ({ RitualLocal: () => null }));
vi.mock("../../api.js", () => ({
  api: {
    getMe: async () => ({ displayName: "Alex Morgan" }),
    listRituals: mocks.list,
    saveRitual: mocks.save,
    listRitualHistory: mocks.history,
    deleteRitualData: vi.fn(),
    exportRitualData: vi.fn(),
  },
  errorMessage: (e: Error) => e.message,
}));
vi.mock("../desktop/ritual-bridge.js", () => ({
  ritualDeviceId: () => "test",
  showRitualPreview: vi.fn(async () => {}),
}));

const definition = (overrides: Record<string, unknown>) => ({
  id: "evening",
  revision: 2,
  owner: "today",
  template: "evening",
  title: "Good night",
  enabled: false,
  time: "21:30",
  timeZone: "UTC",
  steps: [{ id: "teeth", label: "Teeth", kind: "checkbox" }],
  ...overrides,
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.desktop = false;
  mocks.history.mockResolvedValue({ items: [], nextCursor: null });
  mocks.save.mockImplementation(async (id, input) => ({
    ...input,
    id,
    revision: input.expectedRevision + 1,
  }));
});

function renderSettings(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrap = (node: ReactElement) => (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SettingsFeedbackContext.Provider value={true}>
          <TooltipProvider>{node}</TooltipProvider>
        </SettingsFeedbackContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  const view = render(wrap(ui));
  return { rerender: (next: ReactElement) => view.rerender(wrap(next)) };
}

it("summarises both rituals in the overview and links to each checklist and history", async () => {
  mocks.list.mockResolvedValue({ rituals: [definition({})] });
  renderSettings(<RitualSettings timeZone="UTC" view="overview" />);
  const morning = await screen.findByRole("region", { name: /Morning Ritual/ });
  expect(within(morning).getByRole("link", { name: /Steps/ })).toHaveTextContent("2 steps");
  const evening = screen.getByRole("region", { name: /Evening Ritual/ });
  expect(within(evening).getByRole("link", { name: /Steps/ })).toHaveTextContent("1 steps");
  expect(screen.getByRole("link", { name: /Ritual History/ })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Edit step 1" })).not.toBeInTheDocument();
  // The retired "Good night" title is saved as "Good evening".
  fireEvent.click(screen.getByRole("switch", { name: "Enable evening ritual" }));
  await waitFor(() =>
    expect(mocks.save).toHaveBeenCalledWith(
      "evening",
      expect.objectContaining({ title: "Good evening", enabled: true, expectedRevision: 2 }),
    ),
  );
});

it("opens the Mac ritual window for a preview instead of an in-page dialog", async () => {
  mocks.desktop = true;
  mocks.list.mockResolvedValue({ rituals: [] });
  renderSettings(<RitualSettings timeZone="UTC" />);
  fireEvent.click(await screen.findByRole("button", { name: "Preview Morning Ritual" }));
  await waitFor(() =>
    expect(showRitualPreview).toHaveBeenCalledWith(expect.objectContaining({ preview: true })),
  );
  expect(screen.queryByRole("dialog", { name: "Ritual preview" })).not.toBeInTheDocument();
});

it("adopts a new profile time zone without saving and uses it on the next save", async () => {
  mocks.list.mockResolvedValue({ rituals: [] });
  const { rerender } = renderSettings(<RitualSettings timeZone="UTC" />);
  await screen.findByDisplayValue("06:00");
  rerender(<RitualSettings timeZone="Asia/Tokyo" />);
  await new Promise((resolve) => setTimeout(resolve, 600));
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("switch", { name: "Enable morning ritual" }));
  await waitFor(() =>
    expect(mocks.save).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ timeZone: "Asia/Tokyo" }),
    ),
  );
});

it("offers Retry saving in the checklist after a failed save and recovers", async () => {
  mocks.list.mockResolvedValue({ rituals: [] });
  mocks.save.mockRejectedValueOnce(new Error("offline"));
  renderSettings(<RitualSettings timeZone="UTC" content="checklist" view="morning" />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit step 1" }));
  fireEvent.change(screen.getByLabelText("Prompt"), { target: { value: "Floss" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  const retry = await screen.findByRole("button", { name: "Retry saving" });
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(screen.queryByRole("switch", { name: "Enable morning ritual" })).not.toBeInTheDocument();
  fireEvent.click(retry);
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "Retry saving" })).not.toBeInTheDocument(),
  );
  await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(mocks.save).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.objectContaining({
        steps: expect.arrayContaining([expect.objectContaining({ label: "Floss" })]),
      }),
    ),
  );
});

it("keeps Retry saving when refreshing the settings also fails", async () => {
  mocks.list.mockResolvedValueOnce({ rituals: [] }).mockRejectedValue(new Error("down"));
  mocks.save.mockRejectedValue(new Error("offline"));
  renderSettings(<RitualSettings timeZone="UTC" content="checklist" view="morning" />);
  fireEvent.click(await screen.findByRole("button", { name: "Edit step 1" }));
  fireEvent.change(screen.getByLabelText("Prompt"), { target: { value: "Floss" } });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  fireEvent.click(await screen.findByRole("button", { name: "Retry saving" }));
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("refresh ritual settings"),
      expect.anything(),
    ),
  );
  expect(screen.getByRole("button", { name: "Retry saving" })).toBeInTheDocument();
});

it("summarises weekend, sourceless Show, and empty-choice steps and edits them", async () => {
  mocks.list.mockResolvedValue({
    rituals: [
      definition({
        id: "morning",
        template: "morning",
        title: "Morning",
        time: "06:30",
        steps: [
          { id: "glance", label: "Glance", kind: "checkbox", type: "show", days: [0, 6] },
          { id: "mood", label: "", kind: "multiple_choice", optional: true },
        ],
      }),
    ],
  });
  renderSettings(<RitualSettings timeZone="UTC" view="morning" />);
  expect(await screen.findByText("Show · · Required · Sun, Sat")).toBeInTheDocument();
  expect(screen.getByText("New step 2")).toBeInTheDocument();
  expect(screen.getByText("Multiple choice · Optional · Every day")).toBeInTheDocument();
  // A step without a prompt opens its editor so the person can finish it.
  expect(screen.getByLabelText("Choices")).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  fireEvent.click(screen.getByRole("button", { name: "Edit step 1" }));
  expect(screen.getByRole("combobox", { name: "Shows" })).toBeInTheDocument();
  expect(screen.getByLabelText("Include on")).toHaveValue("weekends");
});
