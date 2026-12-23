import {
  appearanceIconNames,
  appearanceSchema,
  searchAppearanceIcons,
  setAppearanceInputSchema,
  suggestAppearanceIcon,
} from "./appearance.js";

describe("appearance", () => {
  it.each([
    ["Weekly groceries", "groceries"],
    ["Workout plan", "exercise"],
    ["Emergency fund", "umbrella"],
    ["Trip to Lisbon", "travel"],
    ["Movie night", "entertainment"],
    ["Mom’s birthday!", "gift"],
    ["Rent", "home"],
    ["Workshop", null],
    ["", null],
    ["🎉", null],
  ])("suggests an icon for %s", (name, icon) => {
    expect(suggestAppearanceIcon(name)).toBe(icon);
  });

  it("finds icons by the start of any word, and lists all of them for an empty search", () => {
    expect(searchAppearanceIcons("doc")).toEqual(expect.arrayContaining(["health", "note"]));
    expect(searchAppearanceIcons("rainy d")).toEqual(["umbrella"]);
    expect(searchAppearanceIcons("zzz")).toEqual([]);
    expect(searchAppearanceIcons(" ")).toEqual(appearanceIconNames);
  });

  it("accepts one changed field and turns an empty description into none", () => {
    expect(setAppearanceInputSchema.parse({ color: "#3B82F6" })).toEqual({ color: "#3b82f6" });
    expect(setAppearanceInputSchema.parse({ icon: null, description: "  " })).toEqual({
      icon: null,
      description: null,
    });
    expect(setAppearanceInputSchema.safeParse({}).success).toBe(false);
    expect(setAppearanceInputSchema.safeParse({ color: "blue" }).success).toBe(false);
    expect(setAppearanceInputSchema.safeParse({ icon: "rocketship" }).success).toBe(false);
  });

  it("still reads an icon added after this version shipped", () => {
    const later = {
      kind: "goal",
      recordId: "0b6f1c1e-6f0e-4d5e-9a63-0b2f7a3c1d11",
      icon: "rocketship",
      color: null,
      description: null,
      updatedAt: "2026-12-23T12:00:00.000Z",
    };
    expect(appearanceSchema.parse(later).icon).toBe("rocketship");
  });
});
