import { expect, it } from "vitest";
import { merchantLabel, titleCaseMerchant } from "./merchant-identity.js";

it.each([
  ["Joe's Pizza", "Joe's Pizza"],
  ["joe's pizzeria", "Joe's Pizzeria"],
  ["Chick-fil-A", "Chick-fil-A"],
  ["MTA", "MTA"],
  ["NORTH STAR CAFE", "North Star Cafe"],
  ["PUBLIC Hotel", "Public Hotel"],
  ["Roundup *PAYPAL *CORNER", "Roundup Paypal Corner"],
  ["Corner Pizzanew", "Corner Pizza"],
  ["Joes Piznew", "Joes Piz"],
  ["AplPay CORNER DISNew", "Corner Dis"],
  ["Renew", "Renew"],
  ["Zelle® Payment to Sam", "Zelle Payment to Sam"],
  ["ACME LLC USA", "Acme LLC USA"],
  ["***", "***"],
])("reads %s as %s", (raw, name) => expect(titleCaseMerchant(raw)).toBe(name));

it("replaces a mangled saved name and keeps a chosen one", () => {
  expect(merchantLabel("Joe's Pizza", "Joe S Pizza")).toBe("Joe's Pizza");
  expect(merchantLabel("MTA", "Mta")).toBe("MTA");
  expect(merchantLabel("Joe's Pizza", "Pizza night")).toBe("Pizza night");
  expect(merchantLabel("Joe's Pizza", null)).toBe("Joe's Pizza");
});
