export type ChatDecision = {
  id: string;
  title: string;
  primary: string;
  secondary: string;
  binary: boolean;
  run: (side: "primary" | "secondary") => boolean;
};

/** Match a complete answer. Questions, qualifications and alternative proposals stay in chat. */
export function decisionReply(text: string, card: ChatDecision) {
  if (text.includes("?")) return;
  const words = text.toLowerCase().replace(/[.,!]/g, " ").trim().replace(/\s+/g, " ");
  const positive = /^(?:yes|yeah|yep|sure|ok|okay)(?: |$)/;
  const negative = /^(?:no|nope|nah)(?: |$)/;
  const choice = words
    .replace(positive.test(words) ? positive : negative, "")
    .replace(/^please /, "")
    .replace(/ please$/, "")
    .replace(/ (?:it|this|that)$/, "");
  if (card.primary === "Keep" && /^(leave it|keep (it )?as is)$/.test(words)) return "primary";
  if (choice === card.primary.toLowerCase() && !negative.test(words)) return "primary";
  if (choice === card.secondary.toLowerCase() && !positive.test(words)) return "secondary";
  if (card.binary && /^(yes|yeah|yep|sure|ok|okay|go ahead|do it)$/.test(words)) return "primary";
  if (card.binary && /^(no|nope|nah|leave it|keep it as is)$/.test(words)) return "secondary";
}
