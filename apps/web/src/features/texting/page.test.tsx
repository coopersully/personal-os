import { renderWithFeedback as render } from "@/test-utils/feedback";
// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { textingConsentVersion } from "@personal-os/domain";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { SettingsControlsContext } from "@/components/settings-controls-context";
import { TextingSettings } from "./page.js";

const mocks = vi.hoisted(() => ({
  checkTextingVerification: vi.fn(),
  disconnectTexting: vi.fn(),
  getTextingConnection: vi.fn(),
  startTextingVerification: vi.fn(),
}));

vi.mock("../../api.js", () => ({
  api: mocks,
  errorMessage: (error: unknown) => (error instanceof Error ? error.message : "Unknown error"),
}));

function renderSettings(
  mutationRetry: false | number = false,
  profile = false,
  inline = false,
  settingsPage = false,
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      mutations: { retry: mutationRetry, retryDelay: 0 },
      queries: { retry: false, gcTime: 0 },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <SettingsControlsContext.Provider value={settingsPage}>
          <TextingSettings profile={profile} inline={inline} />
        </SettingsControlsContext.Provider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Texting settings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getTextingConnection.mockResolvedValue(null);
    mocks.startTextingVerification.mockResolvedValue({ id: "challenge-1" });
    mocks.checkTextingVerification.mockResolvedValue(undefined);
    mocks.disconnectTexting.mockResolvedValue(undefined);
  });

  it("walks through consent, verification, and connection", async () => {
    const user = userEvent.setup();
    const activeConnection = {
      id: "connection-1",
      maskedPhoneNumber: "+1 ***-***-0123",
      providerReady: true,
      senderPhoneNumber: "+1 ***-***-0456",
      state: "active",
    } as const;
    mocks.getTextingConnection.mockResolvedValueOnce(null).mockResolvedValue(activeConnection);
    mocks.checkTextingVerification.mockResolvedValueOnce(activeConnection);
    renderSettings();

    await user.type(await screen.findByLabelText("Mobile number"), "5555550123");
    expect(screen.getByLabelText("Country")).toHaveAttribute("data-slot", "native-select");
    const consent = screen.getByRole("switch", { name: "Allow agent text messages" });
    expect(consent).not.toBeChecked();
    expect(consent).toHaveAccessibleDescription(/Message frequency varies/);
    expect(consent).toHaveAccessibleDescription(/HELP for help/);
    expect(screen.getByRole("link", { name: "Privacy policy" })).toHaveAttribute(
      "href",
      "/privacy/",
    );
    expect(screen.getByRole("link", { name: "SMS terms" })).toHaveAttribute("href", "/sms/");
    await user.click(consent);
    await user.click(screen.getByRole("button", { name: "Send verification code" }));
    expect(await screen.findByLabelText("Verification code")).toBeInTheDocument();
    expect(mocks.startTextingVerification).toHaveBeenCalledWith({
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "5555550123",
    });

    await user.type(screen.getByLabelText("Verification code"), "1234");
    await user.click(screen.getByRole("button", { name: "Verify and connect" }));
    expect(mocks.checkTextingVerification).toHaveBeenCalledWith("challenge-1", { code: "1234" });
    expect(await screen.findByText(/Ready/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Change number" }));
    expect(screen.getByRole("switch", { name: "Allow agent text messages" })).not.toBeChecked();
  });

  it("does not start verification without consent", async () => {
    const user = userEvent.setup();
    renderSettings();
    await user.type(await screen.findByLabelText("Mobile number"), "5555550123");
    const button = await screen.findByRole("button", { name: "Send verification code" });
    const form = button.closest("form");
    expect(form).not.toBeNull();
    if (form) fireEvent.submit(form);
    expect(mocks.startTextingVerification).not.toHaveBeenCalled();
  });

  it("shows active and opted-out connections with their recovery controls", async () => {
    const user = userEvent.setup();
    mocks.getTextingConnection.mockResolvedValueOnce({
      id: "connection-1",
      maskedPhoneNumber: "+1 ***-***-0123",
      providerReady: true,
      senderPhoneNumber: "+1 ***-***-0456",
      state: "active",
    });
    const activeView = renderSettings();
    expect(await screen.findByText(/Ready/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Disconnect number" }));
    expect(mocks.disconnectTexting).toHaveBeenCalledOnce();
    expect(await screen.findByLabelText("Mobile number")).toBeInTheDocument();
    activeView.unmount();

    mocks.getTextingConnection.mockResolvedValueOnce({
      id: "connection-2",
      maskedPhoneNumber: "+1 ***-***-0124",
      providerReady: true,
      senderPhoneNumber: null,
      state: "opted_out",
    });
    renderSettings();
    expect(await screen.findByText(/Blocked by Twilio opt-out/)).toBeInTheDocument();
    expect(screen.getByText(/Messages come from nohmi’s shared number/)).toBeInTheDocument();
  });

  it("explains when texting is unavailable", async () => {
    mocks.getTextingConnection.mockResolvedValueOnce({ id: null, providerReady: false });
    renderSettings();
    expect(
      await screen.findByText("Texting is not available on this nohmi deployment yet."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send verification code" })).toBeDisabled();
  });

  it("reconciles a lost disconnect response without repeating the audit write", async () => {
    const user = userEvent.setup();
    let state = "active";
    mocks.getTextingConnection.mockImplementation(async () => ({
      id: "connection-1",
      maskedPhoneNumber: "+1 ***-***-0123",
      providerReady: true,
      senderPhoneNumber: "+1 ***-***-0456",
      state,
    }));
    mocks.disconnectTexting.mockImplementation(async () => {
      state = "disconnected";
      throw new TypeError("Response lost after disconnect was recorded");
    });
    // A global retry policy must not replay a write whose result is uncertain.
    renderSettings(2);
    await user.click(await screen.findByRole("button", { name: "Disconnect number" }));

    expect(await screen.findByText(/Couldn’t confirm.*disconnect this phone number/)).toBeVisible();
    expect(await screen.findByLabelText("Mobile number")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Disconnect number" })).not.toBeInTheDocument();
    expect(mocks.getTextingConnection).toHaveBeenCalledTimes(2);
    expect(mocks.disconnectTexting).toHaveBeenCalledOnce();
  });

  it.each(["sync_error", "suspended"] as const)(
    "renders the %s connection state",
    async (state) => {
      mocks.getTextingConnection.mockResolvedValueOnce({
        id: "connection-3",
        maskedPhoneNumber: "+1 ***-***-0125",
        providerReady: true,
        senderPhoneNumber: "+1 ***-***-0456",
        state,
      });
      renderSettings();
      expect(await screen.findByText(new RegExp(state))).toBeInTheDocument();
    },
  );

  it("edits the profile number through verification without disconnecting the existing number", async () => {
    const user = userEvent.setup();
    mocks.getTextingConnection.mockResolvedValue({
      id: "connected",
      country: "CA",
      maskedPhoneNumber: "+1 ***-***-0123",
      state: "active",
      providerReady: true,
    });
    renderSettings(false, true);
    expect(await screen.findByText("Canada")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to Agent Texting" })).toHaveAttribute(
      "href",
      "/settings?page=texting",
    );
    await user.click(screen.getByRole("button", { name: "Change number" }));
    expect(screen.getByLabelText("Country")).toHaveValue("CA");
    await user.type(screen.getByLabelText("Mobile number"), "4165550123");
    expect(mocks.startTextingVerification).not.toHaveBeenCalled();
    await user.click(screen.getByRole("switch"));
    await user.click(screen.getByRole("button", { name: "Send verification code" }));
    expect(await screen.findByLabelText("Verification code")).toBeInTheDocument();
    expect(mocks.disconnectTexting).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Cancel number change" }));
    expect(await screen.findByText("+1 ***-***-0123")).toBeInTheDocument();
  });
  it("keeps number changes open until pending enrollment requests settle", async () => {
    const user = userEvent.setup();
    mocks.getTextingConnection.mockResolvedValue({
      id: "connected",
      country: "US",
      maskedPhoneNumber: "+1 ***-***-0123",
      state: "active",
      providerReady: true,
    });
    let resolveStart: ((value: { id: string }) => void) | undefined;
    let resolveVerify: (() => void) | undefined;
    mocks.startTextingVerification.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveStart = resolve;
        }),
    );
    mocks.checkTextingVerification.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveVerify = resolve;
        }),
    );
    renderSettings(false, true);
    await user.click(await screen.findByRole("button", { name: "Change number" }));
    await user.type(screen.getByLabelText("Mobile number"), "5555550124");
    await user.click(screen.getByRole("switch"));
    await user.click(screen.getByRole("button", { name: "Send verification code" }));
    const cancel = screen.getByRole("button", { name: "Cancel number change" });
    expect(cancel).toBeDisabled();
    expect(screen.getByLabelText("Mobile number")).toBeDisabled();
    expect(screen.getByLabelText("Country")).toBeDisabled();
    expect(screen.getByRole("switch")).toBeDisabled();
    await user.click(cancel);
    expect(screen.getByLabelText("Mobile number")).toBeInTheDocument();
    await act(async () => resolveStart?.({ id: "new-challenge" }));
    await user.type(await screen.findByLabelText("Verification code"), "1234");
    expect(cancel).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Verify and connect" }));
    expect(cancel).toBeDisabled();
    await act(async () => resolveVerify?.());
    expect(await screen.findByRole("button", { name: "Change number" })).toBeInTheDocument();
  });

  it("renders a verification-check failure", async () => {
    const user = userEvent.setup();
    mocks.checkTextingVerification.mockRejectedValueOnce(new Error("Provider rejected code"));
    renderSettings();
    await user.type(await screen.findByLabelText("Mobile number"), "5555550123");
    await user.click(screen.getByRole("switch"));
    await user.click(screen.getByRole("button", { name: "Send verification code" }));
    await user.type(await screen.findByLabelText("Verification code"), "1234");
    await user.click(screen.getByRole("button", { name: "Verify and connect" }));
    expect(await screen.findByText(/verify this phone number/)).toBeVisible();
  });

  it("returns to setup when the connection is disconnected", async () => {
    mocks.getTextingConnection.mockResolvedValueOnce({
      id: "connection-4",
      maskedPhoneNumber: "+1 ***-***-0126",
      providerReady: true,
      senderPhoneNumber: "+1 ***-***-0456",
      state: "disconnected",
    });
    renderSettings();
    expect(await screen.findByLabelText("Mobile number")).toBeInTheDocument();
  });
});

it("adds a profile phone using the selected country without assuming consent", async () => {
  mocks.getTextingConnection.mockResolvedValue({
    id: null,
    country: null,
    state: null,
    providerReady: true,
  });
  mocks.startTextingVerification.mockResolvedValue({ id: "canadian-challenge" });
  const user = userEvent.setup();
  renderSettings(false, true);
  await user.click(await screen.findByRole("button", { name: "Add phone number" }));
  expect(screen.getByRole("switch")).not.toBeChecked();
  await user.selectOptions(screen.getByLabelText("Country"), "CA");
  await user.type(screen.getByLabelText("Mobile number"), "4165550199");
  await user.click(screen.getByRole("switch"));
  await user.click(screen.getByRole("button", { name: "Send verification code" }));
  expect(await screen.findByLabelText("Verification code")).toBeVisible();
  expect(mocks.startTextingVerification).toHaveBeenLastCalledWith({
    country: "CA",
    phoneNumber: "4165550199",
    consentAccepted: true,
    consentVersion: textingConsentVersion,
  });
});

it("dismisses inline phone editing and resets consent before reopening", async () => {
  vi.clearAllMocks();
  mocks.getTextingConnection.mockResolvedValue({ id: null, state: null, providerReady: true });
  const user = userEvent.setup();
  renderSettings(false, true, true);
  await user.click(await screen.findByRole("button", { name: "Edit Phone" }));
  await user.selectOptions(screen.getByLabelText("Country"), "CA");
  await user.click(screen.getByRole("switch"));
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Edit Phone" }));
  expect(screen.getByRole("switch")).not.toBeChecked();
  expect(screen.getByLabelText("Country")).toHaveValue("US");
  expect(mocks.startTextingVerification).not.toHaveBeenCalled();
});

it.each([
  ["active", "Connected"],
  ["opted_out", "Texts are stopped. Reply START to restore delivery."],
  ["suspended", "Connection needs attention"],
])("shows the actual %s phone state without inventing a sender", async (state, label) => {
  mocks.getTextingConnection.mockResolvedValue({
    id: "phone",
    state,
    maskedPhoneNumber: "•••0123",
    senderPhoneNumber: null,
    providerReady: true,
  });
  renderSettings(false, false, false, true);
  expect(await screen.findByText(label)).toBeVisible();
  expect(screen.queryByText(/Messages from/)).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Disconnect number" })).toBeEnabled();
});

it("keeps inline enrollment disabled when the deployment lacks SMS capability", async () => {
  mocks.getTextingConnection.mockResolvedValue({ id: null, state: null, providerReady: false });
  const user = userEvent.setup();
  renderSettings(false, true, true);
  await user.click(await screen.findByRole("button", { name: "Edit Phone" }));
  expect(screen.getByText("Texting is not available on this nohmi deployment yet.")).toBeVisible();
  await user.type(screen.getByLabelText("Phone"), "2125550199");
  await user.click(screen.getByRole("switch"));
  expect(screen.getByRole("button", { name: "Send verification code" })).toBeDisabled();
});

it.each([true, false])(
  "keeps a failed phone read unavailable in inline=%s mode",
  async (inline) => {
    mocks.getTextingConnection.mockRejectedValue(new Error("Connection read failed"));
    renderSettings(false, true, inline);
    expect(
      await screen.findByText(inline ? "Unavailable" : "Phone status unavailable"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: inline ? "Edit Phone" : "Add phone number",
        hidden: true,
      }),
    ).toBeDisabled();
  },
);

it("keeps the inline phone dialog open while its code request is pending", async () => {
  mocks.getTextingConnection.mockResolvedValue({ id: null, state: null, providerReady: true });
  const pending = Promise.withResolvers<{ id: string }>();
  mocks.startTextingVerification.mockReturnValue(pending.promise);
  const user = userEvent.setup();
  renderSettings(false, true, true);
  await user.click(await screen.findByRole("button", { name: "Edit Phone" }));
  await user.type(screen.getByLabelText("Phone"), "2125550199");
  // Without consent the form never requests a code, even when submitted directly.
  act(() => screen.getByLabelText("Phone").closest("form")?.requestSubmit());
  expect(mocks.startTextingVerification).not.toHaveBeenCalled();
  await user.click(screen.getByRole("switch"));
  await user.click(screen.getByRole("button", { name: "Send verification code" }));
  await user.keyboard("{Escape}");
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  await act(async () => pending.resolve({ id: "challenge-inline" }));
  expect(await screen.findByLabelText("Verification code")).toBeVisible();
  expect(screen.getByText("Step 2 of 2 · Enter the code sent to your phone.")).toBeVisible();
});
