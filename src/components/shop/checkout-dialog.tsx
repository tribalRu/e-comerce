"use client";

// Оформление заказа: форма с валидацией + экран успеха с номером заказа
// Страница ?checkout=1 повторяет структуру референса Target Checkout:
// слева карточки-секции (корзина, получатель/адрес, оплата), справа сводка.

import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import Image from "next/image";
import {
  Banknote,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Home,
  Loader2,
  Plus,
  ReceiptText,
  ShoppingCart,
  Zap,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { FREE_DELIVERY_FROM, PAGE_TITLE_CLASS, formatPrice, pluralize } from "./utils";
import { termHeadline } from "@/lib/delivery-term";
import { DeliveryTermRows } from "./delivery-terms";
import { CARRIER_LABELS, DeliveryLogo, isCarrierLogoKind } from "./delivery-logo";
import { parseAddressParts } from "@/lib/address";
import { formatPhone, formatPhoneInput, isCompletePhone } from "@/lib/phone";
import { authClient } from "@/lib/auth-client";
import type { CartApi } from "./use-cart";
import type { OrderInfo } from "./types";

type Delivery = "courier" | "pickup";
type Payment = "card" | "cash";

// Ключ идемпотентности оформления. crypto.randomUUID есть только в secure
// context (https/localhost), а магазин открывают и по http://<LAN-IP> -
// тогда собираем 32 hex-символа из getRandomValues (он доступен всегда).
function newIdempotencyKey(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

interface CheckoutDialogProps {
  cart: CartApi;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Режим страницы: та же форма без модальной обёртки */
  page?: boolean;
  /** Бесплатная доставка от порога (флаг из админки); false - всегда по тарифу */
  freeDeliveryEnabled?: boolean;
  /** Способ получения, выбранный в корзине или на странице товара */
  initialDelivery?: "courier" | "pickup";
}

interface FormState {
  name: string;
  phone: string;
  email: string;
  address: string;
  comment: string;
}

const EMPTY_FORM: FormState = { name: "", phone: "", email: "", address: "", comment: "" };
const DELIVERY_FEE = 299;

export function CheckoutDialog({
  cart,
  open,
  onOpenChange,
  page = false,
  freeDeliveryEnabled = true,
  initialDelivery,
}: CheckoutDialogProps) {
  const { toast } = useToast();
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  // Ключ идемпотентности оформления: живёт до успешного заказа, чтобы повтор
  // после таймаута вернул тот же заказ, а не создал второй.
  const idempotencyKeyRef = useRef<string>(newIdempotencyKey());
  // Сводка заказа в оформлении свёрнута по умолчанию
  const [summaryOpen, setSummaryOpen] = useState(false);
  // Введённые в аккаунте имя/email подставляются, если поля не заполнены
  const { data: session } = authClient.useSession();
  // id ПВЗ выбранного сохранённого адреса - уходит в заказ
  const [pointId, setPointId] = useState("");
  const [deliveryInfo, setDeliveryInfo] = useState("");
  // Сохранённые адреса покупателя: любой можно выбрать в оформлении
  interface SavedAddress {
    id: number;
    label: string;
    text: string;
    region: string;
    city: string;
    street: string;
    line2: string;
    pointId: string;
    carrier: string;
    deliveryInfo: string;
    isDefault: boolean;
    recipient: string;
    phone: string;
    postalCode: string;
  }
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddressId, setSelectedAddressId] = useState<number | null>(null);
  // При открытии подставляем первый сохранённый адрес (если поле ещё пустое)
  useEffect(() => {
    if (!open || !session) return;
    const controller = new AbortController();
    fetch("/api/account/addresses", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { addresses: SavedAddress[] }) => {
        const list = data.addresses ?? [];
        setSavedAddresses(list);
        const preferred = list.find((address) => address.isDefault) ?? list[0];
        if (!preferred) return;
        setSelectedAddressId(preferred.id);
        const preferredLine =
          preferred.postalCode && !preferred.text.includes(preferred.postalCode)
            ? `${preferred.text}, индекс ${preferred.postalCode}`
            : preferred.text;
        setForm((current) => ({
          ...current,
          address: current.address.trim() ? current.address : preferredLine,
          name: current.name.trim() ? current.name : preferred.recipient,
          phone: current.phone.trim()
            ? current.phone
            : formatPhoneInput(preferred.phone),
        }));
        if (preferred.pointId) setPointId(preferred.pointId);
        if (preferred.deliveryInfo) setDeliveryInfo(preferred.deliveryInfo);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [open, session]);
  // Способ получения приходит из корзины (?delivery=) и меняется здесь
  // кнопкой «Изменить» в карточке корзины
  const [delivery, setDelivery] = useState<Delivery>(initialDelivery ?? "courier");
  const [payment, setPayment] = useState<Payment>("card");
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const [submitting, setSubmitting] = useState(false);
  const [order, setOrder] = useState<(OrderInfo & { deliveryFee: number }) | null>(null);

  useEffect(() => {
    if (open) {
      setOrder(null);
      setErrors({});
    }
  }, [open]);

  // Бесплатная доставка от порога действует только при включённой фиче
  // (админка → «Прогресс до бесплатной доставки»); выключена - всегда тариф.
  const deliveryFee =
    cart.items.length > 0 &&
    delivery === "courier" &&
    (!freeDeliveryEnabled || cart.subtotal < FREE_DELIVERY_FROM)
      ? DELIVERY_FEE
      : 0;
  const total = cart.subtotal + deliveryFee;
  // Надбавка за транспортные коробки: цена за штуку × число коробок в корзине
  const shipperTotal =
    (cart.shipperSurcharge ?? 0) *
    cart.items.reduce((sum, item) => sum + (item.withShipper ? item.quantity : 0), 0);
  // Подтверждение уйдёт на email из формы, иначе на email аккаунта
  const summaryEmail = form.email.trim() || session?.user.email || "";
  // Адрес по умолчанию: единственный адрес считается основным
  const selectedAddress =
    savedAddresses.find((address) => address.id === selectedAddressId) ?? savedAddresses[0] ?? null;
  // Срок доставки: у самовывоза - готовность магазина, иначе две составляющие ТК
  const pickupTerm = termHeadline("pickup", "");

  const set =
    (key: keyof FormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const { value } = event.target;
      setForm((prev) => ({ ...prev, [key]: value }));
      setErrors((prev) => ({ ...prev, [key]: undefined }));
    };

  function validate(): boolean {
    const next: Partial<Record<keyof FormState, string>> = {};
    if (form.name.trim().length < 2) next.name = "Введите имя (минимум 2 символа)";
    if (!isCompletePhone(form.phone)) next.phone = "Введите телефон полностью (10 цифр)";
    if (delivery === "courier" && form.address.trim().length < 5) next.address = "Укажите адрес доставки";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!validate() || submitting) return;
    setSubmitting(true);
    try {
      // Части адреса: из выбранного сохранённого адреса или разбором свободного ввода
      const parsedAddress = parseAddressParts(form.address.trim());
      const addressParts = selectedAddress
        ? {
            region: selectedAddress.region,
            city: selectedAddress.city,
            street: selectedAddress.street,
            line2: selectedAddress.line2,
            postalCode: selectedAddress.postalCode,
          }
        : {
            region: parsedAddress.region,
            city: parsedAddress.city,
            street: parsedAddress.street,
            line2: parsedAddress.line2,
            postalCode: parsedAddress.index,
          };
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Один ключ на попытку: повтор после таймаута не создаст второй заказ
          idempotencyKey: idempotencyKeyRef.current,
          customerName: form.name.trim() || session?.user.name?.trim() || "",
          phone: form.phone.trim(),
          email: form.email.trim() || session?.user.email || undefined,
          pointId: pointId || undefined,
          // ТК выбранного адреса: хранится в заказе отдельно от ПВЗ
          carrier: selectedAddress?.carrier || undefined,
          address: form.address.trim() || undefined,
          addressParts,
          delivery,
          deliveryInfo: delivery === "courier" ? deliveryInfo || undefined : undefined,
          payment,
          comment: form.comment.trim() || undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { order: OrderInfo };
        setOrder({ ...data.order, deliveryFee });
        setForm(EMPTY_FORM);
        // Следующий заказ - новый ключ, иначе сервис вернёт предыдущий заказ
        idempotencyKeyRef.current = newIdempotencyKey();
        void cart.refresh();
      } else {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        toast({
          title: "Не удалось оформить заказ",
          description: data?.error ?? "Проверьте данные и попробуйте ещё раз",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "Сеть недоступна",
        description: "Не удалось отправить заказ. Попробуйте ещё раз",
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  }

  const formView = (
    <form onSubmit={submit} noValidate>
      <div className={cn("grid items-start gap-6", page && "lg:grid-cols-[1fr_360px]")}>
        <div className="min-w-0 space-y-4">
          <CheckoutCard
            icon={ShoppingCart}
            title="Корзина"
            subtitle={
              <>
                {formatPrice(cart.subtotal)} · {cart.count}{" "}
                {pluralize(cart.count, "товар", "товара", "товаров")}
              </>
            }
            action={
              <a
                href="/?cart=1"
                aria-label="Изменить состав корзины"
                className="text-sm font-semibold text-gray-700 underline-offset-2 hover:text-[#CC0000] hover:underline"
              >
                Изменить
              </a>
            }
          >
            {cart.items.length > 0 && delivery === "courier" ? (
              <div className="border-b border-gray-100 pb-4 text-center">
                <Zap className="mx-auto size-5 text-[#CC0000]" aria-hidden="true" />
                <p className="mt-1 text-sm font-bold text-gray-900">Хотите получить быстрее?</p>
                <p className="mt-0.5 text-sm text-gray-600">Оформите самовывоз в Москве.</p>
                <button
                  type="button"
                  onClick={() => setDelivery("pickup")}
                  className="mt-2 h-8 rounded-full border border-gray-300 px-4 text-sm font-semibold text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50"
                >
                  Изменить
                </button>
              </div>
            ) : null}
            {delivery === "pickup" ? (
              <p className="mt-3 text-sm font-semibold text-emerald-600">{pickupTerm}</p>
            ) : (
              <DeliveryTermRows
                deliveryInfo={deliveryInfo}
                carrier={selectedAddress?.carrier || undefined}
                showUs={cart.items.some((item) => item.product.orderable)}
                className="mt-3 text-sm text-gray-600"
              />
            )}
            {cart.items.length === 0 ? (
              <p className="mt-3 rounded-lg bg-[#F7F7F7] px-3 py-2.5 text-sm text-gray-600">
                Корзина пуста — добавьте товары из каталога.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-gray-100">
                {cart.items.map((item) => (
                  <li key={item.id} className="flex gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="relative size-16 shrink-0 overflow-hidden rounded-lg bg-[#F7F7F7] ring-1 ring-gray-200/60">
                      <Image
                        src={item.product.image}
                        alt={item.product.name}
                        fill
                        sizes="64px"
                        unoptimized
                        className="object-contain"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-sm font-semibold leading-snug text-gray-900">
                        {item.product.name}
                      </p>
                      <p className="mt-0.5 text-xs text-gray-500">
                        {item.quantity} шт. × {formatPrice(item.product.price)}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-bold tabular-nums text-gray-900">
                      {formatPrice(item.product.price * item.quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CheckoutCard>

          <CheckoutCard
            icon={Home}
            title="Получатель и адрес"
            action={
              delivery === "courier" && selectedAddress ? (
                <a
                  href="/?account=addresses"
                  className="text-sm font-semibold text-gray-700 underline-offset-2 hover:text-[#CC0000] hover:underline"
                >
                  Изменить
                </a>
              ) : null
            }
          >
            <div className="space-y-4">
              {delivery === "courier" ? (
                selectedAddress ? (
                  // Сводка адреса как в референсе: текст, а не поля ввода;
                  // правится в адресной книге (ссылка «Изменить» в шапке)
                  <div className="rounded-xl border border-gray-200 px-4 py-3">
                    {selectedAddress.recipient ? (
                      <p className="text-sm font-semibold text-gray-900">
                        {selectedAddress.recipient}
                      </p>
                    ) : null}
                    <p className="text-sm text-gray-900">{form.address}</p>
                    {selectedAddress.carrier && isCarrierLogoKind(selectedAddress.carrier) ? (
                      <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-gray-600">
                        <DeliveryLogo kind={selectedAddress.carrier} className="size-4" />
                        {CARRIER_LABELS[selectedAddress.carrier]}
                      </p>
                    ) : null}
                    {selectedAddress.phone ? (
                      <p className="text-sm text-gray-600">{formatPhone(selectedAddress.phone)}</p>
                    ) : null}
                    {selectedAddress.isDefault || savedAddresses.length === 1 ? (
                      <span className="mt-2 inline-block rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                        Основной адрес
                      </span>
                    ) : null}
                  </div>
                ) : session ? (
                  // Адреса нет - уводим на добавление нового
                  <>
                    <a
                      href="/?account=address-form"
                      className="flex items-center justify-between gap-2 rounded-xl border border-dashed border-gray-300 px-4 py-3 text-sm font-semibold text-gray-700 transition-colors hover:border-[#CC0000] hover:text-[#CC0000]"
                    >
                      <span className="flex items-center gap-2">
                        <Plus className="size-4" aria-hidden="true" />
                        Добавить адрес доставки
                      </span>
                      <span aria-hidden="true">→</span>
                    </a>
                    {errors.address ? (
                      <p className="mt-1 text-xs font-medium text-red-600" role="alert">
                        {errors.address}
                      </p>
                    ) : null}
                  </>
                ) : (
                  // Гостю адресная книга недоступна (нужен вход) - оставляем ручной ввод
                  <Field label="Адрес доставки" required error={errors.address}>
                    <Textarea
                      value={form.address}
                      onChange={set("address")}
                      placeholder="Город, улица, дом, квартира"
                      rows={2}
                      className="resize-none"
                    />
                  </Field>
                )
              ) : (
                <p className="rounded-lg bg-[#F7F7F7] px-3 py-2.5 text-xs text-gray-600">
                  Самовывоз: Москва, ул. Кукольная, 7. Пункт выдачи согласуем при подтверждении
                  заказа.
                </p>
              )}

              {/* Контакты: поля остаются только для того, чего нет в сводке адреса */}
              {!selectedAddress || !form.name.trim() ? (
                <Field label="Имя и фамилия" required error={errors.name}>
                  <Input
                    value={form.name}
                    onChange={set("name")}
                    placeholder="Мария Иванова"
                    autoComplete="name"
                    className="h-11"
                  />
                </Field>
              ) : null}

              {!selectedAddress || !form.phone.trim() ? (
                <Field label="Телефон" required error={errors.phone}>
                  <Input
                    value={form.phone}
                    onChange={(event) => {
                      setForm((prev) => ({
                        ...prev,
                        phone: formatPhoneInput(event.target.value),
                      }));
                      setErrors((prev) => ({ ...prev, phone: undefined }));
                    }}
                    type="tel"
                    placeholder="+7 (999) 123-45-67"
                    maxLength={18}
                    autoComplete="tel"
                    className="h-11"
                  />
                </Field>
              ) : null}

              {!selectedAddress ? (
                <Field label="Email" hint="Необязательно — пришлём статус заказа">
                  <Input
                    value={form.email}
                    onChange={set("email")}
                    type="email"
                    placeholder="maria@example.ru"
                    autoComplete="email"
                    className="h-11"
                  />
                </Field>
              ) : null}
            </div>
          </CheckoutCard>

          <CheckoutCard icon={CreditCard} title="Оплата">
            <div role="radiogroup" aria-label="Способ оплаты" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <RadioCard
                active={payment === "card"}
                onClick={() => setPayment("card")}
                icon={CreditCard}
                title="Картой онлайн"
                subtitle="Visa, Mastercard, Мир"
              />
              <RadioCard
                active={payment === "cash"}
                onClick={() => setPayment("cash")}
                icon={Banknote}
                title="При получении"
                subtitle="Наличными или картой"
              />
            </div>
            <div className="mt-4">
              <Field label="Комментарий" hint="Необязательно">
                <Textarea
                  value={form.comment}
                  onChange={set("comment")}
                  placeholder="Например, позвонить после 18:00"
                  rows={2}
                  className="resize-none"
                />
              </Field>
            </div>
          </CheckoutCard>
        </div>

        <aside className="lg:sticky lg:top-24" aria-label="Сводка заказа">
          <div className="rounded-2xl border border-gray-200 bg-white p-5">
            <button
              type="button"
              onClick={() => setSummaryOpen((open) => !open)}
              aria-expanded={summaryOpen}
              className="flex w-full items-center gap-3 border-b border-gray-100 pb-4 text-left"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-[#CC0000]">
                <ReceiptText className="size-5" aria-hidden="true" />
              </span>
              <h2 className="text-lg font-bold text-gray-900">Сводка заказа</h2>
              <ChevronDown
                className={cn(
                  "ml-auto size-5 text-gray-500 transition-transform",
                  summaryOpen && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>

            {summaryOpen ? (
            <dl className="space-y-2 pt-4 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-gray-600">Товары ({cart.count})</dt>
                <dd className="font-semibold text-gray-900">{formatPrice(cart.subtotal)}</dd>
              </div>
              {shipperTotal > 0 ? (
                <div className="flex justify-between gap-3 text-xs text-gray-500">
                  <dt>из них транспортные коробки</dt>
                  <dd className="tabular-nums">{formatPrice(shipperTotal)}</dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3">
                <dt className="flex items-center gap-1.5 text-gray-600">
                  {delivery === "pickup" ? (
                    <DeliveryLogo kind="pickup" className="size-4" />
                  ) : selectedAddress && isCarrierLogoKind(selectedAddress.carrier) ? (
                    <DeliveryLogo kind={selectedAddress.carrier} className="size-4" />
                  ) : null}
                  {delivery === "pickup"
                    ? "Самовывоз"
                    : selectedAddress && isCarrierLogoKind(selectedAddress.carrier)
                      ? CARRIER_LABELS[selectedAddress.carrier]
                      : "Доставка"}
                </dt>
                <dd
                  className={cn(
                    "font-semibold",
                    deliveryFee === 0 ? "text-emerald-600" : "text-gray-900",
                  )}
                >
                  {deliveryFee === 0 ? "Бесплатно" : formatPrice(deliveryFee)}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-gray-200 pt-3 text-base font-bold text-gray-900">
                <dt>Итого</dt>
                <dd className="tabular-nums">{formatPrice(total)}</dd>
              </div>
            </dl>
            ) : null}

            <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2 text-sm">
              <span className="flex min-w-0 items-center gap-2 text-gray-700">
                <CreditCard className="size-4 shrink-0 text-gray-500" aria-hidden="true" />
                <span className="truncate">
                  {payment === "card" ? "Картой онлайн" : "При получении"}
                </span>
              </span>
              <span className="font-bold tabular-nums text-gray-900">{formatPrice(total)}</span>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-gray-500">
              Оформляя заказ, вы соглашаетесь с условиями обслуживания и политикой
              конфиденциальности.
            </p>

            <button
              type="submit"
              disabled={submitting || cart.items.length === 0}
              className="mt-4 h-12 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white transition-colors hover:bg-[#A80000] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="mx-auto size-5 animate-spin" aria-label="Оформляем заказ" />
              ) : (
                `Подтвердить заказ · ${formatPrice(total)}`
              )}
            </button>

            {summaryEmail ? (
              <p className="mt-3 text-center text-xs leading-relaxed text-gray-500">
                Подтверждение заказа и обновления статуса придут на {summaryEmail}
              </p>
            ) : null}
          </div>
        </aside>
      </div>
    </form>
  );

  // Страница оформления (?checkout=1): широкий макет в две колонки, как в референсе.
  if (page) {
    return (
      <div className="shop-container pb-10 pt-3 sm:pt-4">
        <h1 className={PAGE_TITLE_CLASS}>
          Оформление заказа
        </h1>
        <p className="mt-1 text-sm text-gray-500">
          Заполните данные — мы перезвоним для подтверждения
        </p>
        {order ? (
          <div className="mx-auto mt-5 max-w-xl rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
            <SuccessView order={order} onClose={() => onOpenChange(false)} />
          </div>
        ) : (
          <div className="mt-5">{formView}</div>
        )}
      </div>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !submitting && onOpenChange(next)}>
      <DialogContent className="thin-scrollbar max-h-[92vh] max-w-lg overflow-y-auto sm:rounded-2xl">
        {order ? (
          <SuccessView order={order} onClose={() => onOpenChange(false)} />
        ) : (
          <>
            <DialogHeader className="text-left">
              <DialogTitle className="text-xl font-bold text-gray-900">
                Оформление заказа
              </DialogTitle>
              <DialogDescription className="text-sm text-gray-500">
                Заполните данные — мы перезвоним для подтверждения
              </DialogDescription>
            </DialogHeader>
            <div className="mt-5">{formView}</div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Карточка-секция оформления: иконка в рамке, заголовок, действие справа. */
function CheckoutCard({
  icon: Icon,
  title,
  subtitle,
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-[#CC0000]">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-bold text-gray-900 sm:text-lg">{title}</h2>
          {subtitle ? <div className="text-sm text-gray-500">{subtitle}</div> : null}
        </div>
        {action}
      </div>
      <div className="mt-4 border-t border-gray-100 pt-4">{children}</div>
    </section>
  );
}

function Field({
  label,
  children,
  required,
  error,
  hint,
}: {
  label: string;
  children: ReactNode;
  required?: boolean;
  error?: string;
  hint?: string;
}) {
  return (
    <div>
      <label className="block">
        <span className="text-sm font-semibold text-gray-900">
          {label}
          {required ? (
            <span className="ml-0.5 text-[#CC0000]" aria-hidden="true">
              *
            </span>
          ) : null}
        </span>
        <span className="mt-1.5 block">{children}</span>
        {hint && !error ? <span className="mt-1 block text-xs text-gray-400">{hint}</span> : null}
      </label>
      {error ? (
        <p className="mt-1 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function RadioCard({
  active,
  onClick,
  icon: Icon,
  title,
  subtitle,
}: {
  active: boolean;
  onClick: () => void;
  icon: LucideIcon;
  title: string;
  subtitle: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-xl border p-3 text-left transition-colors",
        active ? "border-[#CC0000] bg-[#FFF6F6] ring-1 ring-[#CC0000]" : "border-gray-200 hover:border-gray-300",
      )}
    >
      <Icon className={cn("size-5 shrink-0", active ? "text-[#CC0000]" : "text-gray-400")} aria-hidden="true" />
      <span className="min-w-0">
        <span className="block truncate text-sm font-bold text-gray-900">{title}</span>
        <span className="block truncate text-xs text-gray-500">{subtitle}</span>
      </span>
    </button>
  );
}

function SuccessView({ order, onClose }: { order: OrderInfo & { deliveryFee: number }; onClose: () => void }) {
  return (
    <div className="flex flex-col items-center py-4 text-center">
      <span className="flex size-16 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
        <CheckCircle2 className="size-9" aria-hidden="true" />
      </span>
      <h3 className="mt-4 text-xl font-bold text-gray-900">Заказ оформлен!</h3>
      <p className="mt-1.5 max-w-[320px] text-sm text-gray-600">
        Номер заказа — <span className="font-bold text-gray-900">{order.number}</span>. Мы позвоним, чтобы
        подтвердить его.
      </p>
      <div className="mt-5 w-full rounded-xl bg-[#F7F7F7] p-4 text-sm">
        <div className="flex justify-between">
          <span className="text-gray-600">Товаров</span>
          <span className="font-semibold text-gray-900">{order.itemsCount} шт.</span>
        </div>
        <div className="mt-1.5 flex justify-between">
          <span className="text-gray-600">Доставка</span>
          <span className={cn("font-semibold", order.deliveryFee === 0 ? "text-emerald-600" : "text-gray-900")}>
            {order.deliveryFee === 0 ? "Бесплатно" : formatPrice(order.deliveryFee)}
          </span>
        </div>
        <div className="mt-2 flex justify-between border-t border-gray-200 pt-2 text-base font-bold text-gray-900">
          <span>Итого</span>
          <span className="tabular-nums">{formatPrice(order.total + order.deliveryFee)}</span>
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        className="mt-6 h-11 w-full rounded-full bg-[#CC0000] text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
      >
        Отлично!
      </button>
    </div>
  );
}
