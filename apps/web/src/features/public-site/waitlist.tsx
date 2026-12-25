import { confirmWaitlist, joinWaitlist, waitlistPath } from "@personal-os/api-client/waitlist";
import { type FormEvent, useEffect, useState } from "react";
import { toast } from "sonner";
import { EmailField, TextField } from "../../components/auth-fields.js";
import { Button } from "../../components/ui/button.js";
import { Field, FieldGroup, FieldLabel } from "../../components/ui/field.js";
import { Textarea } from "../../components/ui/textarea.js";

function confirmationToken() {
  return new URLSearchParams(window.location.hash.slice(1)).get("waitlist-confirm");
}

export function Waitlist() {
  const [pending, setPending] = useState(false);
  const [token, setToken] = useState("");
  useEffect(() => {
    const pendingToken = confirmationToken();
    if (pendingToken) {
      setToken(pendingToken);
      document.getElementById("waitlist")?.scrollIntoView?.();
    }
  }, []);
  const apiBase = () =>
    new URL(import.meta.env.VITE_API_BASE_URL || "/", window.location.origin).href;
  function clearConfirmation() {
    setToken("");
    // The request may finish after the visitor follows another link.
    if (/^\/(?:welcome\/)?$/.test(window.location.pathname) && confirmationToken() === token)
      window.history.replaceState(window.history.state, "", "#waitlist");
  }
  async function confirm() {
    if (pending) return;
    setPending(true);
    const id = toast.loading("Confirming your email…");
    try {
      const response = await confirmWaitlist(apiBase(), token);
      if (response.status !== 204) {
        if (response.status === 400) {
          clearConfirmation();
          toast.error("This link has expired or was used. Request a new email.", { id });
        } else toast.error("Couldn’t confirm your email. Try again.", { id });
        return;
      }
      clearConfirmation();
      toast.success("Email confirmed.", { id });
    } catch {
      toast.error("Couldn’t confirm your email. Try again.", { id });
    } finally {
      setPending(false);
    }
  }
  async function join(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    const id = toast.loading("Sending confirmation…");
    try {
      const response = await joinWaitlist(apiBase(), data);
      if (response.status !== 204) {
        toast.error(
          response.status === 429
            ? "Too many requests. Try again in 15 minutes."
            : response.status === 400
              ? "Check your email address and required fields."
              : "Couldn’t send your confirmation. Try again.",
          { id },
        );
        return;
      }
      form.reset();
      toast.success("Check your email to confirm your waitlist request.", { id });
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
        <p>nohmi is in alpha. Request early access.</p>
      </div>
      {token ? (
        <Button onClick={confirm} disabled={pending}>
          Confirm email
        </Button>
      ) : (
        <form method="post" action={waitlistPath} onSubmit={join}>
          <FieldGroup className="gap-4">
            <div className="grid gap-3 min-[360px]:grid-cols-2">
              <TextField
                label="First name"
                name="firstName"
                autoComplete="given-name"
                required
                maxLength={100}
              />
              <TextField
                label="Last name"
                name="lastName"
                autoComplete="family-name"
                required
                maxLength={100}
              />
            </div>
            <EmailField name="email" autoComplete="email" required maxLength={254} />
            <Field>
              <FieldLabel htmlFor="waitlist-use">How will you use nohmi?</FieldLabel>
              <Textarea id="waitlist-use" name="intendedUse" required maxLength={2000} rows={2} />
            </Field>
            <Button type="submit" disabled={pending} className="w-full">
              join the waitlist
            </Button>
          </FieldGroup>
        </form>
      )}
      <Button asChild variant="ghost" className="site-waitlist__invite">
        <a href="/signup">use invite code</a>
      </Button>
    </section>
  );
}
