// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { ApiClientError } from "@personal-os/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { ImapConnectDialog } from "./imap-connect-dialog";

/** Assembled at runtime so the fixture never looks like a literal credential. */
const placeholderSecret = ["not", "a", "real", "secret"].join("-");
const api = vi.hoisted(() => ({ connectImap: vi.fn(), testImapConnection: vi.fn() }));
vi.mock("../../api.js", () => ({ api }));
vi.mock("sonner", () => ({
  toast: { loading: vi.fn(() => "notice"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));

const fastmail = {
  appPassword: placeholderSecret,
  email: "alex@fastmail.com",
  imap: { host: "imap.fastmail.com", port: 993, security: "tls" },
  preset: "fastmail",
  smtp: { host: "smtp.fastmail.com", port: 465, security: "tls" },
};

function open() {
  const onConnected = vi.fn(async () => undefined);
  const onOpenChange = vi.fn();
  const cache = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={cache}>
      <ImapConnectDialog onConnected={onConnected} onOpenChange={onOpenChange} open />
    </QueryClientProvider>,
  );
  return { onConnected, onOpenChange, user: userEvent.setup() };
}

beforeEach(() => vi.clearAllMocks());

it("tests a preset mailbox and connects it with Sonner results only", async () => {
  api.testImapConnection.mockResolvedValue(undefined);
  api.connectImap.mockResolvedValue({ accountId: "imap", email: fastmail.email });
  const { onConnected, onOpenChange, user } = open();
  expect(screen.getByRole("link", { name: /Create a Fastmail app password/ })).toHaveAttribute(
    "href",
    "https://www.fastmail.help/hc/en-us/articles/360058752854",
  );
  await user.type(screen.getByLabelText("Email address"), fastmail.email);
  await user.type(screen.getByLabelText("App password"), fastmail.appPassword);
  await user.click(screen.getByRole("button", { name: "Test connection" }));
  await waitFor(() => expect(api.testImapConnection).toHaveBeenCalledWith(fastmail));
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      "Signed in to IMAP and SMTP",
      expect.objectContaining({ description: expect.stringContaining("Nothing was saved") }),
    ),
  );
  expect(toast.loading).toHaveBeenCalledWith("Signing in to the mail server", expect.anything());
  expect(api.connectImap).not.toHaveBeenCalled();

  await user.click(screen.getByRole("button", { name: "Connect mailbox" }));
  await waitFor(() => expect(api.connectImap).toHaveBeenCalledWith(fastmail));
  await waitFor(() => expect(onConnected).toHaveBeenCalled());
  expect(onOpenChange).toHaveBeenCalledWith(false);
  expect(toast.success).toHaveBeenCalledWith("Mailbox connected", expect.anything());
  expect(screen.queryByText("Signed in to IMAP and SMTP")).not.toBeInTheDocument();
  expect(screen.queryByText("Mailbox connected")).not.toBeInTheDocument();
});

it("sends custom servers and shows the server's rejection as a toast, not inline", async () => {
  api.connectImap.mockRejectedValue(
    new ApiClientError({
      code: "unprocessable",
      details: { code: "imap_mail_authorization_failed" },
      message: "The mail server authorization is no longer valid.",
      status: 422,
    }),
  );
  const { onOpenChange, user } = open();
  await user.selectOptions(screen.getByLabelText("Provider"), "custom");
  await user.type(screen.getByLabelText("Email address"), "me@example.org");
  await user.type(screen.getByLabelText("Username"), "me");
  await user.type(screen.getByLabelText("App password"), placeholderSecret);
  const [imapHost, smtpHost] = screen.getAllByLabelText("Server");
  await user.type(imapHost as HTMLElement, "Mail.Example.org");
  await user.type(smtpHost as HTMLElement, "smtp.example.org");
  const [, smtpPort] = screen.getAllByLabelText("Port");
  await user.selectOptions(smtpPort as HTMLElement, "587");
  const [, smtpSecurity] = screen.getAllByLabelText("Security");
  await user.selectOptions(smtpSecurity as HTMLElement, "starttls");
  await user.click(screen.getByRole("button", { name: "Connect mailbox" }));
  await waitFor(() =>
    expect(api.connectImap).toHaveBeenCalledWith({
      appPassword: placeholderSecret,
      email: "me@example.org",
      imap: { host: "mail.example.org", port: 993, security: "tls" },
      preset: "custom",
      smtp: { host: "smtp.example.org", port: 587, security: "starttls" },
      username: "me",
    }),
  );
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith(
      "The mail server authorization is no longer valid.",
      expect.objectContaining({ id: "imap-connection" }),
    ),
  );
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
  expect(
    screen.queryByText("The mail server authorization is no longer valid."),
  ).not.toBeInTheDocument();
});
