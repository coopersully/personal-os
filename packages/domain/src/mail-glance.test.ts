import {
  MAIL_GLANCE_REASON_MAX,
  mailGlanceFooter,
  mailGlanceQuerySchema,
  mailGlanceReason,
  mailGlanceSchema,
} from "./mail-glance.js";

describe("the Mail glance contract", () => {
  it("parses a comma-separated account filter and refuses non-IDs", () => {
    const id = "6f1c1a52-3f0f-4c63-9a4a-0b8f6d5d1e11";
    expect(mailGlanceQuerySchema.parse({ accountIds: `${id},` })).toEqual({ accountIds: [id] });
    expect(mailGlanceQuerySchema.parse({})).toEqual({});
    expect(mailGlanceQuerySchema.safeParse({ accountIds: "inbox" }).success).toBe(false);
  });

  it("keeps an agent's reason to one widget line, cut at a word", () => {
    expect(mailGlanceReason(null)).toBeNull();
    expect(mailGlanceReason("   ")).toBeNull();
    expect(mailGlanceReason("  Asks about\nSaturday  ")).toBe("Asks about Saturday");
    const long = mailGlanceReason("word ".repeat(60));
    expect(long?.length).toBeLessThanOrEqual(MAIL_GLANCE_REASON_MAX);
    expect(long?.endsWith("word…")).toBe(true);
    const unbroken = mailGlanceReason("x".repeat(300));
    expect(unbroken).toHaveLength(MAIL_GLANCE_REASON_MAX);
  });

  it("writes the footer from what is waiting and handled, leaving out zero parts", () => {
    expect(mailGlanceFooter({ handledToday: 45, waiting: 2 })).toBe("2 waiting · 45 handled today");
    expect(mailGlanceFooter({ handledToday: 3, waiting: 0 })).toBe("3 handled today");
    expect(mailGlanceFooter({ handledToday: 0, waiting: 0 })).toBe("");
  });

  it("rejects a payload from another version so cached widgets never misread it", () => {
    const glance = {
      accountIds: [],
      checkedAt: null,
      counts: { handledToday: 0, needReply: 0, newSenders: 0, waiting: 0 },
      generatedAt: "2026-12-07T09:40:00.000Z",
      needsReply: [],
      nextNewSender: null,
      version: 1,
      waitingOn: [],
    };
    expect(mailGlanceSchema.parse(glance)).toEqual(glance);
    expect(mailGlanceSchema.safeParse({ ...glance, version: 2 }).success).toBe(false);
  });
});
