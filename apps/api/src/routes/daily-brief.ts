import { weatherLocationSearchQuerySchema, weatherQuerySchema } from "@personal-os/domain";
import type { Hono } from "hono";
import type { createAuthService } from "../auth/service.js";
import type { createDailyBriefService } from "../today/daily-brief-service.js";
import type { createWeatherService } from "../today/weather-service.js";
import type { AppEnv } from "../types.js";

/** The day in brief, and the weather it is read under. */
export function registerDailyBriefRoutes({
  app,
  auth,
  dailyBrief,
  weather,
}: {
  app: Hono<AppEnv>;
  auth: ReturnType<typeof createAuthService>;
  dailyBrief: ReturnType<typeof createDailyBriefService>;
  weather: ReturnType<typeof createWeatherService>;
}) {
  app.get("/v1/daily-brief", async (context) => {
    const user = await auth.getUser(context.get("principal").userId);
    return context.json({
      brief: await dailyBrief.dailyBrief(
        user.id,
        user.planningTimezone,
        context.get("principal").scopes,
      ),
    });
  });
  app.get("/v1/weather/locations", async (context) => {
    const { query } = weatherLocationSearchQuerySchema.parse({
      query: context.req.query("query"),
    });
    return context.json({ locations: await weather.searchLocations(query) });
  });
  app.get("/v1/weather", async (context) => {
    const query = weatherQuerySchema.parse({
      latitude: context.req.query("latitude"),
      longitude: context.req.query("longitude"),
    });
    const user = await auth.getUser(context.get("principal").userId);
    return context.json({
      weather: await weather.current({
        ...(query.latitude === undefined || query.longitude === undefined
          ? {}
          : { coordinates: { latitude: query.latitude, longitude: query.longitude } }),
        savedLocation: user.homeLocation,
      }),
    });
  });
}
