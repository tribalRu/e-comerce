import { PaymentTypeLogo } from "@/components/card-network-logos";
import type { FloatingSelectOption } from "@/components/floating-fields";
import type { PaymentAccountView } from "@/lib/admin-types";
import { accountTypeOf, latestTopUpRate } from "@/lib/payment-account-ui";

export function paymentAccountOptions(
  accounts: PaymentAccountView[],
  { includeManual = true }: { includeManual?: boolean } = {},
): FloatingSelectOption[] {
  const options: FloatingSelectOption[] = accounts.map((account) => ({
    value: account.id,
    label: account.name,
    icon: (
      <PaymentTypeLogo type={accountTypeOf(account)} className="h-4 w-auto shrink-0" />
    ),
  }));
  if (!includeManual) return options;
  return [{ value: "__none__", label: "— вручную —" }, ...options];
}

export function paymentAccountSelection(
  accounts: PaymentAccountView[],
  id: string,
  orderCurrency = "",
): {
  paymentAccountId: string;
  name: string;
  accountId: string;
  method: string;
  topUpRate: number | null;
} {
  if (!id || id === "__none__") {
    return {
      paymentAccountId: "",
      name: "",
      accountId: "",
      method: "card",
      topUpRate: null,
    };
  }
  const account = accounts.find((value) => value.id === id);
  return {
    paymentAccountId: id,
    name: account?.name ?? "",
    accountId: account?.accountId ?? "",
    method:
      account && (account.kind === "card" || account.kind === "paypal" || account.kind === "crypto")
        ? account.kind
        : "card",
    topUpRate: account ? latestTopUpRate(account, orderCurrency) : null,
  };
}
