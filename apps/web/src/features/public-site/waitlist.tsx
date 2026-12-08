import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Button } from "../../components/ui/button.js";
import { Input } from "../../components/ui/input.js";
import { Textarea } from "../../components/ui/textarea.js";
import { EmailField, TextField } from "../../components/auth-fields.js";
import { Field, FieldGroup, FieldLabel } from "../../components/ui/field.js";

export function Waitlist() {
  const [pending, setPending] = useState(false);
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    setPending(true);
    const id = toast.loading("Joining the waitlist…");
    try {
      const response = await fetch(
        new URL("/v1/waitlist", import.meta.env.VITE_API_BASE_URL || window.location.origin),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (response.status !== 204) {
        toast.error(
          response.status === 429
            ? "Too many requests. Try again shortly."
            : response.status === 409
              ? "These contact details are already in use. Check them or sign in."
              : response.status === 400
                ? "Check your email and phone number. Include the country code outside the US."
                : "Couldn’t join the waitlist. Try again.",
          { id },
        );
        return;
      }
      form.reset();
      toast.success("You’re on the waitlist.", { id });
    } catch {
      toast.error("Couldn’t join the waitlist. Try again.", { id });
    } finally {
      setPending(false);
    }
  }
  return (
    <section
      id="waitlist"
      className="site-tile site-waitlist scroll-mt-20"
      aria-labelledby="waitlist-heading"
    >
      <div className="site-waitlist__copy">
        <h2 id="waitlist-heading">Join the waitlist.</h2>
        <p>Request early access to nohmi.</p>
      </div>
      <form method="post" action="/v1/waitlist" onSubmit={join}>
        <FieldGroup className="gap-4">
          <div className="grid gap-3 min-[360px]:grid-cols-2">
            <TextField
              className="h-8"
              label="First name"
              name="firstName"
              autoComplete="given-name"
              required
              maxLength={100}
            />
            <TextField
              className="h-8"
              label="Last name"
              name="lastName"
              autoComplete="family-name"
              required
              maxLength={100}
            />
          </div>
          <EmailField className="h-8" name="email" autoComplete="email" required maxLength={254} />
          <Field>
            <FieldLabel htmlFor="waitlist-phone">Phone</FieldLabel>
            <Input
              id="waitlist-phone"
              name="phone"
              type="tel"
              placeholder="+1 202 555 0123"
              autoComplete="tel"
              required
              maxLength={40}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="waitlist-use">How will you use nohmi?</FieldLabel>
            <Textarea id="waitlist-use" name="intendedUse" required maxLength={2000} rows={2} />
          </Field>
          <Button type="submit" disabled={pending} className="w-full">
            join the waitlist
          </Button>
        </FieldGroup>
      </form>
      <Button asChild variant="ghost" className="site-waitlist__invite">
        <a href="/signup">use invite code</a>
      </Button>
    </section>
  );
}
