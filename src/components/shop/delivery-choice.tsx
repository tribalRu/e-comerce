"use client";

// Выбор способа получения с индексом адреса и сроком доставки:
// общий блок для карточки товара и панели «Добавлено в корзину».

import { useEffect, useRef, useState } from "react";
import { Truck } from "lucide-react";
import { DeliveryLogo } from "./delivery-logo";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { formatDaysTerm, termHeadline } from "@/lib/delivery-term";
import { DeliveryTermRows, type DeliveryMethodTerms } from "./delivery-terms";
import {
  defaultCustomerAddress,
  loadCustomerAddresses,
  type CustomerAddress,
} from "./use-delivery-info";

export type DeliveryMethod = "pickup" | "courier";

export function DeliveryChoice({
  value,
  onChange,
  showUsDelivery = true,
}: {
  /** Выбранный способ получения */
  value: DeliveryMethod;
  onChange: (method: DeliveryMethod) => void;
  /** Позиция «Под заказ»: показываем строку доставки США → Россия */
  showUsDelivery?: boolean;
}) {
  // Адреса покупателя: индекс и срок доставки основного адреса
  const [addresses, setAddresses] = useState<CustomerAddress[]>([]);
  useEffect(() => {
    let alive = true;
    void loadCustomerAddresses().then((list) => {
      if (alive) setAddresses(list);
    });
    return () => {
      alive = false;
    };
  }, []);
  const defaultAddress = defaultCustomerAddress(addresses);
  // Индекс, введённый вручную, перекрывает адрес по умолчанию
  const [zipOverride, setZipOverride] = useState<string | null>(null);
  const [methodTermsOverride, setMethodTermsOverride] = useState<
    DeliveryMethodTerms[] | null
  >(null);
  const lookupSeq = useRef(0);
  const [zipFormOpen, setZipFormOpen] = useState(false);
  const [zipDraft, setZipDraft] = useState("");
  const postalCode = zipOverride ?? defaultAddress?.postalCode ?? "";
  const defaultMethods: DeliveryMethodTerms[] =
    defaultAddress?.method === "carrier" &&
    (defaultAddress.carrier || defaultAddress.deliveryInfo)
      ? [
          {
            carrier: defaultAddress.carrier ?? "",
            deliveryInfo: defaultAddress.deliveryInfo ?? "",
          },
        ]
      : [];
  const methodTerms = methodTermsOverride ?? defaultMethods;
  const deliveryInfo =
    methodTermsOverride !== null
      ? ""
      : defaultAddress?.method === "carrier"
        ? defaultAddress.deliveryInfo
        : "";
  // Подпись адреса: «индекс, область», а если области нет - город.
  // Для введённого вручную индекса регион неизвестен - показываем только индекс
  const regionOrCity = zipOverride ? "" : (defaultAddress?.region || defaultAddress?.city || "");
  const postalLine = [postalCode, regionOrCity].filter(Boolean).join(", ");
  // Пересчёт срока после смены индекса: срок берём у сохранённого адреса с этим
  // индексом, иначе ищем в справочнике по индексу/городу; нет данных - фолбэк
  const applyPostalCode = (event: React.FormEvent) => {
    event.preventDefault();
    const entered = zipDraft.trim();
    if (!entered) return;
    const match = addresses.find(
      (address) =>
        address.postalCode === entered ||
        (!/^\d+$/.test(entered) &&
          [address.city, address.region].some(
            (place) => place?.trim().toLowerCase() === entered.toLowerCase(),
          )),
    );
    setZipOverride(entered);
    setMethodTermsOverride(
      match?.deliveryInfo
        ? [{ carrier: match.carrier ?? "", deliveryInfo: match.deliveryInfo }]
        : null,
    );
    setZipFormOpen(false);
    if (match?.deliveryInfo) return;
    const seq = ++lookupSeq.current;
    fetch(`/api/delivery-term?q=${encodeURIComponent(entered)}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data:
            | {
                found?: boolean;
                days?: number;
                terms?: { carrier: string; days: number }[];
              }
            | null,
        ) => {
          if (seq !== lookupSeq.current) return;
          // У каждого перевозчика свой срок: показываем все найденные ТК
          const terms = Array.isArray(data?.terms)
            ? data.terms
                .filter(
                  (row) =>
                    typeof row?.carrier === "string" && typeof row?.days === "number",
                )
                .map((row) => ({
                  carrier: row.carrier,
                  deliveryInfo: formatDaysTerm(row.days),
                }))
                .filter((row) => row.deliveryInfo.length > 0)
            : [];
          if (terms.length > 0) {
            setMethodTermsOverride(terms);
            return;
          }
          const info =
            data?.found && typeof data.days === "number"
              ? formatDaysTerm(data.days)
              : "";
          setMethodTermsOverride(info ? [{ carrier: "", deliveryInfo: info }] : []);
        },
      )
      .catch(() => {
        if (seq === lookupSeq.current) setMethodTermsOverride([]);
      });
  };

  return (
    <>
      {/* Способ получения: два варианта, как у оригинала (Самовывоз/Доставка) */}
      <div className="grid grid-cols-2 gap-2">
        {(["pickup", "courier"] as const).map((method) => {
          const active = value === method;
          return (
            <button
              key={method}
              type="button"
              onClick={() => onChange(method)}
              aria-pressed={active}
              className={cn(
                "rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40",
                active
                  ? "border-[#CC0000] bg-white ring-1 ring-[#CC0000]"
                  : "border-gray-200 bg-[#F7F7F7] hover:border-gray-300",
              )}
            >
              <span className="flex items-center gap-1.5 text-sm font-bold text-gray-900">
                {method === "pickup" ? (
                  <DeliveryLogo kind="pickup" className="size-4" />
                ) : (
                  <Truck className="size-4 text-[#CC0000]" aria-hidden="true" />
                )}
                {method === "pickup" ? "Самовывоз" : "Доставка"}
              </span>
              {method === "pickup" ? (
                <span className="mt-0.5 block text-xs text-emerald-600">
                  {termHeadline("pickup", "")}
                </span>
              ) : (
                <DeliveryTermRows
                  deliveryInfo={deliveryInfo}
                  methods={methodTerms.length > 0 ? methodTerms : undefined}
                  showUs={showUsDelivery}
                  short
                  className="mt-0.5 text-xs"
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Индекс адреса: от него зависит срок доставки; «Изменить» открывает форму */}
      <div className="mt-2 flex items-start justify-between gap-3 text-sm">
        <p className="min-w-0 text-gray-600">
          {value === "pickup"
            ? "Самовывоз: Москва, ул. Кукольная, 7"
            : postalLine
              ? `Доставка: ${postalLine}`
              : "Доставка: индекс не указан"}
        </p>
        <button
          type="button"
          onClick={() => {
            setZipFormOpen((open) => !open);
            setZipDraft(postalCode);
          }}
          className="shrink-0 font-semibold text-[#CC0000] underline-offset-2 hover:underline"
        >
          Изменить
        </button>
      </div>
      {zipFormOpen ? (
        <form onSubmit={applyPostalCode} className="mt-2 rounded-xl border border-gray-200 bg-white p-4">
          <label htmlFor="delivery-postal" className="block text-sm font-semibold text-gray-900">
            Введите индекс или город
          </label>
          <Input
            id="delivery-postal"
            value={zipDraft}
            onChange={(event) => setZipDraft(event.target.value)}
            placeholder="Например, 644123 или Омск"
            className="mt-1.5 h-11"
          />
          <p className="mt-1 text-xs text-gray-500">Покажем сроки доставки для вашего региона.</p>
          <div className="mt-3 flex gap-2">
            <button
              type="submit"
              className="h-10 rounded-full bg-[#CC0000] px-6 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
            >
              Применить
            </button>
            <button
              type="button"
              onClick={() => setZipFormOpen(false)}
              className="h-10 rounded-full border border-gray-300 px-6 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
            >
              Отмена
            </button>
          </div>
        </form>
      ) : null}
    </>
  );
}
