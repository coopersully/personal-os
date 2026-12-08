export const waitlistPath = "/v1/waitlist";

export function joinWaitlist(baseUrl: string, form: FormData) {
  return fetch(new URL(waitlistPath, baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      firstName: form.get("firstName"),
      lastName: form.get("lastName"),
      email: form.get("email"),
      phone: form.get("phone"),
      intendedUse: form.get("intendedUse"),
    }),
    signal: AbortSignal.timeout(15000),
  });
}
