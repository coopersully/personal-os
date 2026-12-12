// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, expect, it, vi } from "vitest";
import { Waitlist } from "./waitlist.js";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  history.replaceState(null, "", "/");
});

it("asks for confirmation before consuming the emailed token", async () => {
  history.replaceState(null, "", "/#waitlist-confirm=sample");
  const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal("fetch", request);
  vi.spyOn(toast, "success");
  render(<Waitlist />);
  const button = await screen.findByRole("button", { name: "Confirm email" });
  expect(request).not.toHaveBeenCalled();
  await userEvent.click(button);
  expect(request).toHaveBeenCalledWith(
    expect.objectContaining({ pathname: "/v1/waitlist/confirm" }),
    expect.objectContaining({ method: "POST", body: JSON.stringify({ token: "sample" }) }),
  );
  expect(window.location.hash).toBe("#waitlist");
  expect(toast.success).toHaveBeenCalledWith("Email confirmed.", expect.anything());
  expect(screen.queryByText("Email confirmed.")).toBeNull();
});

it("requests an email without collecting a phone or claiming admission", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
  vi.spyOn(toast, "success");
  render(<Waitlist />);
  expect(screen.queryByLabelText(/phone/i)).toBeNull();
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("First name"), "Jamie");
  await user.type(screen.getByLabelText("Last name"), "Lee");
  await user.type(screen.getByLabelText("Email"), "jamie@example.com");
  await user.type(screen.getByLabelText("How will you use nohmi?"), "Plan my week");
  await user.click(screen.getByRole("button", { name: "join the waitlist" }));
  expect(toast.success).toHaveBeenCalledWith(
    "Check your email to confirm your waitlist request.",
    expect.anything(),
  );
  expect(screen.queryByText("Check your email to confirm your waitlist request.")).toBeNull();
});

it.each([
  429, 503,
])("keeps the request editable after HTTP %s without claiming success", async (status) => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status })));
  const success = vi.spyOn(toast, "success");
  const failure = vi.spyOn(toast, "error");
  render(<Waitlist />);
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("First name"), "Sam");
  await user.type(screen.getByLabelText("Last name"), "Lee");
  await user.type(screen.getByLabelText("Email"), "sam@example.test");
  await user.type(screen.getByLabelText("How will you use nohmi?"), "Plan");
  await user.click(screen.getByRole("button", { name: "join the waitlist" }));
  expect(success).not.toHaveBeenCalled();
  expect(failure).toHaveBeenCalledWith(
    status === 429
      ? "Too many requests. Try again in 15 minutes."
      : "Couldn’t send your confirmation. Try again.",
    expect.anything(),
  );
  expect(screen.getByLabelText("Email")).toHaveValue("sam@example.test");
  expect(screen.queryByText(/Too many requests|Couldn’t send|Check your email/)).toBeNull();
});

it("rejects a successful HTML fallback and lets the visitor retry confirmation", async () => {
  history.replaceState(null, "", "/#waitlist-confirm=sample");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValueOnce(new Response("<html></html>"))
      .mockResolvedValueOnce(new Response(null, { status: 204 })),
  );
  const success = vi.spyOn(toast, "success");
  const failure = vi.spyOn(toast, "error");
  render(<Waitlist />);
  await userEvent.click(await screen.findByRole("button", { name: "Confirm email" }));
  expect(success).not.toHaveBeenCalled();
  expect(failure).toHaveBeenCalledWith(
    "Couldn’t confirm your email. Try again.",
    expect.anything(),
  );
  expect(screen.queryByText(/Couldn’t confirm/)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Confirm email" }));
  expect(success).toHaveBeenCalledWith("Email confirmed.", expect.anything());
  expect(location.hash).toBe("#waitlist");
});
