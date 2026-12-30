import { CARD_CLASS } from "@/lib/ui";
import { cn } from "@/lib/utils";
import { formatDate, formatUSD } from "@/lib/admin-theme";

const STATUS_STEPS = ["Оформлен", "Оплачен", "Отправлен", "Доставлено"] as const;

export function orderProgressStepIndex(status: string): number {
  switch (status) {
    case "ordered":
      return 0;
    case "paid":
      return 1;
    case "shipped_to_forwarder":
    case "at_forwarder":
    case "shipped_to_store":
      return 2;
    case "received":
      return 3;
    default:
      return -1;
  }
}

function formatAmount(amount: number, currency: string): string {
  const code = currency.trim().toUpperCase();
  if (!code || code === "USD") return formatUSD(amount);
  return `${new Intl.NumberFormat("ru-RU").format(amount)} ${code}`;
}

export function OrderStatusProgress({
  status,
  orderedAt,
  sentAt,
  receivedAt,
  paidUSD = 0,
  totalUSD = 0,
  currency = "USD",
}: {
  status: string;
  orderedAt?: string | null;
  sentAt?: string | null;
  receivedAt?: string | null;
  paidUSD?: number;
  totalUSD?: number;
  currency?: string;
}) {
  const currentIndex = status === "cancelled" ? -1 : orderProgressStepIndex(status);
  return (
    <section className={cn(CARD_CLASS, "mb-4 px-6 py-5")}>
      <div className="flex items-start">
        {STATUS_STEPS.map((label, index) => {
          const passed = currentIndex >= 0 && index < currentIndex;
          const current = index === currentIndex;
          const sublabel =
            index === 0 && orderedAt
              ? formatDate(orderedAt)
              : index === 1 && paidUSD > 0
                ? `внесено ${formatAmount(paidUSD, currency)} из ${formatAmount(totalUSD, currency)}`
                : index === 2 && sentAt
                  ? formatDate(sentAt)
                  : index === 3 && receivedAt
                    ? formatDate(receivedAt)
                    : null;
          return (
            <div
              key={label}
              className="relative flex min-w-0 flex-1 flex-col items-center gap-1"
            >
              {index > 0 ? (
                <span
                  className={cn(
                    "absolute right-1/2 top-[5px] h-0.5 w-full",
                    index <= currentIndex
                      ? "bg-emerald-600 dark:bg-[#4ADE80]"
                      : "bg-gray-300 dark:bg-[#34343A]",
                  )}
                />
              ) : null}
              <span
                className={cn(
                  "relative z-[1] box-border size-3 rounded-full border-2",
                  passed &&
                    "border-emerald-600 bg-emerald-600 dark:border-[#4ADE80] dark:bg-[#4ADE80]",
                  current &&
                    "border-amber-600 bg-amber-600 ring-4 ring-amber-600/25 dark:border-[#F5B657] dark:bg-[#F5B657] dark:ring-[#3A2A10]",
                  !passed &&
                    !current &&
                    "border-gray-300 bg-card dark:border-[#34343A]",
                )}
              />
              <span
                className={cn(
                  "break-words text-center text-xs sm:text-[13px]",
                  current
                    ? "font-bold text-amber-600 dark:text-[#F5B657]"
                    : passed
                      ? "text-gray-900 dark:text-gray-100"
                      : "text-gray-400 dark:text-[#A1A1AA]",
                )}
              >
                {label}
              </span>
              {sublabel ? (
                <span
                  className={cn(
                    "text-center text-xs",
                    current
                      ? "font-medium text-amber-600 dark:text-[#F5B657]"
                      : passed
                        ? "text-gray-500 dark:text-gray-300"
                        : "text-gray-400 dark:text-gray-500",
                  )}
                >
                  {sublabel}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {status === "cancelled" ? (
        <p className="mt-2.5 text-sm text-[#A80000]">
          Заказ отменён — шаги не применяются.
        </p>
      ) : null}
    </section>
  );
}
