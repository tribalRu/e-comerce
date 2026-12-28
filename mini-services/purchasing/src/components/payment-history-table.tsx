// Таблица истории операций платёжного инструмента:
// дата / операция / сумма / валюта / поставщик / курс.

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/lib/admin-theme";
import { formatAmount, formatRate } from "@/lib/payment-account-ui";
import {
  PAYMENT_OPERATION_LABELS,
  type PaymentHistoryOperation,
} from "@/lib/payment-history";
import { cn } from "@/lib/utils";

const OPERATION_BADGE_CLASS: Record<string, string> = {
  topup: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  adjustment: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  payment: "bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
};

export function PaymentHistoryTable({
  operations,
  emptyMessage = "Операций пока нет.",
}: {
  operations: PaymentHistoryOperation[];
  emptyMessage?: string;
}) {
  if (operations.length === 0) {
    return <p className="text-sm text-gray-500 dark:text-gray-400">{emptyMessage}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow className="border-gray-100 hover:bg-transparent dark:border-white/10">
            <TableHead>Дата</TableHead>
            <TableHead>Операция</TableHead>
            <TableHead>Сумма</TableHead>
            <TableHead>Валюта</TableHead>
            <TableHead>Поставщик</TableHead>
            <TableHead>Курс</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {operations.map((operation) => (
            <TableRow key={operation.id} className="border-gray-100 dark:border-white/10">
              <TableCell className="whitespace-nowrap text-sm text-gray-700 dark:text-gray-300">
                {formatDate(operation.occurredAt)}
              </TableCell>
              <TableCell className="text-sm">
                <div className="flex flex-col items-start gap-0.5">
                  <div className="flex flex-wrap items-center gap-1">
                    <span
                      className={cn(
                        "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none",
                        OPERATION_BADGE_CLASS[operation.kind],
                      )}
                    >
                      {PAYMENT_OPERATION_LABELS[operation.kind]}
                    </span>
                    {operation.isPaypal ? (
                      <span className="inline-flex rounded-full bg-[#E8F3FB] px-2 py-0.5 text-[11px] font-semibold leading-none text-[#0070BA] dark:bg-sky-500/15 dark:text-sky-300">
                        PayPal
                      </span>
                    ) : null}
                  </div>
                  {operation.orderNumber ? (
                    <span className="text-[11px] text-gray-400 dark:text-gray-500">
                      {operation.orderNumber}
                    </span>
                  ) : null}
                </div>
              </TableCell>
              <TableCell
                className={cn(
                  "whitespace-nowrap text-sm font-medium",
                  operation.amount < 0
                    ? "text-[#CC0000] dark:text-red-400"
                    : "text-emerald-600 dark:text-emerald-400",
                )}
              >
                {operation.amount > 0 ? "+" : ""}
                {formatAmount(operation.amount)}
              </TableCell>
              <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                {operation.currency}
              </TableCell>
              <TableCell className="max-w-[180px] truncate text-sm text-gray-700 dark:text-gray-300">
                {operation.supplierName || "—"}
              </TableCell>
              <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                {operation.rate !== null ? (
                  `${formatRate(operation.rate)} ₽`
                ) : operation.kind === "topup" &&
                  operation.currency === "RUB" &&
                  operation.isSubsequent ? (
                  <span className="inline-flex items-center gap-1.5">
                    <span>—</span>
                    <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold leading-none text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                      +1%
                    </span>
                  </span>
                ) : (
                  "—"
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
