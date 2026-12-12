import {
  ritualSkyPresentation,
  type WeatherCoordinates,
  type WeatherSnapshot,
} from "@personal-os/domain";
import { useEffect, useMemo, useState } from "react";
import { api } from "../../api.js";

/** Reuse a granted device location; a decorative sky must never open a permission prompt. */
async function grantedWeatherCoordinates(): Promise<WeatherCoordinates | undefined> {
  if (!navigator.permissions?.query || !navigator.geolocation) return undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const permission = await Promise.race([
      navigator.permissions.query({ name: "geolocation" }),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), 500);
      }),
    ]);
    if (permission?.state !== "granted") return undefined;
    return await new Promise((resolve) =>
      navigator.geolocation.getCurrentPosition(
        (position) =>
          resolve({ latitude: position.coords.latitude, longitude: position.coords.longitude }),
        () => resolve(undefined),
        { enableHighAccuracy: false, maximumAge: 10 * 60_000, timeout: 3000 },
      ),
    );
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** Account weather reuses existing location consent or the saved location; it never requests permission. */
export function useRitualWeather(enabled: boolean) {
  const [weather, setWeather] = useState<WeatherSnapshot>();
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let inFlight = false;
    async function refresh() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const coordinates = await grantedWeatherCoordinates();
        if (!active) return;
        const snapshot = await api.getWeather(coordinates);
        if (active) setWeather(snapshot);
      } catch {
        // A failed read clears the observation; the scene falls back without blocking the ritual.
        if (active) setWeather(undefined);
      } finally {
        inFlight = false;
      }
    }
    void refresh();
    const timer = setInterval(() => void refresh(), 10 * 60_000);
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [enabled]);
  return weather;
}
export function RitualWeatherSky({
  kind,
  timeZone = "UTC",
  thumbnail = false,
  observed,
}: {
  kind: "morning" | "evening";
  timeZone?: string;
  thumbnail?: boolean;
  /** A caller that already reads ritual weather shares it, so the scene makes no second request. */
  observed?: { weather: WeatherSnapshot | undefined };
}) {
  const own = useRitualWeather(!thumbnail && !observed);
  const weather = observed ? observed.weather : own;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (thumbnail) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [thumbnail]);
  // Thumbnails show representative morning/evening lighting and never initiate network work.
  const instant = thumbnail ? Date.UTC(2026, 0, 1, kind === "morning" ? 7 : 20) : now;
  const sky = useMemo(
    () => ritualSkyPresentation(instant, thumbnail ? "UTC" : timeZone, weather),
    [instant, thumbnail, timeZone, weather],
  );
  // The iPhone sky everywhere: two colours and a light haze, nothing drawn on top.
  return (
    <div
      className="ritual-scene"
      aria-hidden="true"
      data-sky-phase={sky.phase}
      data-sky-condition={sky.condition}
      data-sky-source={sky.source}
      data-sky-dark={sky.dark}
      data-sky-top-dark={sky.topDark}
      data-sky-bottom-dark={sky.bottomDark}
      style={{ background: `linear-gradient(180deg, ${sky.topColor}, ${sky.bottomColor})` }}
    >
      <div
        className="ritual-scene__haze"
        style={{
          background: `linear-gradient(180deg, transparent 35%, ${sky.hazeColor})`,
          opacity: sky.hazeOpacity,
        }}
      />
    </div>
  );
}
