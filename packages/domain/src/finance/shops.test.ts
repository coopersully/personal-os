import { expect, it } from "vitest";
import { shopName, shopNames } from "./shops.js";

it.each([
  ["APLPAY CORNER COF NEW YORK NY", "Corner Cof"],
  ["SQ *CORNER COFFEE", "Corner Coffee"],
  ["TST* Olmsted", "Olmsted"],
  ["MARKET & DELI #1204 BROOKLYN NY", "Market & Deli"],
  ["GAS STOP 004521", "Gas Stop"],
  ["Corner Coffee ", "Corner Coffee"],
  // An ordinary name keeps words a processor also uses, and a number that is its name.
  ["Sp Books", "Sp Books"],
  ["Studio 54", "Studio 54"],
  ["12345", "12345"],
  // American Express runs "NEW YORK" into a name it cut short, whatever is left of it.
  ["Corner Piznew", "Corner Piz"],
  ["Upside Pnew", "Upside"],
  ["AplPay CORNER DISNew", "Corner Dis"],
  ["AplPay CORNER ETIX877-555-0100", "Corner Etix"],
  ["Studio Anew", "Studio Anew"],
  ["Renew", "Renew"],
])("reads %s as %s", (raw, name) => expect(shopName(raw)).toBe(name));

it("gives one shop one name", () => {
  const names = shopNames(["APLPAY CORNER COF NEW", "Corner Coffee", "corner coffee", "Corner"]);
  expect(names.get("APLPAY CORNER COF NEW")).toBe("Corner Coffee");
  expect(names.get("corner coffee")).toBe("Corner Coffee");
  // A whole word is not a shortened one.
  expect(names.get("Corner")).toBe("Corner");
});
