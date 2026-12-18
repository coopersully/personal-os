// @vitest-environment jsdom
// Registers the module mocks before any app module loads.
import "./app.test-support.js";
import { ApiClientError } from "@personal-os/api-client";
import type { UpdateAccountSetupInput, User } from "@personal-os/domain";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  airQualityDescription,
  formatTimelineTimeRange,
  formatWeatherFreshness,
  positionTimelineEvents,
  todayTimelineDensity,
  todayTimelineItemRange,
  todayTimelineStartMinute,
} from "./app.js";
import {
  configureFinanceWorkspace,
  event,
  expectNoInlineResult,
  fakeAppleAppPassword,
  findToast,
  mocks,
  now,
  secondId,
  setup,
  task,
  thirdId,
  user,
} from "./app.test-support.js";
import { loadAllTaskContainerPages } from "./features/tasks/page.js";

describe("todayTimelineStartMinute", () => {
  it.each([
    [11 * 60, 11 * 60],
    [11 * 60 + 14, 11 * 60],
    [11 * 60 + 15, 11 * 60 + 15],
    [11 * 60 + 30, 11 * 60 + 30],
    [11 * 60 + 44, 11 * 60 + 30],
    [11 * 60 + 55, 11 * 60 + 45],
  ])("anchors minute %i at %i", (currentMinute, expected) => {
    expect(todayTimelineStartMinute(currentMinute)).toBe(expected);
  });
});

describe("todayTimelineItemRange", () => {
  it.each([
    [11 * 60, 12 * 60, { end: 12 * 60, start: 11 * 60 }],
    [11 * 60 + 5, 11 * 60 + 20, { end: 11 * 60 + 30, start: 11 * 60 }],
    [11 * 60 + 30, 11 * 60 + 30, { end: 11 * 60 + 45, start: 11 * 60 + 30 }],
  ])("snaps %i–%i outward to the quarter-hour grid", (start, end, expected) => {
    expect(todayTimelineItemRange(start, end)).toEqual(expected);
  });
});

describe("todayTimelineDensity", () => {
  it.each([
    [15, "compact"],
    [30, "short"],
    [45, "full"],
  ])("uses %s minutes of height as %s density", (duration, density) => {
    expect(todayTimelineDensity(duration)).toBe(density);
  });
});

describe("airQualityDescription", () => {
  it.each([
    [null, "Unavailable"],
    [42, "Good"],
    [59, "Moderate"],
    [125, "Sensitive groups"],
    [175, "Unhealthy"],
    [250, "Very unhealthy"],
    [350, "Hazardous"],
  ])("describes AQI %s as %s", (aqi, expected) => {
    expect(airQualityDescription(aqi)).toBe(expected);
  });
});

describe("formatWeatherFreshness", () => {
  it("uses compact elapsed-time copy", () => {
    const reference = new Date("2026-07-13T12:00:00.000Z").getTime();
    expect(formatWeatherFreshness("2026-07-13T11:57:00.000Z", reference)).toBe("3min ago");
    expect(formatWeatherFreshness("2026-07-13T10:30:00.000Z", reference)).toBe("1hr ago");
    expect(formatWeatherFreshness("2026-07-12T10:30:00.000Z", reference)).toBe("1d ago");
  });
});

it("bounds Tasks container pagination", async () => {
  let pageNumber = 0;
  const loadPage = vi.fn(async () => {
    pageNumber += 1;
    return { items: [], nextCursor: `cursor-${pageNumber}` };
  });

  await expect(loadAllTaskContainerPages(loadPage)).rejects.toThrow(
    "Task container pagination exceeded 100 pages.",
  );
  expect(loadPage).toHaveBeenCalledTimes(100);
});

describe("Personal OS web app", () => {
  it("reads the due ritual only for the Today card, in the browser and the desktop app", async () => {
    mocks.isTauri.mockReturnValue(true);
    const view = setup("/settings?page=profile");
    await waitFor(() => expect(mocks.getMe).toHaveBeenCalled());
    // Nothing floats on the web: pages other than Today never read or show a ritual.
    expect(mocks.getCurrentRitual).not.toHaveBeenCalled();
    view.unmount();
    setup("/today");
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    await waitFor(() => expect(mocks.getCurrentRitual).toHaveBeenCalled());
  });
  it("puts a due ritual card first in the real Today layout", async () => {
    const now = Date.now();
    const definition = {
      id: "morning",
      owner: "today" as const,
      template: "morning" as const,
      title: "Good morning",
      enabled: true,
      trigger: "schedule" as const,
      eventKind: null,
      time: "06:00",
      windowEnds: "next_ritual" as const,
      notify: true,
      liveActivity: true,
      timeZone: "UTC",
      revision: 1,
      enabledAt: new Date(now - 86400000).toISOString(),
      steps: [{ id: "water", label: "Drink water", kind: "checkbox" as const }],
    };
    mocks.getCurrentRitual.mockResolvedValue({
      definitions: [definition],
      current: {
        id: "today",
        ritualId: "morning",
        definitionRevision: 1,
        scheduledLocalDate: new Date(now).toISOString().slice(0, 10),
        timeZone: "UTC",
        dueAt: new Date(now - 1000).toISOString(),
        expiresAt: new Date(now + 3600000).toISOString(),
        definition,
        status: "pending",
        revision: 1,
        settledAt: null,
        responses: [],
        actions: [],
      },
      serverNow: new Date(now).toISOString(),
      streakCount: 2,
      syncStatus: "saved",
    });
    setup("/today");
    const card = await screen.findByRole("region", { name: "Good morning" });
    const layout = card.parentElement!;
    expect(layout).toHaveAttribute("data-page", "today");
    // The card is the first content on Today (after the page's own feedback slot, if any).
    const contentBefore = Array.from(layout.children)
      .slice(0, Array.from(layout.children).indexOf(card))
      .filter((child) => child.textContent?.trim());
    expect(contentBefore).toEqual([]);
    expect(
      card.compareDocumentPosition(screen.getByRole("region", { name: "Today's calendar" })),
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
  it("keeps the landing page on screen while the session check is still running", () => {
    mocks.getMe.mockReturnValue(new Promise(() => {}));
    setup("/");
    expect(
      screen.getByRole("heading", { name: "a little less to keep in your head." }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Opening nohmi")).not.toBeInTheDocument();
  });
  it("renders the public landing page for a visitor after checking their session", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    setup("/");
    expect(
      await screen.findByRole("heading", { name: "a little less to keep in your head." }),
    ).toBeInTheDocument();
    expect(mocks.getMe).toHaveBeenCalled();
    expect(mocks.getCurrentRitual).not.toHaveBeenCalled();
    expect(
      within(screen.getByRole("navigation", { name: "product navigation" })).getByRole("link", {
        name: "sign in",
      }),
    ).toHaveAttribute("href", "/login");
    expect(screen.getAllByRole("link", { name: "use invite code" })[0]).toHaveAttribute(
      "href",
      "/signup",
    );
  });

  it.each(["/", "/login", "/signup", "/forgot-password"])(
    "redirects an already authenticated visitor from %s to Today",
    async (path) => {
      const view = setup(path);
      expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
      expect(view.location.value).toBe("/today");
    },
  );

  it("discards a boot invitation when an authenticated visitor bypasses signup", async () => {
    Object.assign(window, { nohmiSignupCode: "ABCD2345" });
    try {
      const view = setup("/signup");
      await waitFor(() => expect(view.location.value).toBe("/today"));
      expect(window).not.toHaveProperty("nohmiSignupCode");
      expect(mocks.invitationDetails).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(window, "nohmiSignupCode");
    }
  });

  it("uses a boot invitation only on the initial signup visit", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    Object.assign(window, { nohmiSignupCode: "ABCD2345" });
    const view = setup("/signup");
    expect(await screen.findByLabelText("Invite code")).toHaveValue("ABCD2345");
    expect(window).not.toHaveProperty("nohmiSignupCode");
    view.unmount();
    setup("/signup");
    expect(await screen.findByLabelText("Invite code")).toHaveValue("");
    expect(mocks.invitationDetails).toHaveBeenCalledExactlyOnceWith({ inviteCode: "ABCD2345" });
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("recovers a signup fragment when the early script is unavailable", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const view = setup("/signup/?next=%2Ftasks#inviteCode=abcd2345");
    expect(await screen.findByLabelText("Invite code")).toHaveValue("ABCD2345");
    await waitFor(() => expect(view.location.value).toBe("/signup/?next=%2Ftasks"));
    expect(mocks.invitationDetails).toHaveBeenCalledExactlyOnceWith({ inviteCode: "ABCD2345" });
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("clears a malformed signup fragment and leaves manual entry available", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const view = setup("/signup#inviteCode=bad");
    expect(await screen.findByLabelText("Invite code")).toHaveValue("");
    await waitFor(() => expect(view.location.value).toBe("/signup"));
    expect(mocks.invitationDetails).not.toHaveBeenCalled();
  });

  it("opens sign-up directly and keeps auth mode in the URL", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const browser = userEvent.setup();
    const view = setup("/signup");
    expect(await screen.findByLabelText("Confirm password")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Already have an account? Sign in" }));
    await waitFor(() => expect(view.location.value).toBe("/login"));
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(mocks.getCurrentRitual).not.toHaveBeenCalled();
  });

  it("returns to a protected destination after routed login", async () => {
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    mocks.login.mockResolvedValue(user);
    const browser = userEvent.setup();
    const view = setup("/settings?page=security");
    await screen.findByRole("heading", { name: "Login" });
    expect(view.location.value).toBe("/login?next=%2Fsettings%3Fpage%3Dsecurity");
    await browser.type(screen.getByLabelText("Email"), "test@example.com");
    await browser.type(screen.getByLabelText("Password", { exact: true }), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Log in" }));
    await waitFor(() => expect(view.location.value).toBe("/settings?page=security"));
  });
  it("normalizes a signed-out legacy deep link into the sign-in return target", async () => {
    // NOH-156: the gate writes `/login?next=` through the shared contract, so a legacy Settings
    // key returns to its canonical page instead of the written form.
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    const view = setup("/settings?section=security#sessions");
    await screen.findByRole("heading", { name: "Login" });
    expect(view.location.value).toBe("/login?next=%2Fsettings%3Fpage%3Dsecurity%23sessions");
  });

  it("drops an external sign-in return target and returns to Today", async () => {
    mocks.login.mockResolvedValue(user);
    const view = setup(`/login?${new URLSearchParams({ next: "//evil.example/today" })}`);
    await waitFor(() => expect(view.location.value).toBe("/today"));
  });

  it("recovers an invalid signed-in link to its family with one Sonner notice", async () => {
    const view = setup("/tasks?task=not-an-id");
    await waitFor(() => expect(view.location.value).toBe("/tasks"));
    const notice = await screen.findByText("This link can’t be opened in nohmi.");
    expect(notice.closest("[data-sonner-toast]")).not.toBeNull();
    expect(screen.getAllByText("This link can’t be opened in nohmi.")).toHaveLength(1);
  });

  it("shows link-opening failures on the standalone downloads route", async () => {
    mocks.getDesktopRelease.mockResolvedValue({
      status: "available",
      release: {
        version: "0.2.0",
        publishedAt: now,
        notes: "",
        releaseUrl: "https://github.com/coopersully/personal-os/releases/tag/v0.2.0",
        installers: [],
      },
    });
    setup("/downloads");
    const link = await screen.findByRole("link", { name: "View release on GitHub" });
    vi.stubGlobal("__TAURI_INTERNALS__", {});
    mocks.openUrl.mockRejectedValueOnce(new Error("No browser available"));
    fireEvent.click(link);
    expect(await screen.findByText("Could not open the download in your browser")).toBeVisible();
  });

  it("lays out transitive overlaps in stable columns and preserves repeated DST hours", () => {
    const timelineEvent = { ...event, conferenceUrl: null };
    const overlappingEvents = [
      {
        ...timelineEvent,
        endsAt: "2026-07-13T11:00:00.000Z",
        startsAt: "2026-07-13T09:00:00.000Z",
      },
      {
        ...timelineEvent,
        endsAt: "2026-07-13T12:00:00.000Z",
        id: secondId,
        startsAt: "2026-07-13T10:00:00.000Z",
      },
      {
        ...timelineEvent,
        endsAt: "2026-07-13T13:00:00.000Z",
        id: thirdId,
        startsAt: "2026-07-13T11:00:00.000Z",
      },
    ];
    const layouts = positionTimelineEvents(
      overlappingEvents,
      { day: 13, month: 7, year: 2026 },
      "UTC",
    );
    expect(layouts.map(({ column, columns }) => ({ column, columns }))).toEqual([
      { column: 0, columns: 2 },
      { column: 1, columns: 2 },
      { column: 0, columns: 2 },
    ]);
    const simultaneous = positionTimelineEvents(
      overlappingEvents.map((event, index) =>
        index === 1 ? { ...event, startsAt: "2026-07-13T09:00:00.000Z" } : event,
      ),
      { day: 13, month: 7, year: 2026 },
      "UTC",
    );
    expect(simultaneous.map(({ column, columns }) => ({ column, columns }))).toEqual([
      { column: 0, columns: 2 },
      { column: 1, columns: 2 },
      { column: 0, columns: 2 },
    ]);

    const [fallbackHour] = positionTimelineEvents(
      [
        {
          ...timelineEvent,
          endsAt: "2026-11-01T06:30:00.000Z",
          startsAt: "2026-11-01T05:30:00.000Z",
        },
      ],
      { day: 1, month: 11, year: 2026 },
      "America/New_York",
    );
    if (!fallbackHour) throw new Error("Expected the fallback-hour event to be positioned.");
    expect(fallbackHour.endMinute - fallbackHour.startMinute).toBe(60);
    expect(
      formatTimelineTimeRange(
        {
          ...timelineEvent,
          endsAt: "2026-11-01T06:30:00.000Z",
          startsAt: "2026-11-01T05:30:00.000Z",
        },
        "America/New_York",
      ),
    ).toBe("1:30 AM EDT–1:30 AM EST");
  });

  it("shows device conditions in Today without duplicating controls in the header", async () => {
    const getCurrentPosition = vi.fn((success: PositionCallback) =>
      success({ coords: { latitude: 40.7, longitude: -74 } } as GeolocationPosition),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      mocks.getWeather.mockResolvedValueOnce({
        alerts: [
          { kind: "rain", label: "Rain now" },
          { kind: "air_quality", label: "Air quality: sensitive groups" },
        ],
        condition: "Rain",
        location: {
          city: "New York",
          coordinates: { latitude: 40.7, longitude: -74 },
          country: "United States",
          label: "New York, New York, United States",
          mapUrl: "https://www.openstreetmap.org/?mlat=40.7&mlon=-74#map=12/40.7/-74",
          region: "New York",
          shortLabel: "NYC",
          source: "device",
        },
        observedAt: "2026-07-13T11:57:00.000Z",
        temperatureF: 72,
        usAqi: 125,
      });

      const view = setup();
      expect(await screen.findByText("72°")).toBeInTheDocument();
      expect(screen.getByText("3min ago")).toBeInTheDocument();
      expect(screen.getByText("Sensitive groups")).toBeInTheDocument();
      expect(screen.getByText("NYC")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Rain, 72°F" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Weather location: NYC" })).toBeNull();
      expect(getCurrentPosition).toHaveBeenCalledWith(
        expect.any(Function),
        expect.any(Function),
        expect.objectContaining({ maximumAge: 5 * 60_000 }),
      );
      expect(mocks.getWeather).toHaveBeenCalledWith({ latitude: 40.7, longitude: -74 });
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it.each(["ready", "denied", "pending"] as const)(
    "reuses %s device location across Today visits",
    async (result) => {
      let resolveLocation: PositionCallback | undefined;
      const getCurrentPosition = vi.fn(
        (success: PositionCallback, failure: PositionErrorCallback) => {
          resolveLocation = success;
          if (result === "ready")
            success({ coords: { latitude: 40.7, longitude: -74 } } as GeolocationPosition);
          if (result === "denied") failure({ code: 1 } as GeolocationPositionError);
        },
      );
      const original = Object.getOwnPropertyDescriptor(navigator, "geolocation");
      Object.defineProperty(navigator, "geolocation", {
        configurable: true,
        value: { getCurrentPosition },
      });
      try {
        const view = setup();
        const browser = userEvent.setup();
        await screen.findByRole("heading", { name: "up next" });
        expect(getCurrentPosition).toHaveBeenCalledTimes(1);
        await browser.click(screen.getByRole("link", { name: "Mail" }));
        if (result === "pending") {
          act(() =>
            resolveLocation?.({
              coords: { latitude: 40.7, longitude: -74 },
            } as GeolocationPosition),
          );
        }
        await browser.click(screen.getByRole("link", { name: "Today at a Glance" }));
        await screen.findByRole("heading", { name: "up next" });
        expect(getCurrentPosition).toHaveBeenCalledTimes(1);
        if (result !== "denied")
          expect(mocks.getWeather).toHaveBeenCalledWith({ latitude: 40.7, longitude: -74 });
        view.unmount();
      } finally {
        if (original) Object.defineProperty(navigator, "geolocation", original);
        else Reflect.deleteProperty(navigator, "geolocation");
      }
    },
  );

  it("does not request device location outside the Today workspace", () => {
    const getCurrentPosition = vi.fn();
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      const view = setup("/mail");
      expect(getCurrentPosition).not.toHaveBeenCalled();
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("keeps Today usable when device location is denied", async () => {
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure: PositionErrorCallback) =>
      failure({} as GeolocationPositionError),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      const view = setup("/today");
      await screen.findByRole("heading", { name: "up next" });
      expect(getCurrentPosition).toHaveBeenCalled();
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("reports calm home-location conditions and an unavailable air-quality reading", async () => {
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure: PositionErrorCallback) =>
      failure({} as GeolocationPositionError),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      mocks.getMe.mockResolvedValue({
        ...user,
        homeLocation: {
          coordinates: { latitude: 40.7, longitude: -74 },
          label: "New York, New York, United States",
          timezone: "America/New_York",
        },
      });
      mocks.getWeather.mockResolvedValue({
        alerts: [],
        condition: "Clear",
        location: {
          city: "New York",
          coordinates: { latitude: 40.7, longitude: -74 },
          country: "United States",
          label: "New York, New York, United States",
          mapUrl: "https://www.openstreetmap.org/?mlat=40.7&mlon=-74#map=12/40.7/-74",
          region: "New York",
          shortLabel: "NYC",
          source: "home",
        },
        observedAt: now,
        temperatureF: 68,
        usAqi: null,
      });
      const view = setup("/today");
      expect(await screen.findByText("68°")).toBeInTheDocument();
      expect(screen.getByText("Unavailable")).toBeInTheDocument();
      expect(screen.queryByText(/Air quality:/)).not.toBeInTheDocument();
      expect(screen.getByText("NYC")).toBeInTheDocument();
      view.unmount();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("chooses weather presentation for morning, daytime, and evening observations", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      homeLocation: {
        coordinates: { latitude: 40.7, longitude: -74 },
        label: "New York, New York, United States",
        timezone: "America/New_York",
      },
    });
    for (const observedAt of [
      "2026-08-15T12:00:00.000Z",
      "2026-08-15T16:00:00.000Z",
      "2026-08-15T23:00:00.000Z",
    ]) {
      mocks.getWeather.mockResolvedValueOnce({
        alerts: [],
        condition: "Clear",
        location: {
          city: "New York",
          coordinates: { latitude: 40.7, longitude: -74 },
          country: "United States",
          label: "New York, New York, United States",
          mapUrl: "https://www.openstreetmap.org/",
          region: "New York",
          shortLabel: "NYC",
          source: "home",
        },
        observedAt,
        temperatureF: 68,
        usAqi: null,
      });
      const view = setup("/today");
      expect(await screen.findByText("68°")).toBeInTheDocument();
      view.unmount();
    }
  });

  it("keeps responsive workspaces usable without matchMedia", async () => {
    Object.defineProperty(window, "matchMedia", { configurable: true, value: undefined });
    const view = setup("/calendar");
    expect(await screen.findByRole("heading", { name: "Calendar" })).toBeInTheDocument();
    view.unmount();
  });

  it("states honestly why conditions are missing instead of inventing them", async () => {
    const getCurrentPosition = vi.fn((_success: PositionCallback, failure: PositionErrorCallback) =>
      failure({} as GeolocationPositionError),
    );
    const originalGeolocation = Object.getOwnPropertyDescriptor(navigator, "geolocation");
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: { getCurrentPosition },
    });
    try {
      // No device permission and no saved location: say what would fix it.
      const withoutLocation = setup("/today");
      expect(
        await screen.findByText(
          "Allow device location or add a saved location in Account settings.",
        ),
      ).toBeInTheDocument();
      withoutLocation.unmount();

      // A saved location that cannot be read reports the failure rather than
      // presenting a stale or invented reading.
      mocks.getMe.mockResolvedValue({
        ...user,
        homeLocation: {
          coordinates: { latitude: 40.7, longitude: -74 },
          label: "New York, New York, United States",
          timezone: "America/New_York",
        },
      });
      mocks.getWeather.mockRejectedValue(new Error("Weather unavailable"));
      setup("/today");
      expect(
        await screen.findByText("Conditions are temporarily unavailable."),
      ).toBeInTheDocument();
    } finally {
      if (originalGeolocation) Object.defineProperty(navigator, "geolocation", originalGeolocation);
      else Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("keeps obsolete account controls out of the mobile workspace menu", async () => {
    mocks.getMe.mockResolvedValue({ ...user, displayName: "   " });
    const view = setup("/settings?page=profile");

    const sidebar = await screen.findByRole("complementary", {
      name: "Account utility navigation",
    });
    expect(
      within(screen.getByRole("navigation", { name: "Workspace navigation" })).getByRole("link", {
        name: "Settings",
      }),
    ).toHaveAttribute("aria-current", "page");
    expect(within(sidebar).queryByRole("button", { name: "Account menu" })).not.toBeInTheDocument();
    view.unmount();

    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: vi.fn().mockReturnValue({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: true,
        media: "(max-width: 900px)",
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      }),
    });
    const browser = userEvent.setup();
    setup("/settings?page=profile");

    await screen.findByRole("navigation", { name: "Workspace sections" });
    await browser.click(
      within(screen.getByRole("navigation", { name: "Workspace sections" })).getByRole("link", {
        name: "account",
      }),
    );
    expect(screen.queryByRole("button", { name: "test account" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "account" })).toBeInTheDocument();
  });

  it("supports failed login, registration, and authentication errors", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.login.mockRejectedValueOnce(new Error("Wrong password"));
    mocks.register.mockResolvedValue(user);
    setup();
    const browser = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    await browser.type(screen.getByLabelText("Email"), "test@example.com");
    await browser.type(screen.getByLabelText("Password"), "wrong-password");
    await browser.click(screen.getByRole("button", { name: "Log in" }));
    expect(
      await screen.findByText(/Couldn’t confirm whether we could sign in/),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Have an invite? Create an account" }));
    await browser.click(screen.getByRole("button", { name: "Already have an account? Sign in" }));
    await browser.click(screen.getByRole("button", { name: "Have an invite? Create an account" }));
    const inviteCode = screen.getByLabelText("Invite code");
    const displayName = screen.getByLabelText("Name");
    expect(inviteCode).toBeRequired();
    expect(inviteCode.compareDocumentPosition(displayName) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    await browser.type(inviteCode, "ABCD2345");
    expect(mocks.invitationDetails).not.toHaveBeenCalled();
    await browser.type(displayName, "Test User");
    expect(await screen.findByText("Invitation accepted.")).toBeInTheDocument();
    await browser.clear(screen.getByLabelText("Password"));
    await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(mocks.register).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: "Test User",
        email: "test@example.com",
        inviteCode: "ABCD2345",
      }),
    );
  }, 15_000);

  it("prefills a waitlist invite and binds account creation to the current phone challenge", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.invitationDetails.mockResolvedValue({
      valid: true,
      waitlist: { email: "invitee@example.com", displayName: "Alex Rivera" },
    });
    mocks.startInvitationPhoneVerification
      .mockResolvedValueOnce({ challenge: "first" })
      .mockResolvedValueOnce({ challenge: "second" });
    Object.assign(window, { nohmiSignupCode: "ABCD2345" });
    setup("/signup");
    const browser = userEvent.setup();
    expect(await screen.findByDisplayValue("Alex Rivera")).toBeInTheDocument();
    expect(screen.getByLabelText("Email")).toHaveValue("invitee@example.com");
    const phone = screen.getByLabelText("Phone number");
    await browser.type(phone, "(202) 555-0123");
    await browser.click(screen.getByRole("button", { name: "Text me a code" }));
    expect(mocks.startInvitationPhoneVerification).toHaveBeenCalledWith({
      phone: "+12025550123",
      inviteCode: "ABCD2345",
    });
    await browser.type(await screen.findByLabelText("Verification code"), "123456");
    await browser.clear(phone);
    expect(screen.queryByLabelText("Verification code")).toBeNull();
    await browser.type(phone, "+12025550124");
    await browser.click(screen.getByRole("button", { name: "Text me a code" }));
    await browser.type(await screen.findByLabelText("Verification code"), "654321");
    await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    mocks.register
      .mockRejectedValueOnce(
        new ApiClientError({
          code: "invalid_request",
          status: 400,
          message: "Check the verification code and try again.",
        }),
      )
      .mockRejectedValueOnce(
        new ApiClientError({
          code: "invalid_request",
          status: 400,
          message: "Request a new phone verification code.",
        }),
      );
    const code = screen.getByLabelText("Verification code");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() => expect(code).toHaveAttribute("aria-invalid", "true"));
    expect(code).toHaveAccessibleDescription(
      "That code didn’t match. Check the code from your text message.",
    );
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() =>
      expect(code).toHaveAccessibleDescription(
        "This code can no longer be used. Select Send another code.",
      ),
    );
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    await waitFor(() =>
      expect(mocks.register).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "invitee@example.com",
          displayName: "Alex Rivera",
          inviteCode: "ABCD2345",
          phoneCode: "654321",
          phoneChallenge: "second",
        }),
      ),
    );
  }, 15_000);

  it("opens setup immediately for a new account and lets the user exit into Today", async () => {
    const newUser = {
      ...user,
      emailVerified: false,
      setup: {
        completedAt: null,
        currentStep: "welcome" as const,
        dismissedAt: null,
        selectedWorkspaces: ["calendar", "tasks", "mail", "finances"] as const,
        startedAt: null,
        status: "not_started" as const,
      },
    };
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.register.mockResolvedValue(newUser);
    mocks.updateAccountSetup.mockResolvedValue({
      ...newUser,
      setup: { ...newUser.setup, dismissedAt: now, status: "dismissed" },
    });
    setup();
    const browser = userEvent.setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    await browser.type(screen.getByLabelText("Invite code"), "ABCD2345");
    await browser.type(screen.getByLabelText("Name"), "Test User");
    expect(await screen.findByText("Invitation accepted.")).toBeInTheDocument();
    await browser.type(screen.getByLabelText("Email"), "new@example.com");
    await browser.type(screen.getByLabelText("Password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "exit setup" }));
    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
        { action: "dismiss" },
        expect.anything(),
      ),
    );
  });

  it("waits for invitation validation without prematurely reporting a field error", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    let finish: ((result: { valid: boolean }) => void) | undefined;
    mocks.invitationDetails.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    setup();
    const browser = userEvent.setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    const inviteCode = screen.getByLabelText("Invite code");
    await browser.type(inviteCode, "ABCD2345");
    await browser.click(screen.getByLabelText("Name"));
    expect(await screen.findByText("Checking invitation…")).toBeInTheDocument();
    expect(inviteCode).not.toHaveAttribute("aria-invalid", "true");
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(inviteCode).not.toHaveAttribute("aria-invalid", "true");
    expect(mocks.register).not.toHaveBeenCalled();
    finish?.({ valid: false });
    expect(await screen.findByText("This invitation is invalid or expired.")).toBeInTheDocument();
    expect(screen.getAllByText("This invitation is invalid or expired.")).toHaveLength(1);
    expect(inviteCode).toHaveAttribute("aria-invalid", "true");
  });

  it("rejects an invalid invitation on blur before account creation can proceed", async () => {
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.invitationDetails.mockResolvedValueOnce({ valid: false });
    setup();
    const browser = userEvent.setup();

    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    const inviteCode = screen.getByLabelText("Invite code");
    await browser.type(inviteCode, "BAD12345");
    expect(mocks.invitationDetails).not.toHaveBeenCalled();
    await browser.click(screen.getByLabelText("Name"));

    expect(await screen.findByText("This invitation is invalid or expired.")).toBeInTheDocument();
    expect(screen.getAllByText("This invitation is invalid or expired.")).toHaveLength(1);
    expect(mocks.invitationDetails).toHaveBeenCalledWith({ inviteCode: "BAD12345" });
    await browser.click(screen.getByRole("button", { name: "Create account" }));
    expect(screen.getByLabelText("Invite code")).toHaveAttribute("aria-invalid", "true");
    expect(mocks.register).not.toHaveBeenCalled();
  });

  it("resumes saved setup progress and can finish a local-only workspace quickly", async () => {
    const setupUser: User = {
      ...user,
      setup: {
        completedAt: null,
        currentStep: "workspaces" as const,
        dismissedAt: null,
        selectedWorkspaces: ["tasks"] as const,
        startedAt: now,
        status: "in_progress" as const,
      },
    };
    mocks.getMe.mockResolvedValue(setupUser);
    mocks.updateAccountSetup
      .mockResolvedValueOnce({
        ...setupUser,
        setup: { ...setupUser.setup, currentStep: "ready", status: "in_progress" },
      })
      .mockResolvedValueOnce({
        ...setupUser,
        setup: {
          ...setupUser.setup,
          completedAt: now,
          currentStep: "ready",
          status: "complete",
        },
      });
    setup("/today");
    const browser = userEvent.setup();
    expect(
      await screen.findByRole("heading", { name: "What should nohmi help with?" }),
    ).toHaveFocus();
    expect(screen.getByLabelText("Tasks")).toBeChecked();
    expect(screen.getByLabelText("Calendar")).not.toBeChecked();
    await browser.tab();
    expect(screen.getByLabelText("Calendar")).toHaveFocus();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Your workspace is ready." })).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Continue" })).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "open today" }));
    await waitFor(() => {
      expect(mocks.updateAccountSetup).toHaveBeenNthCalledWith(
        1,
        {
          action: "progress",
          currentStep: "ready",
          selectedWorkspaces: ["tasks"],
        },
        expect.anything(),
      );
      expect(mocks.updateAccountSetup).toHaveBeenNthCalledWith(
        2,
        { action: "complete" },
        expect.anything(),
      );
    });
  });

  it("completes setup before handing a ready account to agent access", async () => {
    const setupUser: User = {
      ...user,
      setup: {
        completedAt: null,
        currentStep: "ready" as const,
        dismissedAt: null,
        selectedWorkspaces: ["mail"] as const,
        startedAt: now,
        status: "in_progress" as const,
      },
    };
    let setupState = setupUser.setup;
    mocks.getMe.mockImplementation(async () => ({ ...setupUser, setup: setupState }));
    mocks.updateAccountSetup.mockImplementation(async () => {
      setupState = { ...setupState, completedAt: now, status: "complete" };
      return { ...setupUser, setup: setupState };
    });
    setup("/setup");
    const browser = userEvent.setup();

    expect(
      await screen.findByRole("heading", { name: "Your workspace is ready." }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "connect an agent" }));

    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
        { action: "complete" },
        expect.anything(),
      ),
    );
    expect(
      await screen.findByRole(
        "heading",
        { name: "Connected Agents", level: 1 },
        { timeout: 3_000 },
      ),
    ).toBeInTheDocument();
  });

  it("agent access previews canonical open Tasks", async () => {
    const guide = await mocks.getAgentConnectionGuide();
    mocks.getAgentConnectionGuide.mockResolvedValue({
      ...guide,
      domains: [
        ...guide.domains,
        {
          domain: "tasks",
          readScope: "tasks:read",
          support: "profile_and_attention",
          writeScope: "tasks:write",
        },
      ],
    });
    const setupStatus = await mocks.getAssistantSetupStatus();
    mocks.getAssistantSetupStatus.mockResolvedValue({
      ...setupStatus,
      domains: [
        ...setupStatus.domains,
        {
          approvedProfileStatus: null,
          approvedProfileVersion: null,
          canRead: true,
          canWrite: true,
          domain: "tasks",
          pendingDraftVersion: null,
          profileStatus: null,
          profileVersion: null,
        },
      ],
    });
    mocks.listTasks.mockResolvedValue({ items: [task], nextCursor: null });
    setup("/settings?page=tasks");
    const browser = userEvent.setup();

    await userEvent.click(await screen.findByRole("button", { name: "Setup details" }));
    expect(await screen.findByText("Tasks readiness")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Review checks" }));
    await browser.click(screen.getByRole("button", { name: /Show \d+ completed checks?/ }));
    expect(await screen.findByText("1 open Task in nohmi.")).toBeInTheDocument();
    expect(mocks.listTasks).toHaveBeenCalledWith({ lifecycle: "open", limit: 100 });
  });

  it("uses the real provider flows while progressing through full setup", async () => {
    const setupUser: User = {
      ...user,
      setup: {
        completedAt: null,
        currentStep: "google" as const,
        dismissedAt: null,
        selectedWorkspaces: ["calendar", "tasks", "mail", "finances"],
        startedAt: now,
        status: "in_progress" as const,
      },
    };
    let setupState = setupUser.setup;
    configureFinanceWorkspace();
    mocks.getMe.mockImplementation(async () => ({ ...setupUser, setup: setupState }));
    mocks.isTauri.mockReturnValue(true);
    mocks.listConnectors.mockReset().mockResolvedValue([
      {
        calendarEnabled: true,
        email: "test@example.com",
        id: secondId,
        label: "Google",
        lastSyncedAt: now,
        mailEnabled: true,
        provider: "google",
        syncError: null,
        syncStatus: "idle",
      },
    ]);
    mocks.updateAccountSetup.mockImplementation(async (input: UpdateAccountSetupInput) => {
      setupState =
        input.action === "progress"
          ? {
              ...setupState,
              currentStep: input.currentStep ?? setupState.currentStep,
              selectedWorkspaces: input.selectedWorkspaces ?? setupState.selectedWorkspaces,
              status: "in_progress",
            }
          : input.action === "complete"
            ? { ...setupState, completedAt: now, currentStep: "ready", status: "complete" }
            : { ...setupState, dismissedAt: now, status: "dismissed" };
      return { ...setupUser, setup: setupState };
    });

    setup("/setup");
    const browser = userEvent.setup();
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    expect(await screen.findByText("Google · test@example.com")).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "What should nohmi help with?" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByLabelText("Calendar"));
    expect(screen.getByLabelText("Calendar")).not.toBeChecked();
    await browser.click(screen.getByLabelText("Calendar"));
    expect(screen.getByLabelText("Calendar")).toBeChecked();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("heading", { name: "Hi, Test." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(await screen.findByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add another Google account" }));
    await browser.click(screen.getByLabelText("Mail"));
    await browser.click(screen.getByLabelText("Mail"));
    await browser.click(await screen.findByRole("button", { name: "Connect Google" }));
    await waitFor(() =>
      expect(mocks.getGoogleAuthorizationUrl).toHaveBeenCalledWith({
        returnTo: "/setup",
        services: ["calendar", "mail"],
      }),
    );
    expect(mocks.openUrl).toHaveBeenCalledWith("/settings?google=started");
    await browser.click(screen.getByRole("button", { name: "Cancel" }));

    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Apple accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add an Apple account" }));
    expect(screen.getByLabelText("Apple Account email")).toHaveAttribute("autocomplete", "off");
    expect(screen.getByLabelText("Apple Account email")).toHaveValue("");
    expect(screen.getByLabelText("App-specific password")).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    expect(screen.getByLabelText("App-specific password")).toHaveValue("");
    await browser.click(screen.getByRole("button", { name: "Cancel" }));
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Apple accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add an Apple account" }));
    await browser.type(screen.getByLabelText("Apple Account email"), "person@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), fakeAppleAppPassword);
    await browser.click(screen.getByRole("button", { name: "Connect Apple" }));
    await waitFor(() =>
      expect(mocks.connectICloud).toHaveBeenCalledWith({
        appSpecificPassword: fakeAppleAppPassword,
        calendar: true,
        email: "person@icloud.com",
        mail: true,
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Continue without Apple" }));

    expect(
      await screen.findByRole("heading", { name: "Connect the accounts you track" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Connect your Apple accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await browser.click(screen.getByRole("button", { name: "Continue without Apple" }));
    expect(
      await screen.findByRole("heading", { name: "Connect the accounts you track" }),
    ).toBeInTheDocument();
    await browser.click(
      screen.getByRole("button", { name: /Add (another institution|a financial institution)/ }),
    );
    await browser.click(screen.getByRole("button", { name: "Connect with Plaid" }));
    await waitFor(() => expect(mocks.getPlaidLinkToken).toHaveBeenCalled());
    await waitFor(() => expect(mocks.plaidLink.open).toHaveBeenCalled());
    mocks.plaidLink.onSuccess?.("setup-public-token");
    await waitFor(() =>
      expect(mocks.exchangePlaidToken).toHaveBeenCalledWith({
        intentId: "test-intent",
        institution: null,
        metadata: { institutionId: null, accounts: [] },
        publicToken: "setup-public-token",
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Continue" }));

    expect(
      await screen.findByRole("heading", { name: "Your workspace is ready." }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Back" }));
    expect(
      await screen.findByRole("heading", { name: "Connect the accounts you track" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    const openToday = screen.getByRole("button", { name: "open today" });
    await waitFor(() => expect(openToday).toBeEnabled());
    await browser.click(openToday);
    await waitFor(() =>
      expect(mocks.updateAccountSetup).toHaveBeenLastCalledWith(
        { action: "complete" },
        expect.anything(),
      ),
    );
    expect(
      await screen.findByRole("heading", { name: "up next" }, { timeout: 5_000 }),
    ).toBeInTheDocument();
  }, 15_000);

  it("keeps setup verification and connection failures recoverable", async () => {
    const setupUser: User = {
      ...user,
      emailVerified: false,
      setup: {
        completedAt: null,
        currentStep: "google",
        dismissedAt: null,
        selectedWorkspaces: ["calendar", "mail"],
        startedAt: now,
        status: "in_progress",
      },
    };
    mocks.getMe.mockResolvedValue(setupUser);
    mocks.listConnectors.mockResolvedValue([]);
    const verification = setup("/setup");
    const browser = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Connect your Google accounts" }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Calendar")).not.toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Send another email" }));
    await waitFor(() => expect(mocks.resendEmailVerification).toHaveBeenCalled());
    await findToast("Email sent");
    expectNoInlineResult(/Email sent/);
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await findToast("Still waiting for verification");
    await findToast("Open the link in your inbox, then check again.");
    expectNoInlineResult(/Still waiting for verification/);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    // The same check reports loading, then a failed request, in Sonner.
    let failCheck!: (error: Error) => void;
    mocks.getMe.mockReturnValueOnce(
      new Promise<User>((_, reject) => {
        failCheck = reject;
      }),
    );
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    await findToast("Checking your email…");
    failCheck(new Error("offline"));
    await findToast("Couldn’t check email verification. Try again.");
    expectNoInlineResult(/check email verification/);
    expect(
      screen.queryByRole("heading", { name: "Connect your Google accounts" }),
    ).not.toBeInTheDocument();
    verification.unmount();

    const verifiedUser = { ...setupUser, emailVerified: true };
    mocks.getMe.mockReset().mockResolvedValueOnce(setupUser).mockResolvedValueOnce(verifiedUser);
    mocks.updateAccountSetup.mockResolvedValueOnce({
      ...verifiedUser,
      setup: { ...verifiedUser.setup, currentStep: "google" },
    });
    const verifiedGate = setup("/setup");
    await browser.click(
      await screen.findByRole("button", {
        name: "Continue",
      }),
    );
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    expect(mocks.updateAccountSetup).toHaveBeenCalledWith(
      {
        action: "progress",
        currentStep: "google",
        selectedWorkspaces: ["calendar", "mail"],
      },
      expect.anything(),
    );
    verifiedGate.unmount();

    mocks.getMe.mockResolvedValue({
      ...verifiedUser,
      setup: { ...verifiedUser.setup, currentStep: "verify_email" },
    });
    const verifiedResume = setup("/setup");
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Verify your email" })).not.toBeInTheDocument();
    verifiedResume.unmount();

    mocks.getMe.mockResolvedValue({ ...setupUser, emailVerified: true });
    mocks.getGoogleAuthorizationUrl.mockRejectedValueOnce(new Error("Google unavailable"));
    const google = setup("/setup");
    expect(
      await screen.findByRole("heading", { name: "Connect your Google accounts" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Add a Google account" }));
    await browser.click(screen.getByLabelText("Calendar"));
    await browser.click(screen.getByLabelText("Mail"));
    expect(screen.getByRole("button", { name: "Connect Google" })).toBeDisabled();
    await browser.click(screen.getByLabelText("Mail"));
    await browser.click(screen.getByRole("button", { name: "Connect Google" }));
    expect(await screen.findByText(/connect this account/)).toBeInTheDocument();
    google.unmount();

    let resolveGoogle: ((value: string) => void) | undefined;
    mocks.getGoogleAuthorizationUrl.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveGoogle = resolve;
        }),
    );
    const googlePending = setup("/setup");
    await browser.click(await screen.findByRole("button", { name: "Add a Google account" }));
    await browser.click(await screen.findByLabelText("Calendar"));
    await browser.click(screen.getByRole("button", { name: "Connect Google" }));
    expect(screen.getByRole("button", { name: "Opening Google" })).toBeDisabled();
    resolveGoogle?.("/setup?google=started");
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Connect Google" })).toBeEnabled(),
    );
    googlePending.unmount();

    const appleUser: User = {
      ...setupUser,
      setup: { ...setupUser.setup, currentStep: "icloud" },
    };
    mocks.getMe.mockResolvedValue(appleUser);
    const appleVerification = setup("/setup");
    expect(await screen.findByRole("heading", { name: "Verify your email" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Apple Account email")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Connect your Apple accounts" }),
    ).not.toBeInTheDocument();
    appleVerification.unmount();

    mocks.getMe.mockResolvedValue({ ...appleUser, emailVerified: true });
    let rejectApple: ((error: Error) => void) | undefined;
    mocks.connectICloud.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectApple = reject;
        }),
    );
    const apple = setup("/setup");
    await browser.click(await screen.findByRole("button", { name: "Add an Apple account" }));
    await browser.type(await screen.findByLabelText("Apple Account email"), "person@icloud.com");
    await browser.type(screen.getByLabelText("App-specific password"), fakeAppleAppPassword);
    await browser.click(screen.getByLabelText("Calendar"));
    await browser.click(screen.getByLabelText("Mail"));
    expect(screen.getByRole("button", { name: "Connect Apple" })).toBeDisabled();
    await browser.click(screen.getByLabelText("Calendar"));
    await browser.click(screen.getByRole("button", { name: "Connect Apple" }));
    expect(screen.getByRole("button", { name: "Connecting Apple" })).toBeDisabled();
    rejectApple?.(new Error("Apple unavailable"));
    expect(await screen.findByText(/connect this account/)).toBeInTheDocument();
    mocks.connectICloud.mockRejectedValueOnce(
      new ApiClientError({
        code: "invalid_request",
        status: 400,
        message: "Validation failed",
        details: [{ path: ["email"], code: "invalid_format", format: "email" }],
      }),
    );
    const appleEmail = screen.getByLabelText("Apple Account email");
    await browser.clear(appleEmail);
    await browser.type(appleEmail, "user@localhost");
    await browser.click(screen.getByRole("button", { name: "Connect Apple" }));
    await waitFor(() => expect(appleEmail).toHaveAttribute("aria-invalid", "true"));
    expect(appleEmail).toHaveFocus();
    expect(appleEmail).toHaveAccessibleDescription(
      "Enter an email address in the format name@example.com.",
    );
    expect(
      screen.getAllByText("Enter an email address in the format name@example.com."),
    ).toHaveLength(1);
    apple.unmount();

    mocks.getMe.mockResolvedValue({
      ...setupUser,
      displayName: "",
      setup: { ...setupUser.setup, currentStep: "welcome" },
    });
    mocks.updateAccountSetup.mockRejectedValueOnce(new Error("Setup unavailable"));
    const saveError = setup("/setup");
    expect(await screen.findByRole("heading", { name: "Hi, there." })).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText(/save setup progress/)).toBeInTheDocument();
    saveError.unmount();
  }, 15_000);

  it("summarizes a connected setup source with sparse provider data", async () => {
    mocks.getMe.mockResolvedValue({
      ...user,
      setup: {
        completedAt: null,
        currentStep: "icloud",
        dismissedAt: null,
        selectedWorkspaces: ["calendar"],
        startedAt: now,
        status: "in_progress",
      },
    });
    mocks.listConnectors.mockResolvedValue([
      {
        calendarEnabled: false,
        email: null,
        id: secondId,
        label: "Apple",
        lastSyncedAt: now,
        mailEnabled: false,
        provider: "icloud",
        syncError: null,
        syncStatus: "idle",
      },
    ]);

    setup("/setup");
    const browser = userEvent.setup();

    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(
      screen.getByText("iCloud", { selector: ".account-profile__details" }),
    ).toBeInTheDocument();
    await browser.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("1 account connected")).toBeInTheDocument();
  });

  it("recovers accounts and completes one-time authentication links", async () => {
    const browser = userEvent.setup();
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const recovery = setup();
    await browser.click(await screen.findByRole("button", { name: "Forgot?" }));
    await browser.type(screen.getByLabelText("Email"), "test@example.com");
    await browser.click(screen.getByRole("button", { name: "Send reset link" }));
    await findToast("Check your email");
    await findToast(/password-reset link is on its way/);
    expectNoInlineResult(/password-reset link is on its way/);
    expect(mocks.requestPasswordReset).toHaveBeenCalledWith({ email: "test@example.com" });
    await browser.click(screen.getByRole("button", { name: "Back to sign in" }));
    recovery.unmount();

    window.history.replaceState({}, "", "/?verifyEmail=verification-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const verification = setup("/?verifyEmail=verification-token");
    await browser.click(await screen.findByRole("button", { name: "Confirm email" }));
    await waitFor(() =>
      expect(mocks.confirmEmailVerification).toHaveBeenCalledWith({
        token: "verification-token",
      }),
    );
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    await findToast("Email confirmed");
    expectNoInlineResult(/Your email is confirmed/);
    verification.unmount();

    window.history.replaceState({}, "", "/?resetPassword=reset-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    const passwordReset = setup("/?resetPassword=reset-token");
    await browser.type(await screen.findByLabelText("New password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    await findToast("Password reset");
    await findToast("Sign in with your new password.");
    expectNoInlineResult(/Password reset|password has been reset/);
    expect(screen.getByRole("link", { name: "Return to sign in" })).toHaveAttribute(
      "href",
      "/login",
    );
    expect(mocks.resetPassword).toHaveBeenCalledWith({
      password: "LocalTestOnly123!",
      token: "reset-token",
    });
    passwordReset.unmount();
    window.history.replaceState({}, "", "/");
  });

  it.each(["verifyEmail", "resetPassword"])("ignores an empty %s token", async (parameter) => {
    const landing = setup(`/?${parameter}=`);
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(landing.location.value).toBe("/today");
    landing.unmount();
    const login = setup(`/login?${parameter}=`);
    expect(await screen.findByRole("heading", { name: "up next" })).toBeInTheDocument();
    expect(login.location.value).toBe("/today");
  });

  it("returns to sign in after resetting a password with a cached signed-in session", async () => {
    const browser = userEvent.setup();
    const view = setup("/?resetPassword=reset-token");
    await browser.type(await screen.findByLabelText("New password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await waitFor(() => expect(view.queryClient.getQueryData(["me"])).toEqual(user));
    mocks.getMe.mockRejectedValue(new Error("unauthorized"));
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    await browser.click(await screen.findByRole("link", { name: "Return to sign in" }));
    expect(await screen.findByRole("heading", { name: "Login" })).toBeInTheDocument();
    expect(view.location.value).toBe("/login");
  });

  it("keeps authentication validation and one-time-link failures recoverable", async () => {
    const browser = userEvent.setup();

    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    mocks.invitationDetails.mockRejectedValueOnce(new Error("Invitation lookup failed"));
    const registration = setup();
    await browser.click(
      await screen.findByRole("button", { name: "Have an invite? Create an account" }),
    );
    const inviteCode = screen.getByLabelText("Invite code");
    await browser.type(inviteCode, "SHORT");
    fireEvent.blur(inviteCode);
    expect(
      await screen.findByText("Enter all eight characters from your invitation."),
    ).toBeInTheDocument();
    await browser.clear(inviteCode);
    await browser.type(inviteCode, "ABCD2345");
    fireEvent.blur(inviteCode);
    expect(
      await screen.findByText("Couldn’t check this invitation. Try again."),
    ).toBeInTheDocument();
    const registrationForm = inviteCode.closest("form");
    if (!registrationForm) throw new Error("Registration form was not rendered.");
    fireEvent.submit(registrationForm);
    expect(mocks.register).not.toHaveBeenCalled();
    registration.unmount();

    window.history.replaceState({}, "", "/?verifyEmail=authenticated-token");
    mocks.getMe.mockResolvedValueOnce(user);
    let rejectVerification: ((error: Error) => void) | undefined;
    mocks.confirmEmailVerification.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectVerification = reject;
        }),
    );
    const verification = setup("/?verifyEmail=authenticated-token");
    await browser.click(await screen.findByRole("button", { name: "Confirm email" }));
    expect(screen.getByText("Confirming email")).toBeInTheDocument();
    rejectVerification?.(new Error("Verification expired"));
    expect(
      await screen.findByText(
        "Couldn’t confirm whether we could confirm your email. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).toBeInTheDocument();
    verification.unmount();

    window.history.replaceState({}, "", "/?resetPassword=reset-token");
    mocks.getMe.mockRejectedValueOnce(new Error("unauthorized"));
    let rejectReset: ((error: Error) => void) | undefined;
    mocks.resetPassword.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          rejectReset = reject;
        }),
    );
    const passwordReset = setup("/?resetPassword=reset-token");
    await browser.type(await screen.findByLabelText("New password"), "LocalTestOnly123!");
    await browser.type(screen.getByLabelText("Confirm password"), "LocalTestOnly123!");
    await browser.click(screen.getByRole("button", { name: "Reset password" }));
    expect(screen.getByText("Resetting password")).toBeInTheDocument();
    rejectReset?.(new Error("Reset expired"));
    expect(
      await screen.findByText(
        "Couldn’t confirm whether we could reset your password. Check the latest state before trying again to avoid making the change twice.",
      ),
    ).toBeInTheDocument();
    passwordReset.unmount();
    window.history.replaceState({}, "", "/");
  });
});
