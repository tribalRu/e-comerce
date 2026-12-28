// Таблица истории операций платёжного инструмента:
// дата / операция / сумма / валюта / курс (с отметкой +1% для RUB-пополнений).

import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDate } from "@/lib/admin-theme";
import type { PaymentAccountTransactionView } from "@/lib/admin-types";
import { formatAmount, formatRate } from "@/lib/payment-account-ui";
import { cn } from "@/lib/utils";

export function PaymentHistoryTable({
  transactions,
}: {
  transactions: PaymentAccountTransactionView[];
}) {
  if (transactions.length === 0) {
    return <p className="text-sm text-gray-500 dark:text-gray-400">Операций пока нет.</p>;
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
            <TableHead>Курс</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {transactions.map((transaction) => (
            <TableRow key={transaction.id} className="border-gray-100 dark:border-white/10">
              <TableCell className="whitespace-nowrap text-sm text-gray-700 dark:text-gray-300">
                {formatDate(transaction.occurredAt)}
              </TableCell>
              <TableCell className="text-sm">
                <span
                  className={cn(
                    "inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold leading-none",
                    transaction.type === "topup"
                      ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                      : "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
                  )}
                >
                  {transaction.type === "topup" ? "Пополнение" : "Корректировка"}
                </span>
              </TableCell>
              <TableCell
                className={cn(
                  "whitespace-nowrap text-sm font-medium",
                  transaction.amount < 0
                    ? "text-[#CC0000] dark:text-red-400"
                    : "text-emerald-600 dark:text-emerald-400",
                )}
              >
                {transaction.amount > 0 ? "+" : ""}
                {formatAmount(transaction.amount)}
              </TableCell>
              <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                {transaction.currency}
              </TableCell>
              <TableCell className="text-sm text-gray-700 dark:text-gray-300">
                {transaction.rate !== null ? (
                  `${formatRate(transaction.rate)} ₽`
                ) : transaction.type === "topup" &&
                  transaction.currency === "RUB" &&
                  transaction.isSubsequent ? (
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
