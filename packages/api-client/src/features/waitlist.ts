export const waitlistPath = "/v1/waitlist";

export function joinWaitlist(baseUrl: string, form: FormData) {
  return fetch(new URL(waitlistPath, baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      firstName: form.get("firstName"),
      lastName: form.get("lastName"),
      email: form.get("email"),
      intendedUse: form.get("intendedUse"),
    }),
    signal: AbortSignal.timeout(15000),
  });
}

export function confirmWaitlist(baseUrl: string, token: string) {
  return fetch(new URL(waitlistPath + "/confirm", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
    signal: AbortSignal.timeout(15000),
  });
}
