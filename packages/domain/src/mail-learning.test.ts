import {
  answerMailLearningInputSchema,
  MAIL_SHARED_DOMAINS,
  type MailSenderSignals,
  mailDomainSuggestions,
  mailHabitKey,
  mailSenderHabit,
} from "./mail-learning.js";

const none: MailSenderSignals = {
  address: "a@b.example",
  conversations: 0,
  replies: 0,
  replyMinutes: null,
  stars: 0,
  answeredYes: 0,
  answeredNo: 0,
  openedThenArchived: 0,
  neverOpened: 0,
};

describe("mail sender habits", () => {
  it("learns needs-you from replies or steady engagement, unless answers say otherwise", () => {
    expect(mailSenderHabit(none)).toBeNull();
    expect(mailSenderHabit({ ...none, replies: 2 })).toBe("needs_you");
    expect(mailSenderHabit({ ...none, replies: 1 })).toBeNull();
    expect(mailSenderHabit({ ...none, stars: 2, answeredYes: 1 })).toBe("needs_you");
    expect(mailSenderHabit({ ...none, replies: 2, answeredNo: 1 })).toBeNull();
  });

  it("learns not-needed only with no engagement at all", () => {
    expect(mailSenderHabit({ ...none, neverOpened: 3, openedThenArchived: 2 })).toBe("not_needed");
    expect(mailSenderHabit({ ...none, neverOpened: 4 })).toBeNull();
    expect(mailSenderHabit({ ...none, answeredNo: 2 })).toBe("not_needed");
    expect(mailSenderHabit({ ...none, neverOpened: 9, stars: 1 })).toBeNull();
  });

  it("suggests a domain rule from three not-needed senders, never for shared mail domains", () => {
    const habit = (sender: string, kind: "needs_you" | "not_needed" = "not_needed") => ({
      kind,
      sender,
    });
    expect(
      mailDomainSuggestions([
        habit("a@shop.example"),
        habit("b@shop.example"),
        habit("c@Shop.example"),
        habit("d@shop.example", "needs_you"),
        habit("a@gmail.com"),
        habit("b@gmail.com"),
        habit("c@gmail.com"),
        habit("a@two.example"),
        habit("b@two.example"),
      ]),
    ).toEqual([
      {
        domain: "shop.example",
        key: "not_needed_domain:shop.example",
        senders: ["a@shop.example", "b@shop.example", "c@Shop.example"],
        summary: "Mail from anyone at shop.example usually doesn’t need you.",
      },
    ]);
  });

  it("never suggests a rule for Apple's private relay or other shared mail domains", () => {
    const relay = ["a", "b", "c"].map((name) => ({
      kind: "not_needed" as const,
      sender: `${name}@privaterelay.appleid.com`,
    }));
    expect(mailDomainSuggestions(relay)).toEqual([]);
    for (const domain of ["pm.me", "ymail.com", "gmx.de", "hotmail.co.uk", "qq.com"])
      expect(MAIL_SHARED_DOMAINS).toContain(domain);
  });

  it("keys habits by lowercased address and accepts only known answers", () => {
    expect(mailHabitKey("needs_you", " Pat@Example.COM ")).toBe("needs_you:pat@example.com");
    expect(answerMailLearningInputSchema.safeParse({ key: "k", answer: "restore" }).success).toBe(
      true,
    );
    expect(answerMailLearningInputSchema.safeParse({ key: "k", answer: "send" }).success).toBe(
      false,
    );
  });
});
