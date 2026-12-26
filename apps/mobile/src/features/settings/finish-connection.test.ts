import { expect, it } from "vitest";
import { connectionAnswer, connectionAppLink } from "./finish-connection";

const search = "?provider=google&state=oauth_a&code=4%2F0Ab";
const device = (userAgent: string, maxTouchPoints = 0) => ({ userAgent, maxTouchPoints });

it("reads a provider's whole answer and nothing less", () => {
  expect(connectionAnswer(search)).toEqual({ provider: "google", state: "oauth_a", code: "4/0Ab" });
  expect(connectionAnswer("?provider=google&code=a")).toBeNull();
  expect(connectionAnswer("?provider=other&state=a")).toBeNull();
});

it("carries the answer into the app of the device it came back to", () => {
  const phone = `personal-os://settings/connections/finish${search}`;
  expect(connectionAppLink(search, device("iPhone; CPU iPhone OS 20_0"))).toBe(phone);
  expect(connectionAppLink(search, device("Macintosh; Intel Mac OS X", 5))).toBe(phone);
  for (const userAgent of ["Macintosh; Intel Mac OS X", "Windows NT 10.0"]) {
    const link = new URL(String(connectionAppLink(search, device(userAgent))));
    expect(link.protocol).toBe("nohmi:");
    expect(link.host).toBe("open");
    expect(link.searchParams.get("path")).toBe(`/settings/connections/finish${search}`);
  }
  expect(connectionAppLink(search, device("X11; Linux x86_64"))).toBeNull();
});
