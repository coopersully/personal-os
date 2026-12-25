import { expect, it } from "vitest";
import {
  connectICloudInputSchema,
  connectImapInputSchema,
  createGoalInputSchema,
  createInvitationInputSchema,
  startTextingVerificationInputSchema,
  textingConsentVersion,
  updateUserInputSchema,
} from "./index.js";

const server = (host: string, port: number) => ({ host, port, security: "tls" as const });

// Settings shows the first issue of each of these in a toast, word for word.
it.each([
  [updateUserInputSchema, { displayName: " " }, "Enter your name."],
  [
    updateUserInputSchema,
    { displayName: "x".repeat(81) },
    "Use 80 characters or fewer for your name.",
  ],
  [
    createInvitationInputSchema,
    { expiresInDays: Number.NaN },
    "Choose from 1 to 90 days before the invitation expires.",
  ],
  [
    connectICloudInputSchema,
    { email: "sam@example.test", appSpecificPassword: "" },
    "Enter the app-specific password.",
  ],
  [
    connectImapInputSchema,
    {
      email: "sam@example.test",
      appPassword: "",
      imap: server("imap.example.test", 993),
      smtp: server("smtp.example.test", 465),
    },
    "Enter the app password.",
  ],
  [
    connectImapInputSchema,
    {
      email: "sam@example.test",
      appPassword: "secret",
      imap: server("", 993),
      smtp: server("smtp.example.test", 465),
    },
    "Enter the mail server address.",
  ],
  [
    startTextingVerificationInputSchema,
    {
      consentAccepted: true,
      consentVersion: textingConsentVersion,
      country: "US",
      phoneNumber: "123",
    },
    "Enter a complete mobile number.",
  ],
  [createGoalInputSchema, { title: "" }, "Enter a title."],
])("says what to correct in words a person can act on (%#)", (schema, input, message) => {
  expect(schema.safeParse(input).error?.issues[0]?.message).toBe(message);
});
