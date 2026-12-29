import type { ReactNode } from "react";
import { ClockIcon, MerchantIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { type TransactionAmount, transactionAmountParts } from "./format";

export function TransactionAmountValue({ transaction }: { transaction: TransactionAmount }) {
  const [value, caption] = transactionAmountParts(transaction);
  return (
    <>
      {value}
      {caption && (
        <span className="block whitespace-normal text-xs font-normal text-muted-foreground">
          {caption}
        </span>
      )}
    </>
  );
}

export function FinanceTransactionItem({
  title,
  presentation = false,
  amount,
  currencyCode,
  direction,
  providerDirection,
  description,
  category,
  status,
  actions,
  actionsPlacement = "end",
  children,
}: {
  title: string;
  presentation?: boolean;
  amount: number;
  currencyCode: string | null;
  direction: "income" | "expense" | "transfer";
  providerDirection?: TransactionAmount["providerDirection"];
  description: ReactNode;
  category?: string;
  status?: "pending" | "expected" | undefined;
  actions?: ReactNode;
  actionsPlacement?: "start" | "end";
  children?: ReactNode;
}) {
  return (
    <Item
      variant="outline"
      role={presentation ? "presentation" : "listitem"}
      className="min-w-0 flex-nowrap items-center"
    >
      <ItemMedia
        variant="icon"
        className="group-has-data-[slot=item-description]/item:translate-y-0 group-has-data-[slot=item-description]/item:self-center"
      >
        {status === "expected" ? (
          <ClockIcon className="size-8" />
        ) : (
          <MerchantIcon className="size-8" />
        )}
      </ItemMedia>
      <ItemContent className="min-w-0">
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <ItemTitle className="min-w-0 max-w-full break-words">{title}</ItemTitle>
            <div className="flex flex-wrap items-center gap-1.5">
              <ItemDescription className="text-xs">{description}</ItemDescription>
              {status ? (
                <Badge variant="secondary">
                  <ClockIcon aria-hidden="true" />
                  {status === "expected" ? "Expected" : "Pending"}
                </Badge>
              ) : null}
              {category ? (
                <Badge variant="secondary" className="max-w-full">
                  {category}
                </Badge>
              ) : null}
            </div>
            {actions && actionsPlacement === "start" ? (
              <ItemActions className="mt-1 self-start">{actions}</ItemActions>
            ) : null}
          </div>
          <div className="flex min-w-0 max-w-48 flex-col items-end gap-1 text-right">
            {actions && actionsPlacement === "end" ? <ItemActions>{actions}</ItemActions> : null}
            <p
              className={`break-words text-2xl font-semibold tabular-nums ${direction === "income" ? "text-success" : direction === "expense" ? "text-destructive" : "text-muted-foreground"}`}
            >
              <TransactionAmountValue
                transaction={{ amount, currencyCode, direction, providerDirection }}
              />
            </p>
          </div>
        </div>
        {children}
      </ItemContent>
    </Item>
  );
}
