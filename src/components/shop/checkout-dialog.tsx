"use client";

// Оформление заказа: форма с валидацией + экран успеха с номером заказа
// Страница ?checkout=1 повторяет структуру референса Target Checkout:
// слева карточки-секции (корзина, получатель/адрес, оплата), справа сводка.

import { useEffect, useState } from "react";
import type { ChangeEvent, FormEvent, ReactNode } from "react";
import Image from "next/image";
import {
  Banknote,
  CheckCircle2,
  CreditCard,
  Home,
  Loader2,
  Plus,
  ReceiptText,
  ShoppingCart,
  Store,
  Truck,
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
import { FREE_DELIVERY_FROM, formatPrice, pluralize } from "./utils";
import { authClient } from "@/lib/auth-client";
import type { CartApi } from "./use-cart";
import type { OrderInfo } from "./types";

type Delivery = "courier" | "pickup";
type Payment = "card" | "cash";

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
    pointId: string;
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
          phone: current.phone.trim() ? current.phone : preferred.phone,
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
    if (form.phone.replace(/\D/g, "").length < 7) next.phone = "Введите корректный телефон";
    if (delivery === "courier" && form.address.trim().length < 5) next.address = "Укажите адрес доставки";
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!validate() || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: form.name.trim() || session?.user.name?.trim() || "",
          phone: form.phone.trim(),
          email: form.email.trim() || session?.user.email || undefined,
          pointId: pointId || undefined,
          address: form.address.trim() || undefined,
          delivery,
          payment,
          comment: form.comment.trim() || undefined,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { order: OrderInfo };
        setOrder({ ...data.order, deliveryFee });
        setForm(EMPTY_FORM);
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
            <p className="text-sm text-gray-500">
              {formatPrice(cart.subtotal)} · {cart.count}{" "}
              {pluralize(cart.count, "товар", "товара", "товаров")}
            </p>
            {cart.items.length > 0 ? (
              <div className="mt-3 border-b border-gray-100 pb-3">
                {delivery === "pickup" ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-sm">
                      <Store className="size-4 shrink-0 text-[#CC0000]" aria-hidden="true" />
                      <span className="font-semibold text-gray-900">Самовывоз в Москве</span>
                      <span className="text-xs text-gray-500">со следующего дня</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setDelivery("courier")}
                      className="h-8 rounded-full border border-gray-300 px-3 text-sm font-semibold text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50"
                    >
                      Изменить
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex min-w-0 items-start gap-2">
                      <Truck className="mt-0.5 size-4 shrink-0 text-[#CC0000]" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900">Хотите получить быстрее?</p>
                        <p className="mt-0.5 text-sm text-gray-600">Оформите самовывоз в Москве.</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setDelivery("pickup")}
                      className="h-8 rounded-full border border-gray-300 px-3 text-sm font-semibold text-gray-700 transition-colors hover:border-gray-400 hover:bg-gray-50"
                    >
                      Изменить
                    </button>
                  </div>
                )}
              </div>
            ) : null}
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

          <CheckoutCard icon={Home} title="Получатель и адрес">
            <div className="space-y-4">
              {delivery === "courier" && savedAddresses.length > 0 && (
                <Field label="Сохранённый адрес">
                  <select
                    value={selectedAddressId !== null ? String(selectedAddressId) : ""}
                    onChange={(event) => {
                      const address = savedAddresses.find(
                        (item) => item.id === Number(event.target.value),
                      );
                      if (!address) return;
                      setSelectedAddressId(address.id);
                      // Индекс добавляем к адресу, если его ещё нет в строке
                      const line =
                        address.postalCode && !address.text.includes(address.postalCode)
                          ? `${address.text}, индекс ${address.postalCode}`
                          : address.text;
                      setForm((current) => ({
                        ...current,
                        address: line,
                        ...(address.recipient ? { name: address.recipient } : {}),
                        ...(address.phone ? { phone: address.phone } : {}),
                      }));
                      setPointId(address.pointId);
                      setDeliveryInfo(address.deliveryInfo);
                    }}
                    className="w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
                  >
                    <option value="">Выберите адрес</option>
                    {savedAddresses.map((address) => (
                      <option key={address.id} value={String(address.id)}>
                        {(address.label ? `${address.label}: ` : "") + address.text}
                        {address.isDefault ? " (основной)" : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              )}

              <Field label="Имя и фамилия" required error={errors.name}>
                <Input
                  value={form.name}
                  onChange={set("name")}
                  placeholder="Мария Иванова"
                  autoComplete="name"
                  className="h-11"
                />
              </Field>

              <Field label="Телефон" required error={errors.phone}>
                <Input
                  value={form.phone}
                  onChange={set("phone")}
                  type="tel"
                  placeholder="+7 (999) 123-45-67"
                  autoComplete="tel"
                  className="h-11"
                />
              </Field>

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

              {delivery === "courier" ? (
                session ? (
                  // Адрес не редактируется вручную: показываем выбранный адрес
                  // из адресной книги, без адреса - уводим на добавление нового
                  form.address.trim() ? (
                    <div className="rounded-xl border border-gray-200 px-4 py-3">
                      <p className="text-sm text-gray-900">{form.address}</p>
                      {savedAddresses.find((address) => address.id === selectedAddressId)?.isDefault ? (
                        <span className="mt-2 inline-block rounded bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                          Основной адрес
                        </span>
                      ) : null}
                    </div>
                  ) : (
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
                  )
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
            <div className="flex items-center gap-3 border-b border-gray-100 pb-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-[#CC0000]">
                <ReceiptText className="size-5" aria-hidden="true" />
              </span>
              <h2 className="text-lg font-extrabold text-gray-900">Сводка заказа</h2>
            </div>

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
                <dt className="text-gray-600">{delivery === "pickup" ? "Самовывоз" : "Доставка"}</dt>
                <dd className="text-right">
                  <span
                    className={cn(
                      "font-semibold",
                      deliveryFee === 0 ? "text-emerald-600" : "text-gray-900",
                    )}
                  >
                    {deliveryFee === 0 ? "Бесплатно" : formatPrice(deliveryFee)}
                  </span>
                  {delivery === "courier" && deliveryInfo ? (
                    <span className="block text-xs font-normal text-gray-500">{deliveryInfo}</span>
                  ) : null}
                </dd>
              </div>
              <div className="flex justify-between gap-3 border-t border-gray-200 pt-3 text-base font-extrabold text-gray-900">
                <dt>Итого</dt>
                <dd className="tabular-nums">{formatPrice(total)}</dd>
              </div>
            </dl>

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
      <div className="shop-container pb-10 pt-6 sm:pt-8">
        <h1 className="text-2xl font-extrabold tracking-tight text-gray-900 sm:text-3xl">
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
              <DialogTitle className="text-xl font-extrabold text-gray-900">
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
  action,
  children,
}: {
  icon: LucideIcon;
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-gray-200 bg-white p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 text-[#CC0000]">
          <Icon className="size-5" aria-hidden="true" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-base font-extrabold text-gray-900 sm:text-lg">
          {title}
        </h2>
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
      <h3 className="mt-4 text-xl font-extrabold text-gray-900">Заказ оформлен!</h3>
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
        <div className="mt-2 flex justify-between border-t border-gray-200 pt-2 text-base font-extrabold text-gray-900">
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
