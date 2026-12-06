/**
 * Plain, model-free Mail rules. They run with no agent connected, so every rule here must be
 * explainable from the message's own headers and the person's history.
 */

const automatedLocalPart =
  /^(?:no-?reply|do-?not-?reply|donotreply|noreply[-.+].*|notifications?|notify|alerts?|news(?:letter)?s?|updates?|marketing|mailer(?:-daemon)?|bounces?|receipts?|billing|orders?|support|info|hello|team)$/i;

/** True when the sender's address is the kind a machine sends from rather than a person. */
export function isAutomatedSender(address: string): boolean {
  const local = address.trim().toLowerCase().split("@")[0] ?? "";
  return automatedLocalPart.test(local);
}

export type FlagRuleInput = {
  from: string;
  ownAddresses: readonly string[];
  unread: boolean;
  starred: boolean;
  messageCount: number;
};

/**
 * The first guess at "needs you" before anything is learned: a person, not a machine, wrote to
 * you and the conversation is still open (unread, starred or an ongoing exchange).
 */
export function wouldFlagByRule(input: FlagRuleInput): boolean {
  const from = input.from.trim().toLowerCase();
  if (!from || input.ownAddresses.some((own) => own.trim().toLowerCase() === from)) return false;
  if (isAutomatedSender(from)) return false;
  return input.unread || input.starred || input.messageCount > 1;
}
