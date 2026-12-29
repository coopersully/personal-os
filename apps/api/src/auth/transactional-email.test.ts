// @vitest-environment jsdom
import { type EmailEvent, transactionalEmail } from "./transactional-email.js";

const base = "https://app.nohmi.xyz";
const to = "fixture@example.test";
const token = 'sample/+?&="#<tag>';
const encoded = encodeURIComponent(token);
const examples: Record<EmailEvent["kind"], { event: EmailEvent; path: string; detail: string }> = {
  verification: {
    event: { kind: "verification", code: "048213", token },
    path: `/?verifyEmail=${encoded}`,
    detail: "24 hours",
  },
  password_reset: {
    event: { kind: "password_reset", token },
    path: `/?resetPassword=${encoded}`,
    detail: "1 hour",
  },
  email_changed: {
    event: { kind: "email_changed" },
    path: "/support",
    detail: "If you didn’t make this change",
  },
  waitlist: {
    event: { kind: "waitlist", token },
    path: `/welcome/#waitlist-confirm=${encoded}`,
    detail: "30 minutes",
  },
  invitation: {
    event: { kind: "invitation", code: token, expiresAt: "2027-01-11T17:30:00Z" },
    path: `/signup#inviteCode=${encoded}`,
    detail: "January 11, 2027 at 5:30 PM UTC",
  },
};

describe("nohmi transactional mail", () => {
  for (const { event, path, detail } of Object.values(examples)) {
    it(`gives ${event.kind} recipients the same action and guidance in HTML and text`, () => {
      const message = transactionalEmail(base, to, event);
      expect(message.to).toBe(to);
      expect(message.subject).toContain("nohmi");
      const doc = new DOMParser().parseFromString(message.html, "text/html");
      expect(doc.documentElement.lang).toBe("en");
      expect(doc.title).toBe(message.subject);
      expect(doc.querySelectorAll("h1")).toHaveLength(1);
      expect(doc.querySelectorAll("a")).toHaveLength(1);
      const link = doc.querySelector("a");
      expect(link?.href).toBe(base + path);
      expect(message.text.split("\n").at(-1)).toBe(link?.href);
      expect(link?.textContent).toMatch(
        /^(Confirm email|Reset password|Create account|Contact support|Open waitlist page)$/,
      );
      expect(
        doc.querySelectorAll('table:not([role="presentation"]),script,form,iframe,tag'),
      ).toHaveLength(0);
      expect(doc.querySelector("img")?.getAttribute("alt")).toBe("");
      const preview = doc.querySelector('[aria-hidden="true"]')?.textContent;
      expect(preview).toBeTruthy();
      expect(preview).not.toBe(message.subject);
      expect(message.html).not.toContain(to);
      expect(message.text).not.toContain(to);
      expect(message.html.split(base + path)).toHaveLength(2);
      expect([message.subject, preview, doc.body.textContent].join(" ")).not.toMatch(
        /sample|fixture@|https?:\/\//,
      );
      expect(doc.body.textContent).toContain(detail);
      // Verify reading order and content still work without media or CSS.
      for (const el of doc.querySelectorAll("img,style,[aria-hidden=true]")) el.remove();
      for (const el of doc.querySelectorAll("h1,p,a")) {
        expect(message.text).toContain(el.textContent);
      }
      expect(doc.body.textContent).toContain("nohmi");
      expect(message.html.length).toBeLessThan(15000);
    });
  }
  it("leaves the origin under configuration control", () => {
    const event = { kind: "password_reset", token: "//example.test" } as const;
    for (const base of ["javascript:alert(1)", "https://secret@invalid.example"]) {
      expect(() => transactionalEmail(base, to, event)).toThrow();
    }
    expect(transactionalEmail("http://localhost:8081/", to, event).text).toContain(
      "http://localhost:8081/?resetPassword=%2F%2Fexample.test",
    );
  });
});
