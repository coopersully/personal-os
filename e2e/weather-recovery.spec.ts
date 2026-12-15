import { expect, test } from "@playwright/test";
import { weatherSnapshot, weatherSnapshotRoute } from "./weather-fixtures.js";

test("unavailable weather leaves Today usable and shows weather once it returns", async ({
  page,
}) => {
  let available = false;
  let requests = 0;
  await page.route(weatherSnapshotRoute, (route) => {
    if (route.request().method() !== "GET") return route.continue();
    requests++;
    return available
      ? route.fulfill({ json: { weather: weatherSnapshot } })
      : route.fulfill({
          status: 503,
          json: {
            error: {
              code: "internal_error",
              message: "Weather unavailable",
              requestId: "qa-weather-unavailable",
            },
          },
        });
  });
  const failed = page.waitForResponse(
    (response) => weatherSnapshotRoute.test(response.url()) && response.status() === 503,
  );
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo+full@nohmi.test");
  await page.getByLabel("Password", { exact: true }).fill("#%YxqD2Kz%8S#3");
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await failed;
  // Weather is optional context: a provider outage never holds Today behind the reconnect gate.
  await expect(page.getByRole("heading", { name: "up next" })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Let’s reconnect" })).toHaveCount(0);
  expect(requests).toBeGreaterThan(0);

  available = true;
  await page.reload();
  await expect(page.getByRole("heading", { name: "up next" })).toBeVisible();
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await page.getByRole("combobox", { name: "Weather visibility" }).selectOption("show");
  await page.keyboard.press("Escape");
  const weather = page.getByRole("region", { name: "Weather", exact: true });
  await expect(weather.getByText("72°", { exact: true })).toBeVisible();
  await expect(weather.getByText("Clear", { exact: true })).toBeVisible();
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: /^Calendar view:/ })).toBeVisible();
});
