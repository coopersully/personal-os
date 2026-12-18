import fixture from "./finance-fixtures.json";

const today = new Date();
today.setUTCHours(0, 0, 0, 0);
const purchases = [
  ["Market", "Groceries", 3200, 0],
  ["Northside Books", "Books", 2400, 1],
  ["Corner Market", "Groceries", 2000, 2],
].map(([merchant, category, cents, days], i) => ({
  ...fixture.transaction,
  id: "purchase-" + i,
  merchant,
  categoryId: category,
  date: new Date(today.getTime() - days * 86400000).toISOString().slice(0, 10),
  currencyCode: "USD",
  amount: cents / 100,
  pending: false,
  direction: "expense",
  accountId: fixture.account.id,
}));

export function previewSpending({ scope, grouping }) {
  const transactions = purchases.filter(
    (row) =>
      row.date >= scope.from &&
      row.date <= scope.through &&
      (!scope.accountIds || scope.accountIds.includes(row.accountId)) &&
      (!scope.categoryIds || scope.categoryIds.includes(row.categoryId)),
  );
  const contributions = transactions.map((row) => ({
    id: row.id,
    transactionId: row.id,
    categoryId: row.categoryId,
    accountId: row.accountId,
    date: row.date,
    netCents: Math.round(row.amount * 100),
    grossCents: Math.round(row.amount * 100),
    pending: false,
    currencyCode: "USD",
    reimbursementIds: [],
    reimbursementAdjustmentCents: 0,
    reimbursementOutstandingCents: 0,
    refundAdjustmentCents: 0,
    allocationId: null,
  }));
  function totals(rows) {
    const cents = rows.reduce((sum, row) => sum + row.netCents, 0);
    return { netCents: cents, positiveAreaCents: cents, grossCents: cents };
  }
  function drillDown(rows, range) {
    return {
      scope: range,
      contributionIds: rows.map((row) => row.id),
      transactionIds: rows.map((row) => row.transactionId),
    };
  }
  const categories = [...new Set(purchases.map((row) => row.categoryId))].map((id) => ({
    id,
    label: id,
  }));
  const groups = categories.flatMap(({ id, label }) => {
    const rows = contributions.filter((row) => row.categoryId === id);
    return rows.length
      ? [
          {
            id,
            kind: "category",
            label,
            ...totals(rows),
            categoryIds: [id],
            reimbursementAdjustmentCents: 0,
            reimbursementOutstandingCents: 0,
            refundAdjustmentCents: 0,
            pendingCents: 0,
            categories: [],
            drillDown: drillDown(rows, { ...scope, categoryIds: [id] }),
          },
        ]
      : [];
  });
  const bins = [];
  for (let day = Date.parse(scope.from); day <= Date.parse(scope.through); day += 86400000) {
    const date = new Date(day).toISOString().slice(0, 10);
    const rows = contributions.filter((row) => row.date === date);
    bins.push({
      ...fixture.spending.snapshot.bins[0],
      date,
      ...totals(rows),
      future: day > today.getTime(),
      drillDown: drillDown(rows, { ...scope, from: date, through: date }),
    });
  }
  return {
    ...fixture.spending,
    ...totals(contributions),
    groupingFallback: grouping === "buckets" ? "buckets_unavailable" : null,
    accounts: [{ id: fixture.account.id, label: fixture.account.name }],
    categories,
    groups,
    transactions,
    snapshot: {
      ...fixture.spending.snapshot,
      ...totals(contributions),
      scope,
      bins,
      contributions,
      asOf: new Date().toISOString(),
    },
  };
}
