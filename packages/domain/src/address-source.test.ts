import { expect, it } from "vitest";
import { addressSource } from "./address-source.js";

it("counts one IPv6 network as one source", () => {
  expect(addressSource("192.0.2.1")).toBe("192.0.2.1");
  expect(addressSource("::ffff:192.0.2.1")).toBe("::ffff:192.0.2.1");
  expect(addressSource("2001:db8:0:1::5")).toBe("2001:db8:0:1::/64");
  expect(addressSource("2001:0DB8:0:1:a:b:c:d")).toBe("2001:db8:0:1::/64");
  expect(addressSource("2001:db8::5")).toBe("2001:db8:0:0::/64");
  expect(addressSource("::1")).toBe("0:0:0:0::/64");
  expect(addressSource("2001:db8::")).toBe("2001:db8:0:0::/64");
});
