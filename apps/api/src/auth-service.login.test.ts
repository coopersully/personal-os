import type { Database } from "@personal-os/database";
import { createAuthService } from "./auth-service.js";
import { verifyPassword } from "./security.js";

vi.mock("./security.js", async (importOriginal) => {
  const security = await importOriginal<typeof import("./security.js")>();
  return { ...security, verifyPassword: vi.fn(security.verifyPassword) };
});

describe("sign in", () => {
  it("does the same password work when no account has the email", async () => {
    const db = {
      select: () => ({ from: () => ({ where: () => ({ limit: async () => [] }) }) }),
    } as unknown as Database;
    const auth = createAuthService({ db, now: () => new Date(), sessionTtlDays: 30 });

    await expect(
      auth.login(
        { email: "nobody@example.com", password: "LocalTestOnly123!" },
        { ipAddress: null, userAgent: null },
      ),
    ).rejects.toMatchObject({
      code: "unauthorized",
      message: "The email or password is incorrect.",
    });

    expect(verifyPassword).toHaveBeenCalledOnce();
    const [password, encoded] = vi.mocked(verifyPassword).mock.calls[0] ?? [];
    expect(password).toBe("LocalTestOnly123!");
    // A malformed value would return before hashing, which is the fast answer being avoided.
    const [algorithm, salt = "", digest = ""] = (encoded ?? "").split("$");
    expect(algorithm).toBe("scrypt");
    expect(Buffer.from(salt, "base64url")).toHaveLength(16);
    expect(Buffer.from(digest, "base64url")).toHaveLength(64);
  });
});
