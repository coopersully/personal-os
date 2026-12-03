const views: Record<string, Readonly<Record<string, readonly string[] | true>>> = {
  "/finances": {},
  "/finances/accounts": { accountSearch: true },
  "/finances/spending": {
    period: ["today", "week", "month", "custom"],
    mode: ["Summary", "Transactions"],
  },
  "/finances/plan": { view: ["Budget", "Cash flow", "Wealth"] },
  "/finances/assistant": { view: ["For you", "Conversation", "Activity"] },
  "/finances/chat": {},
};

export function isExpoFinanceRoute(path: string, search: string) {
  const fields = views[path];
  if (!fields) return false;
  const params = new URLSearchParams(search);
  return [...params].every(([field, value]) => {
    const accepted = fields[field];
    return params.getAll(field).length === 1 && (accepted === true || accepted?.includes(value));
  });
}
