import { expect, it } from "vitest";
import { routeParam } from "./route-param";

it("reads one non-empty value and treats repeated or empty values as absent", () => {
  expect(routeParam("attention:abc")).toBe("attention:abc");
  expect(routeParam(undefined)).toBeUndefined();
  expect(routeParam("")).toBeUndefined();
  expect(routeParam(["/calendar", "/calendar?view=month"])).toBeUndefined();
  expect(routeParam([])).toBeUndefined();
});
