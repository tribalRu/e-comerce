"use client";

// Личный кабинет покупателя (?account=1).
//
// Сессия Better Auth, профиль, история заказов (привязанных при оформлении),
// адреса доставки (CRUD), списки (избранное/«купить позже» — пока локальные,
// серверный перенос через /api/lists/sync) и выход.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Cake,
  CheckCircle2,
  ChevronRight,
  CreditCard,
  Heart,
  Home,
  Link2,
  Loader2,
  LogOut,
  ImageOff,
  Mail,
  Map as MapIcon,
  MapPin,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Star,
  Trash2,
  UserRound,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { authClient } from "@/lib/auth-client";
import { formatPhone, formatPhoneInput, isCompletePhone } from "@/lib/phone";
import { isValidPersonName } from "@/lib/person-name";
import { useToast } from "@/hooks/use-toast";
import { PAGE_TITLE_CLASS, formatPrice } from "./utils";
import { cn } from "@/lib/utils";
import { useRecentlyViewed } from "./recently-viewed";
import type { Product } from "./types";
import Image from "next/image";
import { AuthDialog } from "./auth-dialog";
import { YandexPvzWidget } from "./yandex-pvz-widget";
import { PochtaPvzWidget } from "./pochta-pvz-widget";
import { OzonPvzMap } from "./ozon-pvz-map";
import { AddressSuggestInput } from "./address-suggest-input";
import {
  CARRIER_LABELS,
  DeliveryLogo,
  isCarrierLogoKind,
  type DeliveryLogoKind,
} from "./delivery-logo";
import { weakPasswordReason } from "@/lib/password-strength";
import {
  addressLines,
  cityFromSuggestion,
  isRegionName,
  parseAddressParts,
  splitCityAddress,
} from "@/lib/address";
import { invalidateCustomerAddresses } from "./use-delivery-info";
import { PICKUP_TERM, US_RUSSIA_DELIVERY_WEEKS, RUSSIA_DELIVERY_FALLBACK, RUSSIA_DELIVERY_SHORT_LABEL, US_RUSSIA_DELIVERY_SHORT_LABEL } from "@/lib/delivery-term";
import { orderStatusLabel } from "@/lib/order-status";

interface AccountOrder {
  id: string;
  number: string;
  total: number;
  // Учтено оплат по журналу платежей (orders считает из инвойсов)
  paidAmount: number;
  status: string;
  delivery: string;
  payment: string;
  address: string | null;
  addressRegion: string;
  addressCity: string;
  addressStreet: string;
  addressLine2: string;
  postalCode: string;
  carrier: string;
  pointId: string | null;
  comment: string | null;
  customerName: string;
  phone: string;
  email: string | null;
  createdAt: string;
  // Дата отмены (для отменённых заказов)
  cancelledAt?: string | null;
  items: { productId: number; name: string; quantity: number; price: number; image: string }[];
  // Учтённые оплаты (инвойсы): предоплата, доплата, сторно
  payments: {
    id: string;
    sequence: number;
    amount: number;
    kind: string;
    comment: string;
    createdAt: string;
  }[];
}

interface AccountAddress {
  id: number;
  label: string;
  text: string;
  /** Части адреса отдельно: forms редактируют их, text - готовая строка */
  region: string;
  city: string;
  street: string;
  line2: string;
  /** pickup - самовывоз; carrier - транспортная компания */
  method: "pickup" | "carrier";
  /** post | yandex | ozon при method=carrier */
  carrier: string;
  /** id ПВЗ/отделения из виджета перевозчика */
  pointId: string;
  /** Основной адрес: подставляется в оформлении */
  isDefault: boolean;
  /** ФИО получателя */
  recipient: string;
  /** Телефон получателя (обязателен для Яндекс/Ozon) */
  phone: string;
  /** Почтовый индекс (обязателен для Почты России) */
  postalCode: string;
  /** Срок доставки ТК (человекочитаемый) */
  deliveryInfo: string;
  createdAt: string;
}

// Подпись «США → Россия» для карточек способа получения
// shortcut: min=max покажет «3–3 недель»; ок при текущих данных справочника
const US_TERM = `${US_RUSSIA_DELIVERY_WEEKS.min}–${US_RUSSIA_DELIVERY_WEEKS.max} недель`;

// Карточки «Как получить заказ»: срок по России - фолбэк справочника,
// для самовывоза - база магазина
const DELIVERY_OPTIONS: {
  value: DeliveryLogoKind;
  title: string;
  russiaTerm: string;
}[] = [
  { value: "pickup", title: "Самовывоз", russiaTerm: PICKUP_TERM },
  { value: "post", title: "Почта России", russiaTerm: RUSSIA_DELIVERY_FALLBACK },
  { value: "yandex", title: "Яндекс Доставка", russiaTerm: RUSSIA_DELIVERY_FALLBACK },
  { value: "ozon", title: "OZON Доставка", russiaTerm: RUSSIA_DELIVERY_FALLBACK },
];

// Самовывоз: пункт пока захардкожен, каталога ПВЗ/точек самовывоза нет
const PICKUP_CITY = "Москва";
const PICKUP_ADDRESS = "Станция метро Фили";

interface ReviewProduct {
  id: number;
  name: string;
  slug: string;
  image: string;
}

interface AccountReview {
  id: number;
  productId: number;
  rating: number;
  title: string;
  text: string;
  photos: string[];
  /** Рекомендует ли товар; null - не отвечал */
  recommended: boolean | null;
  createdAt: string;
  product: ReviewProduct;
}

// YYYY-MM-DD -> DD.MM.YYYY: без Date, чтобы дата не съезжала по часовому поясу
function formatBirthday(value: string): string {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}.${month}.${year}` : "";
}

interface TelegramState {
  linked: boolean;
  username: string;
  notifications: boolean;
}

// Состояние Telegram-привязки из API (null - запрос не удался)
async function fetchTelegramState(): Promise<TelegramState | null> {
  try {
    const response = await fetch("/api/account/telegram", { cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as TelegramState;
  } catch {
    return null;
  }
}

// Строка настроек как в референсе: крупная иконка, заголовок с описанием,
// справа подчёркнутая ссылка (или пометка «Скоро» для заглушек).
function SettingsRow({
  icon,
  title,
  description,
  actionLabel,
  onAction,
  dashed = false,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionLabel: string;
  onAction?: () => void;
  dashed?: boolean;
}) {
  return (
    <div
      className={`flex items-start gap-4 rounded-xl border bg-white px-5 py-4 ${
        dashed ? "border-dashed border-gray-400" : "border-gray-200"
      }`}
    >
      {icon}
      <div className="min-w-0 flex-1">
        <h2 className="text-base font-bold text-gray-900">{title}</h2>
        <p className="mt-0.5 text-sm text-gray-600">{description}</p>
      </div>
      {onAction ? (
        <button
          type="button"
          onClick={onAction}
          aria-label={`${actionLabel}: ${title}`}
          className="shrink-0 self-center text-sm text-gray-700 underline underline-offset-2 transition-colors hover:text-[#CC0000]"
        >
          {actionLabel}
        </button>
      ) : (
        <span className="shrink-0 self-center text-sm font-semibold text-gray-400">
          {actionLabel}
        </span>
      )}
    </div>
  );
}

// Карточка адреса как в референсе: данные, бейджи и ряды действий.
function AddressCard({
  address,
  userName,
  onEdit,
  onMakeDefault,
  onRemove,
}: {
  address: AccountAddress;
  userName: string;
  onEdit: () => void;
  onMakeDefault: () => void;
  onRemove: () => void;
}) {
  const actionClass =
    "flex w-full items-center gap-2 border-t border-gray-200 px-5 py-3 text-left text-base font-semibold text-gray-900 transition-colors hover:bg-gray-50";
  return (
    <article className="flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="p-5">
        <p className="text-base font-bold text-gray-900">
          {address.recipient || userName}
        </p>
        {/* Адрес построчно: индекс, город / область / улица, дом */}
        <div className="mt-1 space-y-0.5 text-sm text-gray-600">
          {address.postalCode || address.city ? (
            <p>{[address.postalCode, address.city].filter(Boolean).join(", ")}</p>
          ) : null}
          {address.region ? <p>{address.region}</p> : null}
          <p>{[address.street, address.line2].filter(Boolean).join(", ") || address.text}</p>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {address.isDefault ? (
            <span className="rounded-full bg-[#CC0000] px-2.5 py-1 text-xs font-semibold text-white">
              Основной
            </span>
          ) : null}
          {/* Способ получения: перевозчик или самовывоз */}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CC0000]/30 bg-[#FFF1F1] px-2.5 py-1 text-xs font-semibold text-[#A80000]">
            {address.method === "pickup" ? (
              <DeliveryLogo kind="pickup" className="size-4" />
            ) : isCarrierLogoKind(address.carrier) ? (
              <DeliveryLogo kind={address.carrier} className="size-4" />
            ) : null}
            {address.method === "carrier"
              ? (CARRIER_LABELS[address.carrier] ?? "ТК не выбрана")
              : "Самовывоз"}
          </span>
          {address.label ? (
            <span className="rounded-full border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-semibold text-gray-700">
              {address.label}
            </span>
          ) : null}
        </div>
      </div>
      {!address.isDefault ? (
        <button type="button" onClick={onMakeDefault} className={actionClass}>
          <Home className="size-4 text-[#CC0000]" aria-hidden="true" />
          Сделать основным
        </button>
      ) : null}
      <button type="button" onClick={onEdit} className={actionClass}>
        <Pencil className="size-4 text-[#CC0000]" aria-hidden="true" />
        Изменить
      </button>
      <button type="button" onClick={onRemove} className={actionClass}>
        <Trash2 className="size-4 text-[#CC0000]" aria-hidden="true" />
        Удалить
      </button>
    </article>
  );
}

// Звёзды отзыва: заполненные соответствуют оценке
function StarsRow({ rating, size = "size-4" }: { rating: number; size?: string }) {
  return (
    <span className="flex items-center gap-0.5" aria-label={`Оценка ${rating} из 5`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <Star
          key={value}
          className={`${size} ${
            value <= rating ? "fill-amber-400 text-amber-400" : "text-gray-300"
          }`}
          aria-hidden="true"
        />
      ))}
    </span>
  );
}

// Поле формы в стиле референса: подпись лежит на верхней рамке поля
function AddressField({
  label,
  htmlFor,
  required = false,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="relative">
      {children}
      <label
        htmlFor={htmlFor}
        className="pointer-events-none absolute -top-2 left-3 bg-background px-1 text-xs text-gray-600"
      >
        {label}
        {required ? " *" : ""}
      </label>
    </div>
  );
}

// Поля формы адреса: крупнее текст, тёмная рамка, placeholder-подсказка
// видна только в фокусе (в покое внутри поля лежит плавающая подпись)
const ADDRESS_INPUT_CLASS =
  "h-11 rounded-xl border-gray-400 text-base md:text-base placeholder:text-transparent focus:placeholder:text-gray-400";

// Поле адреса с крестиком очистки: сбрасывает ошибочно введённое значение
function ClearableInput({
  value,
  onClear,
  clearLabel,
  className,
  ...props
}: React.ComponentProps<typeof Input> & {
  value: string;
  onClear: () => void;
  clearLabel: string;
}) {
  return (
    <>
      <Input
        {...props}
        value={value}
        className={cn(className, value ? "pr-9" : undefined)}
      />
      {value ? (
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={onClear}
          aria-label={clearLabel}
          title="Очистить поле"
          className="absolute right-2 top-1/2 z-10 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/30"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </>
  );
}

// Ключи полей формы адреса для показа ошибок под конкретным полем
type AddressFieldKey =
  | "surname"
  | "name"
  | "patronymic"
  | "phone"
  | "postalCode"
  | "city"
  | "region"
  | "street"
  | "apartment";

// Поле формы адреса по макету: подпись плавает - в пустом поле лежит внутри
// как placeholder, при фокусе или заполнении всплывает на верхнюю рамку
function FormField({
  label,
  htmlFor,
  required = false,
  error,
  children,
}: {
  label: string;
  htmlFor: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div
        className={`group relative ${
          error ? "[&_input]:!border-[#D97706] [&_input]:!bg-[#FFF7ED]" : ""
        }`}
      >
        {children}
        <label
          htmlFor={htmlFor}
          className={`pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 bg-background px-1 text-base text-gray-500 transition-all duration-150 group-focus-within:top-0 group-focus-within:text-xs group-focus-within:text-gray-600 group-has-[input:not(:placeholder-shown)]:top-0 group-has-[input:not(:placeholder-shown)]:text-xs group-has-[input:not(:placeholder-shown)]:text-gray-600 ${
            error ? "!text-[#B45309]" : ""
          }`}
        >
          {label}
          {required ? " *" : ""}
        </label>
      </div>
      {error ? (
        <p role="alert" className="mt-1.5 text-sm text-[#B45309]">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function AccountPage({
  onContinue,
  view = "overview",
  addressId = null,
  productId = null,
  orderId = null,
  invoiceId = null,
  onNavigate,
}: {
  onContinue: () => void;
  /** Экран кабинета: обзор, настройки, адреса, «Обо мне», форма адреса,
   *  отзывы, форма отзыва, история покупок, детали заказа, счета и инвойсы
   *  или страница одного инвойса */
  view?: "overview" | "settings" | "addresses" | "about" | "address-form" | "reviews" | "review" | "orders" | "order" | "invoices" | "invoice";
  /** id редактируемого адреса (address-form) или товара (review) */
  addressId?: number | null;
  /** Товар для формы отзыва */
  productId?: number | null;
  /** id заказа для страницы деталей */
  orderId?: string | null;
  /** id инвойса (учтённого платежа) для страницы инвойса */
  invoiceId?: string | null;
  /** Переход между экранами кабинета (второй аргумент - id адреса/товара) */
  onNavigate?: (
    view: "overview" | "settings" | "addresses" | "about" | "address-form" | "reviews" | "review" | "orders",
    id?: number,
  ) => void;
}) {
  const { data: session, isPending } = authClient.useSession();
  const { toast } = useToast();
  const [authOpen, setAuthOpen] = useState(false);
  // Настройки: строки открывают формы в диалогах
  const [settingsDialog, setSettingsDialog] = useState<
    "about" | "security" | "phone" | "email" | "birthday" | "telegram" | null
  >(null);
  // Адреса: форма добавления/правки в диалоге
  // null - добавление, иначе редактируемый адрес
  const [addressEditing, setAddressEditing] = useState<AccountAddress | null>(null);

  const [orders, setOrders] = useState<AccountOrder[] | null>(null);
  // Недавно просмотренные: «Продолжить покупки» в обзоре
  const recentlyViewed = useRecentlyViewed();
  const [recentProducts, setRecentProducts] = useState<Product[]>([]);
  const [addresses, setAddresses] = useState<AccountAddress[] | null>(null);
  const [addressesError, setAddressesError] = useState(false);
  const [ordersError, setOrdersError] = useState(false);
  // Повторная загрузка истории заказов по кнопке
  const [ordersKey, setOrdersKey] = useState(0);
  // История покупок: поиск, тип получения и период
  const [ordersQuery, setOrdersQuery] = useState("");
  const [ordersType, setOrdersType] = useState<"all" | "delivery" | "pickup">("all");
  const [ordersPeriod, setOrdersPeriod] = useState<"all" | "30" | "90" | "365">("all");
  // Сколько заказов показано («Показать ещё»)
  const [ordersShown, setOrdersShown] = useState(5);
  // Позиция заказа, открытая в боковой панели
  const [itemDetails, setItemDetails] = useState<AccountOrder["items"][number] | null>(null);
  const [addressLabel, setAddressLabel] = useState("");
  // Способ получения адреса: самовывоз или транспортная компания (ПВЗ)
  const [addressMethod, setAddressMethod] = useState<"pickup" | "carrier">("pickup");
  const [addressCarrier, setAddressCarrier] = useState<"post" | "yandex" | "ozon" | "">("");
  const [addressPointId, setAddressPointId] = useState("");
  // ПВЗ выбран виджетом в этой правке формы (срок относится к новому адресу)
  const [addressPointPicked, setAddressPointPicked] = useState(false);
  // Срок доставки ТК (из виджета) — сохраняем в адресе, показываем позже в корзине/шапке
  const [addressDeliveryInfo, setAddressDeliveryInfo] = useState("");
  const [addressIsDefault, setAddressIsDefault] = useState(false);
  const [addressText, setAddressText] = useState("");
  // Получатель и его контакты: обязательность зависит от перевозчика
  const [addressSurname, setAddressSurname] = useState("");
  const [addressName, setAddressName] = useState("");
  const [addressPatronymic, setAddressPatronymic] = useState("");
  const [addressPhone, setAddressPhone] = useState("");
  const [addressPostalCode, setAddressPostalCode] = useState("");
  // Квартира: только для Почты России, хранится в line2
  const [addressApartment, setAddressApartment] = useState("");
  // Адрес: улица (её заполняет карта), область и город
  const [addressCity, setAddressCity] = useState("");
  const [addressRegion, setAddressRegion] = useState("");
  // Регионы-кандидаты под полем «Область», если Геокодер не уверен
  const [addressRegionOptions, setAddressRegionOptions] = useState<string[]>([]);
  // Поле «Область» в фокусе: показывает выпадающий список кандидатов
  const [addressRegionFocused, setAddressRegionFocused] = useState(false);
  // Адрес, который подтверждают к удалению (случайный клик не должен удалять)
  const [addressToDelete, setAddressToDelete] = useState<AccountAddress | null>(null);
  // Карта ПВЗ раскрывается кнопкой «Выбрать на карте»
  const [addressMapOpen, setAddressMapOpen] = useState(false);
  const [addressBusy, setAddressBusy] = useState(false);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressFieldErrors, setAddressFieldErrors] = useState<
    Partial<Record<AddressFieldKey, string>>
  >({});
  const clearAddressFieldError = (...keys: AddressFieldKey[]) => {
    setAddressFieldErrors((prev) => {
      if (!keys.some((key) => prev[key])) return prev;
      const next = { ...prev };
      for (const key of keys) delete next[key];
      return next;
    });
  };

  // Профиль: имя, телефон, email, день рождения, пароль, отзыв сессий
  const [profileName, setProfileName] = useState("");
  const [profilePhone, setProfilePhone] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [profileBirthday, setProfileBirthday] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [repeatPassword, setRepeatPassword] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Телеграм: привязка через бота и уведомления (chatId живёт только на сервере)
  const [telegram, setTelegram] = useState<{
    linked: boolean;
    username: string;
    notifications: boolean;
  } | null>(null);
  const [telegramUrl, setTelegramUrl] = useState("");
  const [telegramBusy, setTelegramBusy] = useState(false);
  const [telegramMessage, setTelegramMessage] = useState<string | null>(null);
  const [telegramError, setTelegramError] = useState<string | null>(null);

  // Изменение доставки заказа из ЛК: самовывоз или адрес/ТК из сохранённых
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [deliveryMode, setDeliveryMode] = useState<"pickup" | "address">("address");
  const [deliveryAddressId, setDeliveryAddressId] = useState<number | null>(null);
  const [deliveryBusy, setDeliveryBusy] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  // Отзывы: доступные к оценке товары, мои отзывы и форма
  const [reviewsData, setReviewsData] = useState<{
    pending: ReviewProduct[];
    reviews: AccountReview[];
  } | null>(null);
  const [reviewsError, setReviewsError] = useState(false);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewTitle, setReviewTitle] = useState("");
  const [reviewText, setReviewText] = useState("");
  const [reviewPhotos, setReviewPhotos] = useState<string[]>([]);
  const [reviewRecommended, setReviewRecommended] = useState<boolean | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewBusy, setReviewBusy] = useState(false);
  // Наведение на звёзды в списке «Оценить»: подсветка до выбранной
  const [hoveredStars, setHoveredStars] = useState<{ productId: number; rating: number } | null>(
    null,
  );
  // Идёт сохранение оценки без отзыва
  const [ratingBusy, setRatingBusy] = useState<number | null>(null);
  // Только что поставленные звёзды: строка остаётся на месте до перезагрузки
  const [ratedNow, setRatedNow] = useState<Record<number, number>>({});
  const [photoBusy, setPhotoBusy] = useState(false);

  const loadAddresses = useCallback(() => {
    setAddressesError(false);
    fetch("/api/account/addresses", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { addresses: AccountAddress[] }) => setAddresses(data.addresses))
      .catch(() => setAddressesError(true));
  }, []);

  const loadTelegram = useCallback(() => {
    setTelegramError(null);
    void fetchTelegramState().then((data) => {
      if (data) setTelegram(data);
      else setTelegramError("Не удалось загрузить Телеграм");
    });
  }, []);

  // «Проверить»: успех закрывает модалку, неуспех - отдельный тост с ошибкой
  const checkTelegram = async () => {
    const data = await fetchTelegramState();
    if (!data) {
      toast({ title: "Не удалось проверить подключение", variant: "destructive" });
      return;
    }
    setTelegram(data);
    if (data.linked) {
      setSettingsDialog(null);
      toast({ title: "Телеграм подключён" });
    } else {
      toast({
        title: "Телеграм ещё не подключён",
        description: "Нажмите Start в боте и попробуйте снова",
        variant: "destructive",
      });
    }
  };

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();

    fetch("/api/account/orders", { signal: controller.signal, cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { orders: AccountOrder[] }) => {
        setOrdersError(false);
        setOrders(data.orders);
      })
      .catch(() => {
        if (!controller.signal.aborted) setOrdersError(true);
      });
    loadAddresses();

    return () => controller.abort();
  }, [session, loadAddresses, ordersKey]);

  // Подтягиваем карточки просмотренных товаров (id приходят из localStorage)
  useEffect(() => {
    if (recentlyViewed.length === 0) return;
    const controller = new AbortController();
    fetch(`/api/products?ids=${recentlyViewed.join(",")}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: Product[] | { products?: Product[] }) => {
        const all = Array.isArray(data) ? data : (data.products ?? []);
        const byId = new Map(all.map((product) => [product.id, product]));
        setRecentProducts(
          recentlyViewed
            .map((id) => byId.get(id))
            .filter((product): product is Product => Boolean(product)),
        );
      })
      .catch(() => {});
    return () => controller.abort();
  }, [recentlyViewed]);

  const loadReviews = useCallback(() => {
    setReviewsError(false);
    fetch("/api/account/reviews", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((data: { pending: ReviewProduct[]; reviews: AccountReview[] }) =>
        setReviewsData(data),
      )
      .catch(() => setReviewsError(true));
  }, []);

  useEffect(() => {
    if (!session) return;
    if (view !== "reviews" && view !== "review") return;
    loadReviews();
  }, [session, view, loadReviews]);

  // При открытии формы отзыва: поля из уже поставленной оценки/отзыва, чтобы править
  const reviewInitialized = useRef<number | null>(null);
  useEffect(() => {
    if (view !== "review") {
      reviewInitialized.current = null;
      return;
    }
    // Ждём загрузки отзывов: иначе нечего подставить в форму
    if (reviewsData === null) return;
    const key = productId ?? 0;
    if (reviewInitialized.current === key) return;
    reviewInitialized.current = key;
    const existing = reviewsData.reviews.find((review) => review.productId === productId);
    setReviewRating(existing?.rating ?? 0);
    setReviewTitle(existing?.title ?? "");
    setReviewText(existing?.text ?? "");
    setReviewPhotos(existing?.photos ?? []);
    setReviewRecommended(existing?.recommended ?? null);
    setReviewError(null);
  }, [view, productId, reviewsData]);

  // Открыть форму адреса: без аргумента - добавление, с адресом - правка
  const openAddressForm = (address?: AccountAddress) => {
    setAddressError(null);
    setAddressFieldErrors({});
    setAddressEditing(address ?? null);
    setAddressLabel(address?.label ?? "");
    // Старые записи без частей разбираем эвристически - форма всё равно получит поля
    const parsed = address ? parseAddressParts(address.text) : null;
    setAddressText(address?.street || parsed?.street || "");
    setAddressMethod(address?.method === "carrier" ? "carrier" : "pickup");
    setAddressCarrier(
      address &&
        (address.carrier === "post" ||
          address.carrier === "yandex" ||
          address.carrier === "ozon")
        ? address.carrier
        : "",
    );
    setAddressPointId(address?.pointId ?? "");
    setAddressPointPicked(false);
    setAddressDeliveryInfo(address?.deliveryInfo ?? "");
    setAddressIsDefault(address?.isDefault ?? false);
    const parts = (address?.recipient ?? "").split(/\s+/).filter(Boolean);
    setAddressSurname(parts[0] ?? "");
    setAddressName(parts[1] ?? "");
    setAddressPatronymic(parts.slice(2).join(" "));
    setAddressPhone(formatPhoneInput(address?.phone ?? ""));
    setAddressPostalCode(address?.postalCode || parsed?.index || "");
    // line2: квартира (только Почта России); старые записи с подъездом отбрасываем
    const [apartment] = (address?.line2 || parsed?.line2 || "").split(",");
    setAddressApartment(apartment.trim());
    setAddressCity(
      address?.city && !isRegionName(address.city)
        ? address.city
        : (parsed?.city ?? ""),
    );
    setAddressRegion(address?.region || parsed?.region || "");
    setAddressRegionOptions([]);
    setAddressMapOpen(false);
  };

  // Прямой заход на ?account=address-form&address=id: заполняем форму из списка
  const formInitialized = useRef<string | null>(null);
  useEffect(() => {
    if (view !== "address-form") {
      formInitialized.current = null;
      return;
    }
    const key = addressId ? String(addressId) : "new";
    if (formInitialized.current === key) return;
    // Ждём загрузки адресов, если правим существующий
    if (addressId && addresses === null) return;
    formInitialized.current = key;
    openAddressForm(
      addressId ? addresses?.find((item) => item.id === addressId) : undefined,
    );
  }, [view, addressId, addresses, openAddressForm]);

  // «Купить снова» в панели позиции: кладём товар в корзину через API
  const buyAgain = async (productId: number) => {
    try {
      const res = await fetch("/api/cart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, quantity: 1 }),
      });
      if (!res.ok) throw new Error();
      toast({ title: "Товар добавлен в корзину" });
    } catch {
      toast({ title: "Не удалось добавить товар", variant: "destructive" });
    }
  };

  const saveAddress = async (event: React.FormEvent) => {
    event.preventDefault();
    setAddressError(null);
    if (addressMethod === "carrier" && !addressCarrier) {
      setAddressError("Выберите транспортную компанию");
      return;
    }
    // Самовывоз пока привязан к одному захардкоженному пункту
    const isPickup = addressMethod === "pickup";
    const region = isPickup ? "" : addressRegion.trim();
    const resolvedCity = isPickup ? PICKUP_CITY : addressCity.trim();
    const resolvedStreet = isPickup ? PICKUP_ADDRESS : addressText.trim();
    const fieldErrors: Partial<Record<AddressFieldKey, string>> = {};
    if (addressMethod === "carrier") {
      if (!resolvedCity) fieldErrors.city = "Укажите город";
      else if (isRegionName(resolvedCity)) {
        fieldErrors.city = "Укажите город, а не регион";
      }
      if (!resolvedStreet) fieldErrors.street = "Укажите улицу и дом";
    }
    // ФИО: только буквы (обязательны фамилия и имя для Почты России)
    if (isPost && !addressSurname.trim()) fieldErrors.surname = "Укажите фамилию";
    else if (addressSurname.trim() && !isValidPersonName(addressSurname)) {
      fieldErrors.surname = "Фамилия: только буквы";
    }
    if (isPost && !addressName.trim()) fieldErrors.name = "Укажите имя";
    else if (addressName.trim() && !isValidPersonName(addressName)) {
      fieldErrors.name = "Имя: только буквы";
    }
    if (addressPatronymic.trim() && !isValidPersonName(addressPatronymic)) {
      fieldErrors.patronymic = "Отчество: только буквы";
    }
    if (addressMethod === "carrier" && addressCarrier === "post") {
      if (!/^\d{6}$/.test(addressPostalCode.trim())) {
        fieldErrors.postalCode = "Укажите индекс (6 цифр)";
      }
    }
    // Телефон обязателен для самовывоза, Яндекс/OZON; для Почты - если введён
    const phoneRequired =
      isPickup ||
      (addressMethod === "carrier" &&
        (addressCarrier === "yandex" || addressCarrier === "ozon"));
    if (phoneRequired || addressPhone.trim()) {
      if (!addressPhone.trim()) {
        fieldErrors.phone = "Укажите номер телефона";
      } else if (!isCompletePhone(addressPhone)) {
        fieldErrors.phone = "Укажите телефон полностью (10 цифр)";
      }
    }
    if (Object.keys(fieldErrors).length > 0) {
      setAddressFieldErrors(fieldErrors);
      return;
    }
    setAddressFieldErrors({});
    setAddressBusy(true);
    // Квартира есть только в адресе Почты России; остальные способы - ПВЗ
    const line2 = isPost ? addressApartment.trim() : "";
    // Адрес изменили вручную, новый ПВЗ на карте не выбран - старый срок недействителен
    const addressChanged =
      !!addressEditing &&
      (addressEditing.region !== region ||
        addressEditing.city !== resolvedCity ||
        addressEditing.street !== resolvedStreet ||
        addressEditing.line2 !== line2 ||
        addressEditing.postalCode !== addressPostalCode.trim() ||
        addressEditing.carrier !== addressCarrier);
    const clearPoint =
      addressMethod === "carrier" && addressChanged && !addressPointPicked;
    try {
      const response = await fetch("/api/account/addresses", {
        method: addressEditing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(addressEditing ? { id: addressEditing.id } : {}),
          label: addressLabel.trim(),
          text: [resolvedCity, region, resolvedStreet, line2]
            .filter(Boolean)
            .join(", "),
          // Части отдельно: формы загрузят адрес обратно без разбора строки
          region,
          city: resolvedCity,
          street: resolvedStreet,
          line2,
          method: addressMethod,
          ...(addressMethod === "carrier" && addressCarrier
            ? { carrier: addressCarrier }
            : {}),
          ...(addressMethod === "carrier"
            ? clearPoint
              ? { pointId: "", deliveryInfo: "" }
              : {
                  ...(addressPointId ? { pointId: addressPointId } : {}),
                  ...(addressDeliveryInfo ? { deliveryInfo: addressDeliveryInfo } : {}),
                }
            : {}),
          isDefault: addressIsDefault,
          recipient: [addressSurname, addressName, addressPatronymic]
            .map((part) => part.trim())
            .filter(Boolean)
            .join(" "),
          phone: addressPhone.trim(),
          postalCode: addressPostalCode.trim(),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string; address?: AccountAddress }
        | null;
      if (!response.ok || !data?.address) {
        setAddressError(data?.error ?? "Не удалось сохранить адрес");
        return;
      }
      const saved = data.address;
      invalidateCustomerAddresses();
      setAddresses((current) => {
        const next = addressEditing
          ? (current ?? []).map((address) => (address.id === saved.id ? saved : address))
          : [saved, ...(current ?? [])];
        // Основной адрес ровно один
        return saved.isDefault
          ? next.map((address) => ({ ...address, isDefault: address.id === saved.id }))
          : next;
      });
      setAddressEditing(null);
      onNavigate?.("addresses");
    } catch {
      setAddressError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setAddressBusy(false);
    }
  };

  // Виджет Яндекса не отдаёт регион и индекс: уточняем через наш Геокодер.
  // Ошибка уточнения не мешает - остаются поля из разбора строки адреса.
  const lookupAddress = async (address: string, city = "") => {
    try {
      const response = await fetch("/api/account/address-lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ address, city }),
      });
      if (!response.ok) return;
      const data = (await response.json()) as {
        found?: boolean;
        region?: string;
        city?: string;
        street?: string;
        house?: string;
        postalCode?: string;
        regionOptions?: string[];
      };
      if (!data.found) return;
      const regionOptions = Array.isArray(data.regionOptions) ? data.regionOptions : [];
      // При неоднозначности Геокодер не отдаёт region, а только кандидатов:
      // первый (рекомендуемый) подставляем сразу, остальные - в выпадающий список
      if (data.region) setAddressRegion(data.region);
      else if (regionOptions.length > 0) setAddressRegion(regionOptions[0]);
      setAddressRegionOptions(regionOptions);
      if (data.city) setAddressCity(data.city);
      if (data.postalCode) setAddressPostalCode(data.postalCode);
      if (data.street) {
        setAddressText([data.street, data.house].filter(Boolean).join(", "));
      }
    } catch {
      // Уточнение необязательно: форма остаётся с разобранным адресом
    }
  };

  // Фото отзыва: каждое загружается сразу, в форму попадает путь
  const uploadReviewPhotos = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setReviewError(null);
    setPhotoBusy(true);
    try {
      const room = 6 - reviewPhotos.length;
      for (const file of [...files].slice(0, Math.max(0, room))) {
        const form = new FormData();
        form.append("file", file);
        const response = await fetch("/api/account/review-photo", {
          method: "POST",
          body: form,
        });
        const data = (await response.json().catch(() => null)) as
          | { url?: string; error?: string }
          | null;
        if (!response.ok || !data?.url) {
          setReviewError(data?.error ?? "Не удалось загрузить фото");
          break;
        }
        const url = data.url;
        setReviewPhotos((current) =>
          current.length >= 6 ? current : [...current, url],
        );
      }
    } finally {
      setPhotoBusy(false);
    }
  };

  const submitReview = async (event: React.FormEvent) => {
    event.preventDefault();
    setReviewError(null);
    if (reviewRating < 1) {
      setReviewError("Поставьте оценку от 1 до 5");
      return;
    }
    if (reviewText.trim().length < 10) {
      setReviewError("Напишите хотя бы 10 символов");
      return;
    }
    if (!productId) {
      setReviewError("Товар не выбран");
      return;
    }
    setReviewBusy(true);
    try {
      const response = await fetch("/api/account/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId,
          rating: reviewRating,
          title: reviewTitle.trim(),
          text: reviewText.trim(),
          photos: reviewPhotos,
          ...(reviewRecommended !== null ? { recommended: reviewRecommended } : {}),
        }),
      });
      const data = (await response.json().catch(() => null)) as
        | { error?: string }
        | null;
      if (!response.ok) {
        setReviewError(data?.error ?? "Не удалось отправить отзыв");
        return;
      }
      loadReviews();
      onNavigate?.("reviews");
    } finally {
      setReviewBusy(false);
    }
  };

  // Оценить товар звёздами без отзыва: та же ручка отзывов, текст не обязателен
  const rateProduct = async (productId: number, rating: number) => {
    setRatingBusy(productId);
    try {
      const response = await fetch("/api/account/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, rating }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        toast({
          title: "Не удалось поставить оценку",
          description: data?.error ?? "Попробуйте ещё раз",
          variant: "destructive",
        });
        return;
      }
      toast({ title: "Спасибо за оценку!" });
      // Остаёмся на месте, как в референсе: звёзды подсвечиваются без перехода
      setRatedNow((current) => ({ ...current, [productId]: rating }));
    } finally {
      setRatingBusy(null);
    }
  };

  const removeAddress = async (id: number) => {
    const response = await fetch("/api/account/addresses", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (response?.ok) {
      invalidateCustomerAddresses();
      setAddresses((current) => (current ?? []).filter((address) => address.id !== id));
    } else {
      // Не молчим при сбое: показываем реальное состояние списка
      loadAddresses();
    }
  };

  const saveName = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    setProfileError(null);
    const name = profileName.trim();
    if (!name) {
      setProfileError("Введите имя");
      return;
    }
    setProfileBusy(true);
    try {
      const result = await authClient.updateUser({ name });
      if (result.error) {
        setProfileError(result.error.message ?? "Не удалось сохранить имя");
        return;
      }
      setProfileMessage("Имя сохранено");
    } finally {
      setProfileBusy(false);
    }
  };

  const savePhone = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    setProfileError(null);
    const phone = formatPhoneInput(profilePhone);
    if (phone && !isCompletePhone(phone)) {
      setProfileError("Введите телефон полностью (10 цифр)");
      return;
    }
    setProfileBusy(true);
    try {
      const result = await authClient.updateUser({ phone });
      if (result.error) {
        setProfileError(result.error.message ?? "Не удалось сохранить телефон");
        return;
      }
      setProfileMessage("Телефон сохранён");
    } finally {
      setProfileBusy(false);
    }
  };

  const changeEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    setProfileError(null);
    const email = profileEmail.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setProfileError("Введите корректный email");
      return;
    }
    if (email === session?.user?.email) {
      setProfileError("Это текущий email");
      return;
    }
    setProfileBusy(true);
    try {
      const result = await authClient.changeEmail({
        newEmail: email,
        callbackURL: "/?account=about",
      });
      if (result.error) {
        setProfileError(result.error.message ?? "Не удалось изменить email");
        return;
      }
      setProfileMessage("Письмо для подтверждения отправлено на новый адрес");
    } finally {
      setProfileBusy(false);
    }
  };

  const saveBirthday = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    setProfileError(null);
    const birthday = profileBirthday.trim();
    if (birthday && birthday > new Date().toISOString().slice(0, 10)) {
      setProfileError("Дата не может быть в будущем");
      return;
    }
    setProfileBusy(true);
    try {
      const result = await authClient.updateUser({ birthday });
      if (result.error) {
        setProfileError(result.error.message ?? "Не удалось сохранить день рождения");
        return;
      }
      setProfileMessage("День рождения сохранён");
    } finally {
      setProfileBusy(false);
    }
  };

  const connectTelegram = async () => {
    setTelegramMessage(null);
    setTelegramError(null);
    setTelegramBusy(true);
    try {
      const response = await fetch("/api/account/telegram", { method: "POST" });
      const data = (await response.json().catch(() => null)) as
        | { url?: string; error?: string }
        | null;
      if (!response.ok || !data?.url) {
        setTelegramError(data?.error ?? "Не удалось создать ссылку");
        return;
      }
      setTelegramUrl(data.url);
      window.open(data.url, "_blank", "noopener");
    } catch {
      setTelegramError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setTelegramBusy(false);
    }
  };

  const toggleTelegramNotifications = async (enabled: boolean) => {
    setTelegramMessage(null);
    setTelegramError(null);
    setTelegramBusy(true);
    try {
      const response = await fetch("/api/account/telegram", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notifications: enabled }),
      });
      if (!response.ok) {
        setTelegramError("Не удалось сохранить настройку");
        return;
      }
      setTelegram((current) => (current ? { ...current, notifications: enabled } : current));
      setTelegramMessage(enabled ? "Уведомления включены" : "Уведомления выключены");
    } catch {
      setTelegramError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setTelegramBusy(false);
    }
  };

  const unlinkTelegram = async () => {
    setTelegramMessage(null);
    setTelegramError(null);
    setTelegramBusy(true);
    try {
      const response = await fetch("/api/account/telegram", { method: "DELETE" });
      if (!response.ok) {
        setTelegramError("Не удалось отвязать Телеграм");
        return;
      }
      setTelegram({ linked: false, username: "", notifications: false });
      setTelegramUrl("");
      setTelegramMessage("Телеграм отвязан");
    } catch {
      setTelegramError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setTelegramBusy(false);
    }
  };

  // Диалог изменения доставки: режим + выбор сохранённого адреса
  const openDeliveryDialog = () => {
    if (!orderDetails) return;
    setDeliveryMode(orderDetails.delivery === "pickup" ? "pickup" : "address");
    // Если адрес заказа совпадает с сохранённым - выбираем его
    const matching = (addresses ?? []).find((address) => address.text === orderDetails.address);
    setDeliveryAddressId(matching?.id ?? addresses?.[0]?.id ?? null);
    setDeliveryError(null);
    setDeliveryOpen(true);
  };

  const saveDelivery = async () => {
    if (!orderDetails) return;
    const body =
      deliveryMode === "pickup"
        ? { orderId: orderDetails.id, delivery: "pickup" }
        : deliveryAddressId !== null
          ? { orderId: orderDetails.id, addressId: deliveryAddressId, delivery: "courier" }
          : null;
    if (!body) {
      setDeliveryError("Выберите адрес доставки");
      return;
    }
    setDeliveryBusy(true);
    setDeliveryError(null);
    try {
      const response = await fetch("/api/account/orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        setDeliveryError(data?.error ?? "Не удалось изменить доставку");
        return;
      }
      setDeliveryOpen(false);
      // Перечитываем заказы и адреса (новый адрес мог сохраниться)
      setOrdersKey((key) => key + 1);
      loadAddresses();
      toast({ title: "Доставка обновлена" });
    } catch {
      setDeliveryError("Сервер недоступен — попробуйте ещё раз");
    } finally {
      setDeliveryBusy(false);
    }
  };

  const changePassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setProfileMessage(null);
    setProfileError(null);
    const reason = weakPasswordReason(newPassword);
    if (reason) {
      setProfileError(reason);
      return;
    }
    if (newPassword !== repeatPassword) {
      setProfileError("Пароли не совпадают");
      return;
    }
    setProfileBusy(true);
    try {
      // Смена пароля завершает сессии на других устройствах
      const result = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: true,
      });
      if (result.error) {
        setProfileError(result.error.message ?? "Не удалось сменить пароль");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setRepeatPassword("");
      setProfileMessage("Пароль изменён, другие сеансы завершены");
    } finally {
      setProfileBusy(false);
    }
  };

  const revokeOtherSessions = async () => {
    setProfileBusy(true);
    setProfileMessage(null);
    setProfileError(null);
    try {
      const result = await authClient.revokeOtherSessions();
      if (result.error) {
        setProfileError(result.error.message ?? "Не удалось завершить сеансы");
        return;
      }
      setProfileMessage("Остальные сеансы завершены");
    } finally {
      setProfileBusy(false);
    }
  };

  // Назначить адрес основным (один на покупателя)
  const makeDefault = async (id: number) => {
    const response = await fetch("/api/account/addresses", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    if (!response?.ok) return;
    invalidateCustomerAddresses();
    setAddresses((current) =>
      (current ?? []).map((address) => ({ ...address, isDefault: address.id === id })),
    );
  };

  const signOut = async () => {
    await authClient.signOut();
    onContinue();
  };

  // Открыть диалог настроек с чистыми полями и сообщениями
  const openSettingsDialog = (
    dialog: "about" | "security" | "phone" | "email" | "birthday" | "telegram",
  ) => {
    setProfileMessage(null);
    setProfileError(null);
    if (dialog === "about") setProfileName(session?.user?.name ?? "");
    if (dialog === "phone") setProfilePhone(formatPhoneInput(session?.user?.phone ?? ""));
    if (dialog === "email") setProfileEmail(session?.user?.email ?? "");
    if (dialog === "birthday") setProfileBirthday(session?.user?.birthday ?? "");
    if (dialog === "telegram") {
      setTelegramUrl("");
      setTelegramMessage(null);
      setTelegramError(null);
      loadTelegram();
    }
    if (dialog === "security") {
      setCurrentPassword("");
      setNewPassword("");
      setRepeatPassword("");
    }
    setSettingsDialog(dialog);
  };

  const memberSince = useMemo(() => {
    const value = session?.user?.createdAt;
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime())
      ? null
      : date
          .toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" })
          .replace(/\s*г\.$/, "");
  }, [session?.user?.createdAt]);

  if (isPending) {
    return (
      <div className="shop-container pb-10 pt-3 sm:pt-4">
        <p className="text-base text-gray-500">Загружаем аккаунт…</p>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="shop-container pb-10 pt-3 sm:pt-4">
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 py-16 text-center">
          <UserRound className="size-12 text-gray-300" aria-hidden="true" />
          <p className="text-lg font-bold text-gray-900">Войдите в аккаунт</p>
          <p className="max-w-sm text-base text-gray-500">
            В аккаунте сохраняются заказы, адреса, избранное и списки покупок.
          </p>
          <Button
            type="button"
            onClick={() => setAuthOpen(true)}
            className="mt-1 rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            Войти или зарегистрироваться
          </Button>
        </div>
        <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
      </div>
    );
  }

  const card = "rounded-xl border border-gray-200 bg-white p-5";
  // История покупок: фильтры по типу получения, периоду и поиску
  // (по номеру заказа, статусу или названию товара)
  const periodDays = ordersPeriod === "all" ? 0 : Number(ordersPeriod);
  const ordersList = (orders ?? []).filter((order) => {
    if (ordersType !== "all" && (ordersType === "pickup") !== (order.delivery === "pickup")) {
      return false;
    }
    if (periodDays > 0 && Date.now() - new Date(order.createdAt).getTime() > periodDays * 86_400_000) {
      return false;
    }
    const query = ordersQuery.trim().toLowerCase();
    if (!query) return true;
    return [order.number, order.status, ...order.items.map((item) => item.name)]
      .join(" ")
      .toLowerCase()
      .includes(query);
  });
  // Детали выбранного заказа: данные уже загружены в историю
  const orderDetails = orderId ? (orders ?? []).find((order) => order.id === orderId) ?? null : null;
  // Все инвойсы покупателя: платежи из всех заказов, новые сверху
  const invoices = (orders ?? [])
    .flatMap((order) =>
      (order.payments ?? []).map((payment) => ({
        ...payment,
        orderId: order.id,
        orderNumber: order.number,
        // «Инвойс N из M»: сколько всего инвойсов у заказа
        orderPaymentsCount: (order.payments ?? []).length,
      })),
    )
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  // Страница инвойса (?account=invoice&invoice=<id>): заказ и сам платёж
  const invoiceOrder = invoiceId
    ? (orders ?? []).find((order) =>
        (order.payments ?? []).some((payment) => payment.id === invoiceId),
      ) ?? null
    : null;
  const invoiceDetails = invoiceOrder
    ? (invoiceOrder.payments ?? []).find((payment) => payment.id === invoiceId) ?? null
    : null;
  const invoiceItemsSum = invoiceOrder
    ? invoiceOrder.items.reduce((sum, item) => sum + item.price * item.quantity, 0)
    : 0;
  const invoiceDeliveryFee = invoiceOrder
    ? Math.max(0, invoiceOrder.total - invoiceItemsSum)
    : 0;
  const orderItemsSum = orderDetails
    ? orderDetails.items.reduce((sum, item) => sum + item.price * item.quantity, 0)
    : 0;
  const orderDeliveryFee = orderDetails ? Math.max(0, orderDetails.total - orderItemsSum) : 0;
  const orderItemsCount = orderDetails
    ? orderDetails.items.reduce((sum, item) => sum + item.quantity, 0)
    : 0;
  // Список оценивания: купленные товары с текущей оценкой (отзыв или только что
  // поставленные звёзды); с orderId - только позиции этого заказа
  const orderProductIds = orderDetails
    ? new Set(orderDetails.items.map((item) => item.productId))
    : null;
  const reviewProducts = [
    ...(reviewsData?.pending ?? []).map((product) => ({
      id: product.id,
      name: product.name,
      image: product.image,
      rating: ratedNow[product.id] ?? 0,
    })),
    ...(reviewsData?.reviews ?? []).map((review) => ({
      id: review.product.id,
      name: review.product.name,
      image: review.product.image,
      rating: ratedNow[review.product.id] ?? review.rating,
    })),
  ].filter((product) => !orderProductIds || orderProductIds.has(product.id));
  // Оплачено/остаток для сводки оплаты (paidAmount считает сервис orders)
  const orderPaid = orderDetails ? (orderDetails.paidAmount ?? 0) : 0;
  const orderRemaining = orderDetails ? Math.max(0, orderDetails.total - orderPaid) : 0;
  const orderPayments = orderDetails?.payments ?? [];
  // Обязательность полей формы адреса зависит от способа получения
  const isPost = addressMethod === "carrier" && addressCarrier === "post";
  const needsPhone =
    addressMethod === "pickup" ||
    (addressMethod === "carrier" &&
      (addressCarrier === "yandex" || addressCarrier === "ozon"));
  // Смена способа получения: данные ПВЗ старой службы к новой не относятся;
  // набранный вручную адрес не трогаем, заполненный виджетом - очищаем
  const handleMethodChange = (value: string) => {
    setAddressFieldErrors({});
    setAddressError(null);
    if (value === "pickup") {
      setAddressMethod("pickup");
      setAddressCarrier("");
    } else {
      setAddressMethod("carrier");
      setAddressCarrier(value as "post" | "yandex" | "ozon");
    }
    if (addressPointId) {
      setAddressPointId("");
      setAddressText("");
      setAddressRegion("");
      setAddressCity("");
      setAddressApartment("");
      setAddressPostalCode("");
    }
    setAddressDeliveryInfo(""); // срок старой службы к новой не относится
    setAddressMapOpen(false);
  };
  // Варианты области: рекомендуемая (уже в поле) - первым, без дублей
  const regionChoices = [
    ...new Set([addressRegion.trim(), ...addressRegionOptions].filter(Boolean)),
  ];
  // Товар формы отзыва: берём из списка «можно оценить»
  const reviewProduct =
    reviewsData?.pending.find((item) => item.id === productId) ?? null;
  // Поле города с подсказками (в самовывозе и в доставке стоит в разных местах)
  const cityField = (
    <FormField label="Город" htmlFor="address-city" required error={addressFieldErrors.city}>
      <AddressSuggestInput
        id="address-city"
        value={addressCity}
        onChange={(value) => {
          setAddressCity(value);
          clearAddressFieldError("city");
        }}
        onPick={(suggestion) => {
          // В поле города - только населённый пункт, без региона и страны
          const city = cityFromSuggestion(suggestion);
          if (!city) return;
          setAddressCity(city);
          clearAddressFieldError("city");
          // Область и индекс добираются геокодером по выбранному городу
          void lookupAddress(city);
        }}
        onBlur={() => {
          // Область и индекс добираются геокодером по введённому городу
          if (addressCity.trim().length >= 3 && !addressRegion) {
            void lookupAddress(addressCity);
          }
        }}
        placeholder="Начните вводить"
        maxLength={120}
        kind="city"
        clearLabel="Очистить город"
        className={ADDRESS_INPUT_CLASS}
      />
    </FormField>
  );

  return (
    <div className="shop-container pb-10 pt-3 sm:pt-4">
            {/* Шапка аккаунта как в референсе: серая полоса, приветствие и лента */}
      {view === "overview" ? (
      <>
      <div className="-mx-4 -mt-3 mb-6 bg-[#F5F5F5] px-4 pb-7 pt-10 text-center sm:-mx-6 sm:-mt-4 sm:px-6 dark:bg-neutral-900">
        <h1 className={PAGE_TITLE_CLASS}>
          Здравствуйте, {session.user.name || "покупатель"}
        </h1>
        {memberSince ? (
          <span className="mt-2 inline-block bg-[#CC0000] px-5 py-1 text-sm font-bold text-white [clip-path:polygon(4%_0,96%_0,100%_50%,96%_100%,4%_100%,0_50%)]">
            Аккаунт с {memberSince}
          </span>
        ) : null}
      </div>
        {/* Быстрые переходы первого экрана (как строки-ссылки в референсе) */}
      </>
      ) : (
        <div className="mb-4">
          <nav
            className="flex items-center gap-1.5 text-base text-gray-500 print:hidden"
            aria-label="Хлебные крошки"
          >
            <button
              type="button"
              onClick={() => onNavigate?.("overview")}
              className="transition-colors hover:text-[#CC0000]"
            >
              Аккаунт
            </button>
            <span aria-hidden="true">/</span>
            {view === "reviews" || view === "review" ? (
              <>
                {view === "review" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate?.("reviews")}
                      className="transition-colors hover:text-[#CC0000]"
                    >
                      Отзывы
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-gray-900">Новый отзыв</span>
                  </>
                ) : (
                  <span className="font-semibold text-gray-900">Отзывы</span>
                )}
              </>
            ) : view === "addresses" || view === "about" || view === "address-form" ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate?.("settings")}
                  className="transition-colors hover:text-[#CC0000]"
                >
                  Настройки
                </button>
                <span aria-hidden="true">/</span>
                {view === "address-form" ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate?.("addresses")}
                      className="transition-colors hover:text-[#CC0000]"
                    >
                      Адреса
                    </button>
                    <span aria-hidden="true">/</span>
                    <span className="font-semibold text-gray-900">
                      {addressEditing ? "Изменить адрес" : "Новый адрес"}
                    </span>
                  </>
                ) : (
                  <span className="font-semibold text-gray-900">
                    {view === "addresses" ? "Адреса" : "Обо мне"}
                  </span>
                )}
              </>
            ) : view === "orders" ? (
              <span className="font-semibold text-gray-900">История покупок</span>
            ) : view === "order" ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate?.("orders")}
                  className="transition-colors hover:text-[#CC0000]"
                >
                  История покупок
                </button>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-gray-900">Заказ</span>
              </>
            ) : view === "invoices" ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate?.("orders")}
                  className="transition-colors hover:text-[#CC0000]"
                >
                  История покупок
                </button>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-gray-900">Инвойсы</span>
              </>
            ) : view === "invoice" ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate?.("orders")}
                  className="transition-colors hover:text-[#CC0000]"
                >
                  История покупок
                </button>
                <span aria-hidden="true">/</span>
                <a
                  href="/?account=invoices"
                  className="transition-colors hover:text-[#CC0000]"
                >
                  Инвойсы
                </a>
                <span aria-hidden="true">/</span>
                <span className="font-semibold text-gray-900">Инвойс</span>
              </>
            ) : (
              <span className="font-semibold text-gray-900">Настройки</span>
            )}
          </nav>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
            <h1 className={PAGE_TITLE_CLASS}>
              {view === "addresses"
                ? "Адреса"
                : view === "about"
                  ? "Обо мне"
                  : view === "address-form"
                    ? addressEditing
                      ? "Изменить адрес"
                      : "Новый адрес"
                    : view === "reviews"
                      ? "Отзывы"
                      : view === "review"
                        ? "Новый отзыв"
                        : view === "orders"
                          ? "История покупок"
                          : view === "order"
                            ? "Детали заказа"
                            : view === "invoices"
                              ? "Инвойсы"
                              : view === "invoice"
                                ? invoiceDetails
                                  ? `Инвойс ${invoiceDetails.sequence} из ${invoiceOrder?.payments.length ?? 1}`
                                  : "Инвойс"
                                : "Настройки"}
            </h1>
            {view === "addresses" ? (
              <button
                type="button"
                onClick={() => {
                  setAddressError(null);
                  openAddressForm();
                  onNavigate?.("address-form");
                }}
                className="rounded-full bg-[#CC0000] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
              >
                Добавить адрес
              </button>
            ) : null}
            {view === "invoice" && invoiceDetails ? (
              <button
                type="button"
                onClick={() => window.print()}
                className="rounded-full border border-gray-400 px-5 py-2 text-sm font-bold text-gray-900 transition-colors hover:border-[#CC0000] hover:text-[#CC0000] print:hidden"
              >
                Печать инвойса
              </button>
            ) : null}
          </div>
        </div>
      )}

      <div className="mt-5 grid items-start gap-4 lg:grid-cols-2">
        {/* Настройки: компактные строки, формы открываются в диалогах */}
{view === "settings" ? (
  <div className="lg:col-span-2">
    <div className="grid gap-4 sm:grid-cols-2">
      <SettingsRow
        icon={<Home className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Адреса"
        description={
          addressesError
            ? "Не удалось загрузить адреса"
            : addresses === null
              ? "Загружаем…"
              : (addresses.find((address) => address.isDefault)?.text ??
                addresses[0]?.text ??
                "Сохранённых адресов пока нет")
        }
        actionLabel="Все адреса"
        onAction={() => onNavigate?.("addresses")}
      />
      <SettingsRow
        icon={<UserRound className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Обо мне"
        description="Имя и email аккаунта"
        actionLabel="Изменить"
        onAction={() => onNavigate?.("about")}
      />
      <SettingsRow
        icon={<ShieldCheck className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Вход и безопасность"
        description="Пароль, двухфакторная защита и устройства, где выполнен вход."
        actionLabel="Изменить"
        onAction={() => openSettingsDialog("security")}
        dashed
      />
      <SettingsRow
        icon={<Link2 className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Связанные аккаунты"
        description="Управление привязанными аккаунтами."
        actionLabel="Скоро"
      />
      <SettingsRow
        icon={<Heart className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Предпочтения"
        description="Уведомления и интересы."
        actionLabel="Скоро"
      />
    </div>
  </div>
) : null}

    {/* Обо мне: имя */}
    <Dialog
      open={settingsDialog === "about"}
      onOpenChange={(open) => setSettingsDialog(open ? "about" : null)}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Обо мне</DialogTitle>
          <DialogDescription>{session.user.email}</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void saveName(event)} className="space-y-2">
          <Label htmlFor="profile-name">Имя</Label>
          <Input
            id="profile-name"
            value={profileName}
            onChange={(event) => setProfileName(event.target.value)}
            maxLength={80}
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={profileBusy}
            className="rounded-full"
          >
            Сохранить имя
          </Button>
        </form>
        {profileMessage ? (
          <p role="status" className="text-sm font-semibold text-emerald-700">
            {profileMessage}
          </p>
        ) : null}
        {profileError ? (
          <p role="alert" className="text-sm font-semibold text-[#A80000]">
            {profileError}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>

    {/* Вход и безопасность: пароль и завершение сеансов */}
    <Dialog
      open={settingsDialog === "security"}
      onOpenChange={(open) => setSettingsDialog(open ? "security" : null)}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Вход и безопасность</DialogTitle>
          <DialogDescription>
            Смена пароля и завершение сеансов на других устройствах.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void changePassword(event)} className="space-y-2">
          <Input
            type="password"
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            placeholder="Текущий пароль"
            autoComplete="current-password"
            aria-label="Текущий пароль"
          />
          <Input
            type="password"
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            placeholder="Новый пароль (от 10 символов)"
            autoComplete="new-password"
            aria-label="Новый пароль"
          />
          <Input
            type="password"
            value={repeatPassword}
            onChange={(event) => setRepeatPassword(event.target.value)}
            placeholder="Повторите новый пароль"
            autoComplete="new-password"
            aria-label="Повторите новый пароль"
          />
          <Button type="submit" variant="outline" size="sm" disabled={profileBusy} className="rounded-full">
            Сменить пароль
          </Button>
        </form>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={profileBusy}
          onClick={() => void revokeOtherSessions()}
          className="w-fit rounded-full text-sm text-gray-500 hover:text-[#CC0000]"
        >
          Выйти на всех других устройствах
        </Button>
        {profileMessage ? (
          <p role="status" className="text-sm font-semibold text-emerald-700">
            {profileMessage}
          </p>
        ) : null}
        {profileError ? (
          <p role="alert" className="text-sm font-semibold text-[#A80000]">
            {profileError}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>

    {/* Телефон профиля */}
    <Dialog
      open={settingsDialog === "phone"}
      onOpenChange={(open) => setSettingsDialog(open ? "phone" : null)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Телефон</DialogTitle>
          <DialogDescription>Номер для связи и оформления заказа.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void savePhone(event)} className="space-y-2">
          <Label htmlFor="profile-phone">Телефон</Label>
          <Input
            id="profile-phone"
            type="tel"
            value={profilePhone}
            onChange={(event) => setProfilePhone(formatPhoneInput(event.target.value))}
            placeholder="+7 (999) 123-45-67"
            maxLength={18}
            autoComplete="tel"
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={profileBusy}
            className="rounded-full"
          >
            Сохранить телефон
          </Button>
        </form>
        {profileMessage ? (
          <p role="status" className="text-sm font-semibold text-emerald-700">
            {profileMessage}
          </p>
        ) : null}
        {profileError ? (
          <p role="alert" className="text-sm font-semibold text-[#A80000]">
            {profileError}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>

    {/* Email: смена с подтверждением по письму */}
    <Dialog
      open={settingsDialog === "email"}
      onOpenChange={(open) => setSettingsDialog(open ? "email" : null)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Email</DialogTitle>
          <DialogDescription>
            Текущий: {session.user.email}. Новый адрес нужно подтвердить по ссылке из письма.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void changeEmail(event)} className="space-y-2">
          <Label htmlFor="profile-email">Новый email</Label>
          <Input
            id="profile-email"
            type="email"
            value={profileEmail}
            onChange={(event) => setProfileEmail(event.target.value)}
            autoComplete="email"
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={profileBusy}
            className="rounded-full"
          >
            Отправить подтверждение
          </Button>
        </form>
        {profileMessage ? (
          <p role="status" className="text-sm font-semibold text-emerald-700">
            {profileMessage}
          </p>
        ) : null}
        {profileError ? (
          <p role="alert" className="text-sm font-semibold text-[#A80000]">
            {profileError}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>

    {/* День рождения */}
    <Dialog
      open={settingsDialog === "birthday"}
      onOpenChange={(open) => setSettingsDialog(open ? "birthday" : null)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>День рождения</DialogTitle>
          <DialogDescription>Подарки и скидки к празднику.</DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void saveBirthday(event)} className="space-y-2">
          <Label htmlFor="profile-birthday">Дата</Label>
          <Input
            id="profile-birthday"
            type="date"
            value={profileBirthday}
            onChange={(event) => setProfileBirthday(event.target.value)}
            max={new Date().toISOString().slice(0, 10)}
          />
          <Button
            type="submit"
            variant="outline"
            size="sm"
            disabled={profileBusy}
            className="rounded-full"
          >
            Сохранить
          </Button>
        </form>
        {profileMessage ? (
          <p role="status" className="text-sm font-semibold text-emerald-700">
            {profileMessage}
          </p>
        ) : null}
        {profileError ? (
          <p role="alert" className="text-sm font-semibold text-[#A80000]">
            {profileError}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>

    {/* Телеграм: привязка через бота и уведомления о заказах */}
    <Dialog
      open={settingsDialog === "telegram"}
      onOpenChange={(open) => setSettingsDialog(open ? "telegram" : null)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Телеграм</DialogTitle>
          <DialogDescription>
            Уведомления о заказах приходят от нашего бота.
          </DialogDescription>
        </DialogHeader>
        {telegram?.linked ? (
          <div className="space-y-4">
            <p className="text-sm text-gray-600">
              Подключён{telegram.username ? `: @${telegram.username}` : ""}
            </p>
            <label className="flex items-center justify-between gap-3 text-sm font-semibold text-gray-900">
              Уведомления о заказах
              <Switch
                checked={telegram.notifications}
                disabled={telegramBusy}
                onCheckedChange={(checked) => void toggleTelegramNotifications(checked)}
                aria-label="Уведомления о заказах в Телеграм"
              />
            </label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={telegramBusy}
              onClick={() => void unlinkTelegram()}
              className="w-fit rounded-full text-sm text-gray-500 hover:text-[#CC0000]"
            >
              Отвязать Телеграм
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <Button
              type="button"
              disabled={telegramBusy}
              onClick={() => void connectTelegram()}
              className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Подключить Телеграм
            </Button>
            {telegramUrl ? (
              <p className="text-sm text-gray-600">
                Открылся бот: нажмите «Start», затем «Проверить». Если бот не открылся —{" "}
                <a
                  href={telegramUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#CC0000] underline underline-offset-2"
                >
                  ссылка на подключение
                </a>
                .
              </p>
            ) : (
              <p className="text-sm text-gray-500">Ссылка для привязки действует 15 минут.</p>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={telegramBusy}
              onClick={() => void checkTelegram()}
              className="rounded-full"
            >
              Проверить
            </Button>
          </div>
        )}
        {telegramMessage ? (
          <p role="status" className="text-sm font-semibold text-emerald-700">
            {telegramMessage}
          </p>
        ) : null}
        {telegramError ? (
          <p role="alert" className="text-sm font-semibold text-[#A80000]">
            {telegramError}
          </p>
        ) : null}
      </DialogContent>
    </Dialog>

    {/* Изменение доставки: самовывоз или адрес/ТК из сохранённых */}
    <Dialog open={deliveryOpen} onOpenChange={setDeliveryOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Изменить доставку</DialogTitle>
          <DialogDescription>Заказ {orderDetails?.number}</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex items-center gap-3 rounded-md border border-gray-200 px-4 py-3 text-sm font-semibold text-gray-900">
            <input
              type="radio"
              name="delivery-mode"
              checked={deliveryMode === "pickup"}
              onChange={() => setDeliveryMode("pickup")}
            />
            <DeliveryLogo kind="pickup" className="size-5" />
            Самовывоз
          </label>

          <div
            className={`rounded-md border px-4 py-3 ${
              deliveryMode === "address" ? "border-[#CC0000]" : "border-gray-200"
            }`}
          >
            <label className="flex items-center gap-3 text-sm font-semibold text-gray-900">
              <input
                type="radio"
                name="delivery-mode"
                checked={deliveryMode === "address"}
                onChange={() => setDeliveryMode("address")}
              />
              Доставка по адресу (ТК)
            </label>
            {deliveryMode === "address" ? (
              <div className="mt-3 space-y-2">
                {(addresses ?? []).length === 0 ? (
                  <p className="text-sm text-gray-500">Сохранённых адресов нет.</p>
                ) : (
                  <ul className="space-y-2">
                    {(addresses ?? []).map((address) => (
                      <li key={address.id}>
                        <label className="flex items-start gap-2 text-sm">
                          <input
                            type="radio"
                            name="delivery-address"
                            className="mt-1"
                            checked={deliveryAddressId === address.id}
                            onChange={() => setDeliveryAddressId(address.id)}
                          />
                          <span>
                            <span className="block font-semibold text-gray-900">
                              {address.label || "Адрес"}
                            </span>
                            <span className="block text-gray-600">{address.text}</span>
                            {address.carrier ? (
                              <span className="flex items-center gap-1.5 text-xs text-gray-500">
                                {isCarrierLogoKind(address.carrier) ? (
                                  <DeliveryLogo kind={address.carrier} className="size-4" />
                                ) : null}
                                {CARRIER_LABELS[address.carrier] ?? address.carrier}
                              </span>
                            ) : null}
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDeliveryOpen(false);
                    onNavigate?.("address-form");
                  }}
                  className="text-sm font-semibold text-[#CC0000] underline underline-offset-2"
                >
                  Добавить новый адрес
                </button>
              </div>
            ) : null}
          </div>

          {deliveryError ? (
            <p role="alert" className="text-sm font-semibold text-[#A80000]">
              {deliveryError}
            </p>
          ) : null}
          <Button
            type="button"
            disabled={deliveryBusy}
            onClick={() => void saveDelivery()}
            className="rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            Сохранить доставку
          </Button>
        </div>
      </DialogContent>
    </Dialog>

    {/* Обо мне: строки как в референсе */}
{view === "about" ? (
  <div className="lg:col-span-2">
    <div className="grid gap-4 sm:grid-cols-2">
      <SettingsRow
        icon={<UserRound className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Имя"
        description={session.user.name || "Не указано"}
        actionLabel="Изменить"
        onAction={() => openSettingsDialog("about")}
      />
      <SettingsRow
        icon={<Mail className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Email"
        description={`${session.user.email}${
          session.user.emailVerified ? " · подтверждён" : " · не подтверждён"
        }`}
        actionLabel="Изменить"
        onAction={() => openSettingsDialog("email")}
      />
      <SettingsRow
        icon={<Smartphone className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Телефон"
        description={session.user.phone ? formatPhone(session.user.phone) : "Не указан"}
        actionLabel={session.user.phone ? "Изменить" : "Добавить"}
        onAction={() => openSettingsDialog("phone")}
      />
      <SettingsRow
        icon={<Cake className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="День рождения"
        description={
          session.user.birthday
            ? formatBirthday(session.user.birthday)
            : "Подарки и скидки к празднику."
        }
        actionLabel={session.user.birthday ? "Изменить" : "Добавить"}
        onAction={() => openSettingsDialog("birthday")}
      />
      <SettingsRow
        icon={<Send className="size-10 shrink-0 text-[#CC0000]" aria-hidden="true" />}
        title="Телеграм"
        description={
          telegram === null
            ? "Уведомления о заказах через бота."
            : telegram.linked
              ? `${telegram.username ? `@${telegram.username} · ` : ""}уведомления ${
                  telegram.notifications ? "включены" : "выключены"
                }`
              : "Не подключён."
        }
        actionLabel={telegram?.linked ? "Изменить" : "Подключить"}
        onAction={() => openSettingsDialog("telegram")}
      />
    </div>
  </div>
) : null}
        {/* Списки */}
{view === "overview" ? (
          <>
        <h2 className="mt-2 text-lg font-bold text-gray-900 lg:col-span-2">История покупок</h2>
        <section className={card} aria-label="История покупок">
          <button
            type="button"
            onClick={() => onNavigate?.("orders")}
            className="flex w-full items-center gap-3 text-left"
          >
            <ShoppingBag className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-gray-900">Мои заказы</span>
              <span className="block text-sm text-gray-500">
                {ordersError
                  ? "История заказов временно недоступна"
                  : orders === null
                    ? "Загружаем…"
                    : orders.length === 0
                      ? "Заказов пока нет"
                      : `Заказов: ${orders.length} · поиск и фильтры`}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-gray-400" aria-hidden="true" />
          </button>
        </section>
          </>
) : null}
      {view === "overview" ? (
        <div className="self-stretch">
          <button
            type="button"
            onClick={() => onNavigate?.("reviews")}
            className="flex h-full w-full items-center gap-3 rounded-md border border-gray-200 bg-white px-5 py-4 text-left transition-shadow hover:shadow-sm"
          >
            <Star className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-base font-bold text-gray-900">Оценить</span>
              <span className="block text-sm text-gray-500">Отзывы и оценки покупок</span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-gray-400" aria-hidden="true" />
          </button>
        </div>
      ) : null}
{view === "overview" ? (
          <>
        {/* «Продолжить покупки»: миниатюры и +N, как в референсе */}
        <section className={card} aria-label="Продолжить покупки">
          <h2 className="text-base font-bold text-gray-900">Продолжить покупки</h2>
          {recentProducts.length === 0 ? (
            <p className="mt-2 text-sm text-gray-400">
              Здесь появятся товары, которые вы недавно смотрели.
            </p>
          ) : (
            <div className="thin-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto pb-1">
              {recentProducts.slice(0, 6).map((product) => (
                <a
                  key={product.id}
                  href={`/?product=${product.id}`}
                  aria-label={product.name}
                  className="block h-16 w-12 shrink-0 transition-opacity hover:opacity-80"
                >
                  <Image
                    src={product.image}
                    alt=""
                    width={48}
                    height={64}
                    unoptimized
                    className="size-full object-contain"
                  />
                </a>
              ))}
              {recentProducts.length > 6 ? (
                <a
                  href="/?favorites=1"
                  className="flex h-16 w-12 shrink-0 items-center justify-center rounded-md bg-[#F5F5F5] text-sm font-semibold text-gray-500 transition-colors hover:bg-gray-200"
                  aria-label="Ещё просмотренные товары"
                >
                  +{recentProducts.length - 6}
                </a>
              ) : null}
            </div>
          )}
        </section>

        {/* «Избранное» - отдельная кликабельная карточка с переходом */}
        <a
          href="/?favorites=1"
          className={`${card} flex items-center gap-3 transition-shadow hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40`}
        >
          <Heart className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-base font-bold text-gray-900">Избранное</span>
            <span className="block text-sm text-gray-500">Смотреть и управлять списком.</span>
          </span>
        </a>
          </>
) : null}

        {/* Заказы */}

        {/* Адреса: экран со списком карточек как в референсе */}
{view === "addresses" ? (
  <>
    <section className="lg:col-span-2" aria-label="Адреса доставки">
      {addressesError ? (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-gray-300 px-5 py-8 text-base text-gray-500">
          Не удалось загрузить адреса.
          <button
            type="button"
            onClick={loadAddresses}
            className="font-semibold text-[#CC0000] underline underline-offset-2"
          >
            Повторить
          </button>
        </div>
      ) : addresses === null ? (
        <p className="text-base text-gray-400">Загружаем…</p>
      ) : addresses.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-gray-300 py-16 text-center">
          <MapPin className="size-12 text-gray-300" aria-hidden="true" />
          <p className="text-lg font-bold text-gray-900">Адресов пока нет</p>
          <p className="max-w-sm text-base text-gray-500">
            Добавьте адрес доставки или ПВЗ, чтобы он подставлялся при оформлении заказа.
          </p>
          <button
            type="button"
            onClick={() => {
              openAddressForm();
              onNavigate?.("address-form");
            }}
            className="rounded-full bg-[#CC0000] px-5 py-2.5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
          >
            Добавить адрес
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {addresses.map((address) => (
            <AddressCard
              key={address.id}
              address={address}
              userName={session.user.name || "Покупатель"}
              onEdit={() => {
                openAddressForm(address);
                onNavigate?.("address-form", address.id);
              }}
              onMakeDefault={() => void makeDefault(address.id)}
              onRemove={() => setAddressToDelete(address)}
            />
          ))}
        </div>
      )}
    </section>



    {/* Подтверждение удаления адреса */}
    <AlertDialog
      open={addressToDelete !== null}
      onOpenChange={(open) => {
        if (!open) setAddressToDelete(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Удалить адрес?</AlertDialogTitle>
          <AlertDialogDescription>
            {addressToDelete?.text} будет удалён. Это действие нельзя отменить.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Отмена</AlertDialogCancel>
          <AlertDialogAction
            onClick={() => {
              if (addressToDelete) void removeAddress(addressToDelete.id);
              setAddressToDelete(null);
            }}
            className="bg-[#CC0000] text-white hover:bg-[#A80000]"
          >
            Удалить
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </>
) : null}

{view === "address-form" ? (
  <div className="lg:col-span-2">
    <form noValidate onSubmit={(event) => void saveAddress(event)} className="w-full space-y-8">
          {/* Способ получения: радио-карточки со сроками */}
          <section aria-label="Как получить заказ">
            <h2 className="text-lg font-bold text-gray-900">Как получить заказ</h2>
            <div
              role="radiogroup"
              aria-label="Способ получения"
              className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              {DELIVERY_OPTIONS.map((option) => {
                const selected =
                  option.value === "pickup"
                    ? addressMethod === "pickup"
                    : addressCarrier === option.value;
                return (
                  <label key={option.value} className="h-full cursor-pointer">
                    <input
                      type="radio"
                      name="address-method"
                      value={option.value}
                      checked={selected}
                      onChange={() => handleMethodChange(option.value)}
                      className="sr-only"
                    />
                    <div
                      className={`h-full rounded-xl border p-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-[#CC0000]/40 ${
                        selected
                          ? "border-[#CC0000] bg-[#FFF5F5]"
                          : "border-gray-300 bg-white hover:border-gray-400"
                      }`}
                    >
                      <span className="flex items-center gap-2 text-xl font-bold text-gray-900">
                        <DeliveryLogo kind={option.value} className="size-6" />
                        {option.title}
                      </span>
                      <span className="mt-1.5 block text-base leading-snug text-gray-600">
                        {US_RUSSIA_DELIVERY_SHORT_LABEL}: {US_TERM}
                        <span aria-hidden="true" className="my-1 block h-px bg-gray-300" />
                        {RUSSIA_DELIVERY_SHORT_LABEL}: {option.russiaTerm}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </section>

          {/* Получатель */}
          <section aria-label="Кто получает">
            <h2 className="text-lg font-bold text-gray-900">Кто получает</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <FormField
                label="Фамилия"
                htmlFor="address-surname"
                required={isPost}
                error={addressFieldErrors.surname}
              >
                <Input
                  id="address-surname"
                  value={addressSurname}
                  onChange={(event) => {
                    setAddressSurname(event.target.value);
                    clearAddressFieldError("surname");
                  }}
                  placeholder=" "
                  maxLength={60}
                  autoComplete="family-name"
                  className={ADDRESS_INPUT_CLASS}
                />
              </FormField>
              <FormField
                label="Имя"
                htmlFor="address-name"
                required={isPost}
                error={addressFieldErrors.name}
              >
                <Input
                  id="address-name"
                  value={addressName}
                  onChange={(event) => {
                    setAddressName(event.target.value);
                    clearAddressFieldError("name");
                  }}
                  placeholder=" "
                  maxLength={60}
                  autoComplete="given-name"
                  className={ADDRESS_INPUT_CLASS}
                />
              </FormField>
              <FormField
                label="Отчество (необязательно)"
                htmlFor="address-patronymic"
                error={addressFieldErrors.patronymic}
              >
                <Input
                  id="address-patronymic"
                  value={addressPatronymic}
                  onChange={(event) => {
                    setAddressPatronymic(event.target.value);
                    clearAddressFieldError("patronymic");
                  }}
                  placeholder=" "
                  maxLength={60}
                  autoComplete="additional-name"
                  className={ADDRESS_INPUT_CLASS}
                />
              </FormField>
            </div>
            <div className="mt-4">
              <FormField
                label="Телефон"
                htmlFor="address-phone"
                required={needsPhone}
                error={addressFieldErrors.phone}
              >
                <Input
                  id="address-phone"
                  type="tel"
                  value={addressPhone}
                  onChange={(event) => {
                    setAddressPhone(formatPhoneInput(event.target.value));
                    clearAddressFieldError("phone");
                  }}
                  placeholder="+7 (999) 123-45-67"
                  maxLength={18}
                  autoComplete="tel"
                  required={needsPhone}
                  className={ADDRESS_INPUT_CLASS}
                />
              </FormField>
            </div>
          </section>

          {/* Адрес: пункт самовывоза или доставка ТК */}
          <section aria-label={addressMethod === "pickup" ? "Пункт самовывоза" : "Куда доставить"}>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-lg font-bold text-gray-900">
                {addressMethod === "pickup" ? "Пункт самовывоза" : "Куда доставить"}
              </h2>
              {addressMethod === "carrier" && addressCarrier ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAddressMapOpen(true)}
                  className="h-10 shrink-0 rounded-full"
                >
                  <MapIcon aria-hidden="true" />
                  На карте
                </Button>
              ) : null}
            </div>
            <div className="mt-3 space-y-4">
              {addressMethod === "pickup" ? (
                <>
                  <div className="sm:max-w-md">
                    <FormField label="Город" htmlFor="address-city" required>
                      <Input
                        id="address-city"
                        value={PICKUP_CITY}
                        readOnly
                        placeholder=" "
                        className={ADDRESS_INPUT_CLASS}
                      />
                    </FormField>
                  </div>
                  {/* Пункт самовывоза пока захардкожен: каталога точек на сайте нет */}
                  <div className="flex items-end gap-3 rounded-xl border border-dashed border-gray-400 p-3">
                    <div className="min-w-0 flex-1">
                      <FormField label="Адрес пункта" htmlFor="address-text" required>
                        <Input
                          id="address-text"
                          value={PICKUP_ADDRESS}
                          readOnly
                          placeholder=" "
                          className={ADDRESS_INPUT_CLASS}
                        />
                      </FormField>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled
                      title="Смена пункта самовывоза пока недоступна"
                      className="h-11 shrink-0 rounded-full"
                    >
                      Сменить
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <FormField
                      label="Индекс"
                      htmlFor="address-postal"
                      required={isPost}
                      error={addressFieldErrors.postalCode}
                    >
                      <ClearableInput
                        id="address-postal"
                        inputMode="numeric"
                        value={addressPostalCode}
                        onChange={(event) => {
                          setAddressPostalCode(event.target.value);
                          clearAddressFieldError("postalCode");
                        }}
                        onClear={() => {
                          setAddressPostalCode("");
                          clearAddressFieldError("postalCode");
                        }}
                        clearLabel="Очистить индекс"
                        placeholder="заполнится сам"
                        maxLength={6}
                        required={isPost}
                        className={ADDRESS_INPUT_CLASS}
                      />
                    </FormField>
                    {cityField}
                    <div className="relative">
                      <FormField label="Регион" htmlFor="address-region">
                        <ClearableInput
                          id="address-region"
                          value={addressRegion}
                          onChange={(event) => {
                            setAddressRegion(event.target.value);
                            setAddressRegionOptions([]);
                          }}
                          onClear={() => {
                            setAddressRegion("");
                            setAddressRegionOptions([]);
                          }}
                          clearLabel="Очистить регион"
                          onFocus={() => setAddressRegionFocused(true)}
                          onBlur={() => setAddressRegionFocused(false)}
                          placeholder="заполнится по городу"
                          maxLength={120}
                          autoComplete="off"
                          className={ADDRESS_INPUT_CLASS}
                        />
                      </FormField>
                      {addressRegionFocused && regionChoices.length > 1 ? (
                        <ul
                          role="listbox"
                          aria-label="Варианты региона"
                          className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border border-gray-200 bg-white py-1 shadow-lg"
                          onMouseDown={(event) => event.preventDefault()} // клик не уводит фокус с поля
                        >
                          {regionChoices.map((region, index) => (
                            <li key={region}>
                              <button
                                type="button"
                                role="option"
                                aria-selected={index === 0}
                                onClick={() => {
                                  setAddressRegion(region);
                                  setAddressRegionOptions([]);
                                }}
                                className={`block w-full truncate px-3 py-2 text-left text-sm text-gray-800 hover:bg-gray-100 ${
                                  index === 0 ? "bg-gray-50 font-semibold" : "bg-white"
                                }`}
                              >
                                {region}
                                {index === 0 ? (
                                  <span className="ml-1.5 text-xs font-normal text-[#CC0000]">
                                    рекомендуем
                                  </span>
                                ) : null}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div className={isPost ? "sm:col-span-2" : "sm:col-span-3"}>
                      <FormField label="Улица и дом" htmlFor="address-text" required error={addressFieldErrors.street}>
                        <AddressSuggestInput
                          id="address-text"
                          value={addressText}
                          onChange={(value) => {
                            setAddressText(value);
                            clearAddressFieldError("street");
                          }}
                          onPick={(suggestion) => {
                            clearAddressFieldError("street");
                            // Строка саджеста может начинаться с региона: в поле улицы - улица
                            const parsed = splitCityAddress(suggestion);
                            setAddressText(parsed.address || suggestion);
                            if (parsed.city && !addressCity.trim()) setAddressCity(parsed.city);
                            if (parsed.region && !addressRegion) setAddressRegion(parsed.region);
                            // Область, город и индекс уточняются геокодером по полной строке
                            void lookupAddress(suggestion, parsed.city || addressCity);
                          }}
                          onBlur={() => {
                            if (addressText.trim().length >= 3 && !addressRegion) {
                              void lookupAddress(addressText, addressCity);
                            }
                          }}
                          placeholder="Выберите из подсказок"
                          maxLength={300}
                          required
                          clearLabel="Очистить улицу и дом"
                          className={ADDRESS_INPUT_CLASS}
                        />
                      </FormField>
                    </div>
                    {isPost ? (
                      <FormField label="Квартира" htmlFor="address-apartment">
                        <ClearableInput
                          id="address-apartment"
                          value={addressApartment}
                          onChange={(event) => setAddressApartment(event.target.value)}
                          onClear={() => setAddressApartment("")}
                          clearLabel="Очистить квартиру"
                          placeholder=" "
                          maxLength={60}
                          className={ADDRESS_INPUT_CLASS}
                        />
                      </FormField>
                    ) : null}
                  </div>

                  {addressDeliveryInfo ? (
                    <p className="text-sm text-gray-600">
                      Предварительный срок: {RUSSIA_DELIVERY_SHORT_LABEL}: {addressDeliveryInfo}
                    </p>
                  ) : null}
                </>
              )}

              <hr className="border-gray-200" />

              <FormField label="Псевдоним для адреса (необязательно)" htmlFor="address-label">
                <ClearableInput
                  id="address-label"
                  value={addressLabel}
                  onChange={(event) => setAddressLabel(event.target.value)}
                  onClear={() => setAddressLabel("")}
                  clearLabel="Очистить псевдоним адреса"
                  placeholder="Дом, Работа"
                  maxLength={40}
                  className={ADDRESS_INPUT_CLASS}
                />
              </FormField>
            </div>
          </section>

          {addressError ? (
            <p role="alert" className="text-sm text-[#A80000]">
              {addressError}
            </p>
          ) : null}

          <label className="flex cursor-pointer items-center gap-2 text-base text-gray-600">
            <input
              type="checkbox"
              checked={addressIsDefault}
              onChange={(event) => setAddressIsDefault(event.target.checked)}
              className="size-4 accent-[#CC0000]"
            />
            Сделать основным адресом
          </label>

          <div className="flex flex-col-reverse gap-3 sm:max-w-md sm:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAddressEditing(null);
                onNavigate?.("addresses");
              }}
              className="h-12 flex-1 rounded-full"
            >
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={addressBusy}
              className="h-12 flex-[2] rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
            >
              Сохранить адрес
            </Button>
          </div>
        </form>

        {/* Карта выбранной ТК: отдельная модалка поверх формы. После выбора
            точки она закрывается, чтобы окно виджета не оставалось висеть. */}
        <Dialog open={addressMapOpen} onOpenChange={setAddressMapOpen}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
            <DialogHeader>
              <DialogTitle>Выберите адрес на карте</DialogTitle>
              <DialogDescription>
                Точка заполнит адрес, индекс и срок доставки.
              </DialogDescription>
            </DialogHeader>
            {addressCarrier === "yandex" ? (
              <YandexPvzWidget
                onSelect={(point) => {
                  const parsed = splitCityAddress(point.address);
                  setAddressRegion(parsed.region);
                  setAddressCity(parsed.city);
                  setAddressText(parsed.address || point.address);
                  setAddressApartment("");
                  setAddressPointId(point.id);
                  setAddressPointPicked(true);
                  // Всегда перезаписываем: срок относится к выбранной точке, а не к прошлой
                  setAddressDeliveryInfo(point.term);
                  setAddressMapOpen(false);
                  void lookupAddress(point.address, parsed.city);
                }}
              />
            ) : null}
            {addressCarrier === "post" ? (
              <PochtaPvzWidget
                widgetId={64270}
                onSelect={(point) => {
                  const parsed = splitCityAddress(point.address);
                  setAddressRegion(point.region || parsed.region);
                  setAddressCity(point.city || parsed.city);
                  setAddressText(parsed.address || point.address);
                  setAddressApartment(parsed.extra);
                  if (point.id) setAddressPointId(point.id);
                  setAddressPointPicked(true);
                  if (point.index) setAddressPostalCode(point.index);
                  setAddressDeliveryInfo(point.deliveryInfo);
                  setAddressMapOpen(false);
                }}
              />
            ) : null}
            {addressCarrier === "ozon" ? (
              <OzonPvzMap
                onSelect={(point) => {
                  setAddressRegion(point.region);
                  setAddressCity(point.city);
                  setAddressText(point.address);
                  setAddressApartment("");
                  setAddressMapOpen(false);
                }}
              />
            ) : null}
          </DialogContent>
        </Dialog>
  </div>
) : null}
      </div>
      {view === "reviews" ? (
  <div className="space-y-6 lg:col-span-2">
    {reviewsError ? (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-gray-300 px-5 py-8 text-base text-gray-500">
        Не удалось загрузить отзывы.
        <button
          type="button"
          onClick={loadReviews}
          className="font-semibold text-[#CC0000] underline underline-offset-2"
        >
          Повторить
        </button>
      </div>
    ) : reviewsData === null ? (
      <p className="text-base text-gray-400">Загружаем…</p>
    ) : (
      <>
        {/* Оценить покупки, как «Rate & review» в референсе */}
        <section aria-label="Товары для отзыва">
          <div className="flex items-start gap-3 bg-[#F7F7F7] px-5 py-4">
            <Star className="mt-0.5 size-5 shrink-0 fill-[#CC0000] text-[#CC0000]" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-gray-900">Ваш отзыв важен!</p>
              <p className="text-sm text-gray-600">Расскажите другим о недавних покупках.</p>
            </div>
          </div>
          {reviewProducts.length === 0 ? (
            <p className="mt-4 text-base text-gray-500">
              Все купленные товары уже оценены.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-gray-200">
              {reviewProducts.map((item) => (
                <li key={item.id} className="flex gap-5 py-7">
                  {/* Фото на всю высоту строки, крупнее как в референсе */}
                  <div className="relative w-28 shrink-0 self-stretch sm:w-32">
                    <Image
                      src={item.image}
                      alt=""
                      fill
                      sizes="128px"
                      unoptimized
                      className="object-cover object-center"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-lg text-gray-900">{item.name}</p>
                    <p
                      className={`mt-3 text-base ${item.rating > 0 ? "text-emerald-700" : "text-gray-600"}`}
                    >
                      {item.rating > 0 ? "Спасибо за оценку!" : "Оцените товар"}
                    </p>
                    {/* Звёзды: наведение подсвечивает оценку, клик сохраняет её без отзыва */}
                    <div className="mt-1 flex items-center gap-1.5">
                      {[1, 2, 3, 4, 5].map((value) => {
                        const shown =
                          hoveredStars?.productId === item.id
                            ? hoveredStars.rating
                            : item.rating;
                        const highlighted = value <= shown;
                        return (
                          <button
                            key={value}
                            type="button"
                            disabled={ratingBusy === item.id}
                            onMouseEnter={() =>
                              setHoveredStars({ productId: item.id, rating: value })
                            }
                            onMouseLeave={() => setHoveredStars(null)}
                            onFocus={() => setHoveredStars({ productId: item.id, rating: value })}
                            onBlur={() => setHoveredStars(null)}
                            onClick={() => void rateProduct(item.id, value)}
                            aria-label={`Оценить на ${value} из 5`}
                            className="rounded-sm p-0.5 transition-colors disabled:opacity-50"
                          >
                            <Star
                              className={`size-7 transition-colors ${
                                highlighted ? "fill-amber-400 text-amber-400" : "text-gray-400"
                              }`}
                              aria-hidden="true"
                            />
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate?.("review", item.id)}
                      className="mt-3 h-10 rounded-full bg-[#CC0000] px-5 text-sm font-bold text-white transition-colors hover:bg-[#A80000]"
                    >
                      Написать отзыв
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="Мои отзывы">
          <h2 className="text-lg font-bold text-gray-900">Мои отзывы</h2>
          {reviewsData.reviews.length === 0 ? (
            <p className="mt-2 text-base text-gray-500">Отзывов пока нет.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {reviewsData.reviews.map((review) => (
                <li
                  key={review.id}
                  className="rounded-xl border border-gray-200 bg-white p-5"
                >
                  <div className="flex gap-4">
                    {/* Минипостер товара, к которому написан отзыв */}
                    <div className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-[#F7F7F7] sm:size-20">
                      {review.product.image ? (
                        <Image
                          src={review.product.image}
                          alt=""
                          fill
                          sizes="80px"
                          unoptimized
                          className="object-cover object-center"
                        />
                      ) : (
                        <ImageOff
                          className="absolute left-1/2 top-1/2 size-5 -translate-x-1/2 -translate-y-1/2 text-gray-300"
                          aria-label="Нет фотографии"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StarsRow rating={review.rating} />
                        <span className="text-sm text-gray-500">
                          {new Date(review.createdAt).toLocaleDateString("ru-RU")}
                        </span>
                        <span className="text-sm font-semibold text-emerald-700">
                          Подтверждённая покупка
                        </span>
                      </div>
                      <p className="mt-2 text-sm text-gray-500">{review.product.name}</p>
                      {review.title ? (
                        <p className="mt-1 text-base font-bold text-gray-900">
                          {review.title}
                        </p>
                      ) : null}
                      <p className="mt-1 whitespace-pre-line text-base text-gray-700">
                        {review.text}
                      </p>
                      {review.photos.length > 0 ? (
                        <div className="mt-3 flex flex-wrap gap-2">
                          {review.photos.map((photo) => (
                            <Image
                              key={photo}
                              src={photo}
                              alt="Фото отзыва"
                              width={96}
                              height={96}
                              unoptimized
                              className="size-24 rounded-md border border-gray-200 object-cover"
                            />
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </>
    )}
  </div>
) : null}
      {view === "orders" ? (
        <div className="space-y-5 lg:col-span-2">
          {/* Поиск и фильтры, как на странице истории покупок Target */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-gray-200 bg-white p-4">
            <label className="relative min-w-0 flex-1">
              <span className="sr-only">Поиск по истории покупок</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-400"
                aria-hidden="true"
              />
              <input
                type="search"
                value={ordersQuery}
                onChange={(event) => {
                  setOrdersQuery(event.target.value);
                  setOrdersShown(5);
                }}
                placeholder="Поиск по номеру заказа или товару"
                className="h-10 w-full rounded-full border border-gray-300 bg-white pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#CC0000]/40"
              />
            </label>
            <select
              value={ordersPeriod}
              onChange={(event) => {
                setOrdersPeriod(event.target.value as "all" | "30" | "90" | "365");
                setOrdersShown(5);
              }}
              aria-label="Период покупки"
              className="h-10 rounded-full border border-gray-300 bg-white px-3 text-sm"
            >
              <option value="all">За всё время</option>
              <option value="30">30 дней</option>
              <option value="90">3 месяца</option>
              <option value="365">Год</option>
            </select>
            <select
              value={ordersType}
              onChange={(event) => {
                setOrdersType(event.target.value as "all" | "delivery" | "pickup");
                setOrdersShown(5);
              }}
              aria-label="Тип получения"
              className="h-10 rounded-full border border-gray-300 bg-white px-3 text-sm"
            >
              <option value="all">Все заказы</option>
              <option value="delivery">Доставка</option>
              <option value="pickup">Самовывоз</option>
            </select>
          </div>

          {recentProducts.length > 0 ? (
            <section aria-label="Недавно смотрели">
              <h2 className="text-base font-bold text-gray-900">Недавно смотрели</h2>
              <div className="thin-scrollbar mt-2 flex items-center gap-1.5 overflow-x-auto pb-1">
                {recentProducts.slice(0, 8).map((product) => (
                  <a
                    key={product.id}
                    href={`/?product=${product.id}`}
                    aria-label={product.name}
                    className="block h-16 w-12 shrink-0 transition-opacity hover:opacity-80"
                  >
                    <Image
                      src={product.image}
                      alt=""
                      width={48}
                      height={64}
                      unoptimized
                      className="size-full object-contain"
                    />
                  </a>
                ))}
              </div>
            </section>
          ) : null}

          {ordersError ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-gray-300 px-5 py-8 text-base text-gray-500">
              Не удалось загрузить заказы.
              <button
                type="button"
                onClick={() => setOrdersKey((key) => key + 1)}
                className="font-semibold text-[#CC0000] underline underline-offset-2"
              >
                Повторить
              </button>
            </div>
          ) : orders === null ? (
            <p className="text-base text-gray-400">Загружаем…</p>
          ) : ordersList.length === 0 ? (
            <p className="text-base text-gray-500">
              {orders.length === 0
                ? "Заказов пока нет."
                : "По выбранным условиям ничего не нашлось."}
            </p>
          ) : (
            <>
              {/* Каждый заказ - отдельная карточка, как в референсе */}
              <div className="space-y-4">
                {ordersList.slice(0, ordersShown).map((order) => (
                  <a
                    key={order.id}
                    href={`/?account=order&order=${encodeURIComponent(order.id)}`}
                    className="block rounded-xl border border-gray-200 bg-white px-5 py-4 transition-shadow hover:shadow-sm"
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-2">
                      <span className="text-base font-bold text-gray-900">
                        {new Date(order.createdAt).toLocaleDateString("ru-RU", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </span>
                      <span className="text-sm text-gray-600 underline-offset-2">
                        Просмотр покупки
                      </span>
                    </span>
                    <span className="mt-0.5 block text-base font-semibold tabular-nums text-gray-900">
                      {formatPrice(order.total)}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-sm text-gray-500">
                      <span>№ {order.number}</span>
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#CC0000]/30 bg-[#FFF1F1] px-2.5 py-1 text-xs font-semibold text-[#A80000]">
                        {order.delivery === "pickup" ? (
                          <DeliveryLogo kind="pickup" className="size-4" />
                        ) : isCarrierLogoKind(order.carrier) ? (
                          <DeliveryLogo kind={order.carrier} className="size-4" />
                        ) : null}
                        {order.delivery === "pickup"
                          ? "Самовывоз"
                          : (CARRIER_LABELS[order.carrier] ?? "Доставка")}
                      </span>
                    </span>
                    <span className="mt-2 flex items-center gap-2 text-sm font-semibold text-gray-900">
                      {order.status === "cancelled" ? (
                        <XCircle className="size-4 shrink-0 text-[#CC0000]" aria-hidden="true" />
                      ) : (
                        <CheckCircle2
                          className="size-4 shrink-0 text-emerald-600"
                          aria-hidden="true"
                        />
                      )}
                      {orderStatusLabel(order.status)}
                    </span>
                    {order.items.length > 0 ? (
                      <span className="mt-2 flex items-center gap-1.5">
                        {order.items.slice(0, 6).map((item, index) =>
                          item.image ? (
                            <Image
                              key={index}
                              src={item.image}
                              alt=""
                              width={32}
                              height={40}
                              unoptimized
                              className="h-10 w-8 rounded border border-gray-200 bg-white object-contain"
                            />
                          ) : null,
                        )}
                        {order.items.length > 6 ? (
                          <span className="text-xs text-gray-500">
                            +{order.items.length - 6}
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </a>
                ))}
              </div>
              {ordersList.length > ordersShown ? (
                <button
                  type="button"
                  onClick={() => setOrdersShown((count) => count + 5)}
                  className="mx-auto block h-11 rounded-full border border-gray-300 px-6 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                >
                  Показать ещё заказы
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}
      {view === "order" ? (
        <div className="space-y-5 lg:col-span-2">
          {orders === null ? (
            <p className="text-base text-gray-400">Загружаем…</p>
          ) : orderDetails === null ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-gray-300 px-5 py-8 text-base text-gray-500">
              Заказ не найден.
              <a
                href="/?account=orders"
                className="font-semibold text-[#CC0000] underline underline-offset-2"
              >
                К истории покупок
              </a>
            </div>
          ) : (
            <>
              {/* Шапка заказа: номер, дата и статус одной строкой */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <p className="font-semibold text-gray-900">№ {orderDetails.number}</p>
                <span className="text-gray-300" aria-hidden="true">
                  ·
                </span>
                <p className="text-gray-500">
                  Оформлен{" "}
                  {new Date(orderDetails.createdAt).toLocaleString("ru-RU", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </p>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                    orderDetails.status === "cancelled"
                      ? "bg-red-50 text-[#A80000]"
                      : "bg-emerald-50 text-emerald-700"
                  }`}
                >
                  {orderStatusLabel(orderDetails.status)}
                  {orderDetails.status === "cancelled" && orderDetails.cancelledAt
                    ? ` · ${new Date(orderDetails.cancelledAt).toLocaleDateString("ru-RU")}`
                    : ""}
                </span>
              </div>

              {/* Быстрые действия, как в референсе */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <a
                  href={`/?account=reviews&order=${encodeURIComponent(orderDetails.id)}`}
                  className="rounded-lg bg-[#F7F7F7] px-4 py-3 transition-colors hover:bg-gray-100"
                >
                  <Star className="size-5 text-[#CC0000]" aria-hidden="true" />
                  <span className="mt-1 block text-sm font-bold text-gray-900">
                    Оценить покупки
                  </span>
                  <span className="block text-xs text-gray-500">Отзывы о купленных товарах</span>
                </a>
                <a
                  href="mailto:mail@zetashop.top"
                  className="rounded-lg bg-[#F7F7F7] px-4 py-3 transition-colors hover:bg-gray-100"
                >
                  <Mail className="size-5 text-[#CC0000]" aria-hidden="true" />
                  <span className="mt-1 block text-sm font-bold text-gray-900">Помощь</span>
                  <span className="block text-xs text-gray-500">Напишите нам</span>
                </a>
              </div>

              <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
                {/* Позиции и доставка заказа */}
                <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
                  <div className="grid gap-5 p-5 sm:grid-cols-[1fr_200px]">
                    {orderDetails.items.length > 0 ? (
                      <ul className="divide-y divide-gray-100">
                        {orderDetails.items.map((item, index) => (
                          <li key={index} className="py-3 first:pt-0 last:pb-0">
                            {/* Клик по позиции - карточка товара в боковой панели */}
                            <button
                              type="button"
                              onClick={() => setItemDetails(item)}
                              className="flex w-full items-center gap-3 text-left"
                            >
                              {item.image ? (
                                <Image
                                  src={item.image}
                                  alt=""
                                  width={56}
                                  height={56}
                                  unoptimized
                                  className="size-14 shrink-0 rounded-md border border-gray-200 bg-white object-contain"
                                />
                              ) : null}
                              <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold text-gray-900">
                                  {item.name}
                                </span>
                                <span className="block text-xs text-gray-500">
                                  {formatPrice(item.price)} за штуку
                                </span>
                                <span className="block text-xs text-gray-500">
                                  Кол-во: {item.quantity}
                                </span>
                              </span>
                              <ChevronRight
                                className="size-5 shrink-0 text-gray-400"
                                aria-hidden="true"
                              />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-gray-500">Позиции не сохранены.</p>
                    )}

                    <div className="border-t border-gray-100 pt-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                      <h3 className="flex items-center gap-2 text-sm font-bold text-gray-900">
                        {orderDetails.delivery === "pickup" ? (
                          <DeliveryLogo kind="pickup" className="size-5" />
                        ) : isCarrierLogoKind(orderDetails.carrier) ? (
                          <DeliveryLogo kind={orderDetails.carrier} className="size-5" />
                        ) : null}
                        {orderDetails.delivery === "pickup"
                          ? "Самовывоз"
                          : (CARRIER_LABELS[orderDetails.carrier] ?? "Доставка")}
                      </h3>
                      {orderDetails.customerName ? (
                        <p className="mt-1 text-sm text-gray-600">{orderDetails.customerName}</p>
                      ) : null}
                      {orderDetails.delivery === "pickup" ? (
                        <p className="mt-1 text-sm text-gray-600">Москва, ул. Кукольная, 7</p>
                      ) : orderDetails.address ? (
                        <div className="mt-1 space-y-0.5 text-sm text-gray-600">
                          {addressLines(orderDetails.address).map((line, index) => (
                            <p key={`${index}-${line}`}>{line}</p>
                          ))}
                        </div>
                      ) : (
                        <p className="text-sm text-gray-600">Адрес не указан</p>
                      )}
                      {orderDetails.phone ? (
                        <p className="text-sm text-gray-600">{formatPhone(orderDetails.phone)}</p>
                      ) : null}
                      {orderDetails.status !== "shipped" &&
                      orderDetails.status !== "cancelled" ? (
                        <button
                          type="button"
                          onClick={openDeliveryDialog}
                          className="mt-2 text-sm font-semibold text-[#CC0000] underline underline-offset-2"
                        >
                          Изменить доставку
                        </button>
                      ) : null}
                      {orderDetails.comment ? (
                        <p className="mt-2 text-sm text-gray-600">
                          Комментарий: {orderDetails.comment}
                        </p>
                      ) : null}
                      {/* Инвойсы этой доставки: строка как «View invoice» в референсе */}
                      {orderPayments.length > 0 ? (
                        <div className="mt-3 space-y-1.5">
                          {orderPayments.map((payment) => (
                            <a
                              key={payment.id}
                              href={`/?account=invoice&invoice=${encodeURIComponent(payment.id)}`}
                              className="flex w-full items-center gap-2 rounded-md bg-[#F7F7F7] px-3 py-2.5 text-sm font-semibold text-gray-800 transition-colors hover:bg-gray-100"
                            >
                              <ReceiptText
                                className="size-4 shrink-0 text-gray-500"
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1 truncate">
                                Инвойс
                                {orderPayments.length > 1 ? ` ${payment.sequence}` : ""}
                              </span>
                            </a>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </section>

                <aside className="space-y-4">
                  {/* Стоимость заказа */}
                  <div className="rounded-xl border border-gray-200 bg-white p-5">
                    <p className="flex items-center justify-between gap-3 text-lg font-bold text-gray-900">
                      <span className="tabular-nums">{formatPrice(orderDetails.total)}</span>
                      <CreditCard className="size-5 text-gray-500" aria-hidden="true" />
                    </p>
                    <dl className="mt-3 space-y-2 border-t border-gray-200 pt-3 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Товары ({orderItemsCount})</dt>
                        <dd className="font-semibold text-gray-900">
                          {formatPrice(orderItemsSum)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Доставка</dt>
                        <dd className="font-semibold text-gray-900">
                          {orderDeliveryFee > 0 ? formatPrice(orderDeliveryFee) : "Бесплатно"}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3 border-t border-gray-200 pt-2 text-base font-bold text-gray-900">
                        <dt>Итого</dt>
                        <dd className="tabular-nums">{formatPrice(orderDetails.total)}</dd>
                      </div>
                    </dl>
                  </div>

                  {/* Сводка оплаты: способ оплаты, оплачено/остаток и инвойсы */}
                  <div
                    className="rounded-xl border border-gray-200 bg-white p-5"
                    aria-label="Оплата"
                  >
                    <h2 className="text-base font-bold text-gray-900">Оплата</h2>
                    <p className="mt-3 flex items-center justify-between gap-3 text-sm">
                      <span className="flex items-center gap-2 text-gray-700">
                        <CreditCard className="size-4 text-gray-500" aria-hidden="true" />
                        {orderDetails.payment === "cash" ? "При получении" : "Картой онлайн"}
                      </span>
                      <span className="font-semibold tabular-nums text-gray-900">
                        {formatPrice(orderDetails.total)}
                      </span>
                    </p>
                    <dl className="mt-3 space-y-1.5 border-t border-gray-200 pt-3 text-sm">
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Оплачено</dt>
                        <dd className="font-semibold tabular-nums text-gray-900">
                          {formatPrice(orderPaid)}
                        </dd>
                      </div>
                      <div className="flex justify-between gap-3">
                        <dt className="text-gray-600">Остаток</dt>
                        <dd className="font-semibold tabular-nums text-gray-900">
                          {formatPrice(orderRemaining)}
                        </dd>
                      </div>
                    </dl>
                    <div className="mt-3 border-t border-dashed border-gray-300 pt-3">
                      <a
                        href="/?account=invoices"
                        className="block rounded-full border border-gray-300 px-4 py-2 text-center text-sm font-semibold text-gray-800 transition-colors hover:border-[#CC0000] hover:text-[#CC0000]"
                      >
                        Счета и инвойсы
                      </a>
                    </div>
                  </div>

                  <a
                    href="/?account=orders"
                    className="flex h-11 w-full items-center justify-center rounded-full border border-gray-300 text-sm font-semibold text-gray-700 transition-colors hover:bg-gray-50"
                  >
                    К истории покупок
                  </a>
                </aside>
              </div>

              {/* Боковая панель позиции: клик по товару в заказе */}
              <Sheet
                open={itemDetails !== null}
                onOpenChange={(open) => {
                  if (!open) setItemDetails(null);
                }}
              >
                <SheetContent side="right" className="w-full gap-0 overflow-y-auto sm:max-w-sm">
                  <SheetHeader className="border-b border-gray-200 px-5 py-4">
                    <SheetTitle>Детали позиции</SheetTitle>
                  </SheetHeader>
                  {itemDetails ? (
                    <div className="px-5 py-4">
                      {/* Товар: фото слева, данные и ссылка на карточку справа */}
                      <div className="flex gap-4">
                        {itemDetails.image ? (
                          <Image
                            src={itemDetails.image}
                            alt=""
                            width={96}
                            height={96}
                            unoptimized
                            className="size-24 shrink-0 rounded-md border border-gray-200 bg-white object-contain"
                          />
                        ) : null}
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-gray-900">{itemDetails.name}</p>
                          <p className="mt-1 text-sm text-gray-700">
                            {formatPrice(itemDetails.price)} за штуку
                          </p>
                          <p className="text-sm text-gray-700">Кол-во: {itemDetails.quantity}</p>
                          <a
                            href={`/?product=${itemDetails.productId}`}
                            className="mt-1 inline-block text-sm text-gray-700 underline underline-offset-2 transition-colors hover:text-[#CC0000]"
                          >
                            Детали
                          </a>
                        </div>
                      </div>

                      {/* Действия строками, как в референсе */}
                      <div className="mt-5 space-y-2">
                        <button
                          type="button"
                          onClick={() => void buyAgain(itemDetails.productId)}
                          className="flex w-full items-center gap-3 rounded-md bg-[#F7F7F7] px-4 py-3 text-left text-sm font-medium text-gray-900 transition-colors hover:bg-gray-100"
                        >
                          <RotateCcw className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
                          Купить снова
                        </button>
                        <a
                          href={`/?account=review&item=${itemDetails.productId}`}
                          className="flex w-full items-center gap-3 rounded-md bg-[#F7F7F7] px-4 py-3 text-left text-sm font-medium text-gray-900 transition-colors hover:bg-gray-100"
                        >
                          <Star
                            className="size-5 shrink-0 fill-amber-400 text-amber-400"
                            aria-hidden="true"
                          />
                          Написать отзыв
                        </a>
                        <a
                          href="mailto:mail@zetashop.top"
                          className="flex w-full items-center gap-3 rounded-md bg-[#F7F7F7] px-4 py-3 text-left text-sm font-medium text-gray-900 transition-colors hover:bg-gray-100"
                        >
                          <Wrench className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
                          Проблема с заказом
                        </a>
                      </div>
                    </div>
                  ) : null}
                </SheetContent>
              </Sheet>
            </>
          )}
        </div>
      ) : null}
      {view === "review" ? (
  <div className="lg:col-span-2">
    <form
      onSubmit={(event) => void submitReview(event)}
      className="max-w-3xl space-y-4 rounded-xl border border-gray-200 bg-white p-5 sm:p-6"
    >
      {reviewProduct ? (
        <div className="flex items-center gap-4 border-b border-gray-100 pb-4">
          <Image
            src={reviewProduct.image}
            alt=""
            width={64}
            height={64}
            unoptimized
            className="size-16 rounded-md object-contain"
          />
          <p className="text-base font-bold text-gray-900">{reviewProduct.name}</p>
        </div>
      ) : reviewsData !== null ? (
        <p className="text-base text-gray-500">
          Этот товар недоступен для отзыва: он не куплен или уже оценён.
        </p>
      ) : null}

      <fieldset>
        <legend className="text-sm font-semibold text-gray-700">Оценка *</legend>
        <div className="mt-1 flex items-center gap-1">
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setReviewRating(value)}
              aria-label={`${value} из 5`}
              aria-pressed={reviewRating === value}
              className="rounded-sm p-0.5"
            >
              <Star
                className={`size-8 transition-colors ${
                  value <= reviewRating
                    ? "fill-amber-400 text-amber-400"
                    : "text-gray-300"
                }`}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </fieldset>

      <AddressField label="Заголовок (необязательно)" htmlFor="review-title">
        <Input
          id="review-title"
          value={reviewTitle}
          onChange={(event) => setReviewTitle(event.target.value)}
          maxLength={120}
          className="h-11"
        />
      </AddressField>

      <AddressField label="Ваш отзыв *" htmlFor="review-text">
        <Textarea
          id="review-text"
          value={reviewText}
          onChange={(event) => setReviewText(event.target.value)}
          maxLength={4000}
          rows={5}
          placeholder="Что понравилось или не понравилось"
          className="mt-2"
        />
      </AddressField>

      <div>
        <p className="text-sm font-semibold text-gray-700">Фото (до 6)</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {reviewPhotos.map((photo) => (
            <div key={photo} className="relative">
              <Image
                src={photo}
                alt=""
                width={80}
                height={80}
                unoptimized
                className="size-20 rounded-md border border-gray-200 object-cover"
              />
              <button
                type="button"
                onClick={() =>
                  setReviewPhotos((current) => current.filter((item) => item !== photo))
                }
                aria-label="Удалить фото"
                className="absolute -right-1.5 -top-1.5 flex size-5 items-center justify-center rounded-full bg-gray-900 text-white"
              >
                <X className="size-3" aria-hidden="true" />
              </button>
            </div>
          ))}
          {reviewPhotos.length < 6 ? (
            <label
              className={`flex size-20 cursor-pointer items-center justify-center rounded-md border border-dashed border-gray-300 text-gray-400 transition-colors hover:border-[#CC0000] hover:text-[#CC0000] ${
                photoBusy ? "opacity-50" : ""
              }`}
            >
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                multiple
                disabled={photoBusy}
                onChange={(event) => {
                  void uploadReviewPhotos(event.target.files);
                  event.target.value = "";
                }}
                className="sr-only"
              />
              {photoBusy ? (
                <Loader2 className="size-5 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="size-5" aria-hidden="true" />
              )}
            </label>
          ) : null}
        </div>
      </div>

      {/* Как в референсе: необязательный вопрос о рекомендации товара */}
      <fieldset>
        <legend className="text-sm font-semibold text-gray-700">
          Рекомендуете товар? (необязательно)
        </legend>
        <div className="mt-2 flex flex-wrap items-center gap-4">
          {(
            [
              { value: true, label: "Да, конечно" },
              { value: false, label: "Нет, не рекомендую" },
            ] as const
          ).map((option) => (
            <label key={option.label} className="flex items-center gap-2 text-sm text-gray-700">
              <input
                type="radio"
                name="review-recommended"
                checked={reviewRecommended === option.value}
                onChange={() => setReviewRecommended(option.value)}
                className="size-4"
              />
              {option.label}
            </label>
          ))}
          {reviewRecommended !== null ? (
            <button
              type="button"
              onClick={() => setReviewRecommended(null)}
              className="text-xs text-gray-500 underline underline-offset-2 hover:text-gray-900"
            >
              Сбросить
            </button>
          ) : null}
        </div>
      </fieldset>

      {reviewError ? (
        <p role="alert" className="text-sm text-[#A80000]">
          {reviewError}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-3 pt-1 sm:flex-row">
        <Button
          type="button"
          variant="outline"
          onClick={() => onNavigate?.("reviews")}
          className="h-11 flex-1 rounded-full"
        >
          Отмена
        </Button>
        <Button
          type="submit"
          disabled={reviewBusy || photoBusy || !reviewProduct}
          className="h-11 flex-1 rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]"
        >
          Отправить отзыв
        </Button>
      </div>
    </form>
  </div>
) : null}
      {view === "overview" ? (
        <div className="mt-6">
          <h2 className="text-lg font-bold text-gray-900">Мой аккаунт</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onNavigate?.("settings")}
              className="flex items-center gap-3 rounded-md border border-gray-200 bg-white px-5 py-4 text-left transition-shadow hover:shadow-sm"
            >
              <UserRound className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-gray-900">Настройки</span>
                <span className="block text-sm text-gray-500">Профиль, пароль, адреса</span>
              </span>
              <span className="shrink-0 text-base font-semibold text-gray-800 underline">Изменить</span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate?.("reviews")}
              className="flex items-center gap-3 rounded-md border border-gray-200 bg-white px-5 py-4 text-left transition-shadow hover:shadow-sm"
            >
              <Star className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-gray-900">Отзывы</span>
                <span className="block text-sm text-gray-500">Оценки купленных товаров</span>
              </span>
              <span className="shrink-0 text-base font-semibold text-gray-800 underline">Открыть</span>
            </button>

            {/* Предпочтения ещё не реализованы - заглушка */}
            <div className="flex items-center gap-3 rounded-md border border-gray-200 bg-white px-5 py-4 text-left opacity-70">
              <Heart className="size-5 shrink-0 text-[#CC0000]" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-base font-bold text-gray-900">Предпочтения</span>
                <span className="block text-sm text-gray-500">Уведомления и интересы</span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-gray-400">Скоро</span>
            </div>
          </div>
        </div>
      ) : null}

      {/* Счета и инвойсы: все оплаты по всем заказам покупателя */}
      {view === "invoices" ? (
        <div className="lg:col-span-2">
          {orders === null ? (
            <p className="text-sm text-gray-400">Загружаем…</p>
          ) : invoices.length === 0 ? (
            <p className="text-sm text-gray-500">Инвойсов пока нет.</p>
          ) : (
            <ul className="space-y-3">
              {invoices.map((invoice) => (
                <li
                  key={invoice.id}
                  className="rounded-md border border-gray-200 bg-white px-5 py-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-bold text-gray-900">
                        Инвойс {invoice.sequence} из {invoice.orderPaymentsCount}
                      </p>
                      <p className="mt-0.5 text-sm text-gray-500">
                        Заказ {invoice.orderNumber} · Дата инвойса:{" "}
                        {new Date(invoice.createdAt).toLocaleDateString("ru-RU", {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-semibold tabular-nums text-gray-900">
                        {formatPrice(invoice.amount)}
                      </span>
                      <a
                        href={`/?account=invoice&invoice=${encodeURIComponent(invoice.id)}`}
                        className="rounded-full border border-gray-400 px-4 py-1.5 text-sm font-semibold text-gray-900 transition-colors hover:border-[#CC0000] hover:text-[#CC0000]"
                      >
                        Открыть инвойс
                      </a>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {/* Инвойс отдельной страницей (?account=invoice&invoice=<id>): полный текст */}
      {view === "invoice" ? (
        <div className="lg:col-span-2">
          {orders === null ? (
            <p className="text-sm text-gray-400">Загружаем…</p>
          ) : !invoiceOrder || !invoiceDetails ? (
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-gray-300 px-5 py-8 text-base text-gray-500">
              Инвойс не найден.
              <a
                href="/?account=invoices"
                className="font-semibold text-[#CC0000] underline underline-offset-2"
              >
                К счетам и инвойсам
              </a>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Получатель и адрес (самовывоз - адрес магазина) */}
              <div className="text-sm text-gray-700">
                <h2 className="flex items-center gap-2 font-bold text-gray-900">
                  {invoiceOrder.delivery === "pickup" ? (
                    <DeliveryLogo kind="pickup" className="size-5" />
                  ) : isCarrierLogoKind(invoiceOrder.carrier) ? (
                    <DeliveryLogo kind={invoiceOrder.carrier} className="size-5" />
                  ) : null}
                  {invoiceOrder.delivery === "pickup"
                    ? "Самовывоз"
                    : (CARRIER_LABELS[invoiceOrder.carrier] ?? "Доставка")}
                </h2>
                {invoiceOrder.customerName ? <p>{invoiceOrder.customerName}</p> : null}
                {invoiceOrder.delivery === "pickup" ? (
                  <p>Москва, ул. Кукольная, 7</p>
                ) : invoiceOrder.address ? (
                  addressLines(invoiceOrder.address).map((line, index) => (
                    <p key={`${index}-${line}`}>{line}</p>
                  ))
                ) : (
                  <p>Адрес не указан</p>
                )}
              </div>

              {/* Реквизиты инвойса */}
              <div className="space-y-1 text-sm text-gray-700">
                <p>
                  <span className="font-bold text-gray-900">Дата инвойса:</span>{" "}
                  {new Date(invoiceDetails.createdAt).toLocaleDateString("ru-RU", {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </p>
                <p>
                  <span className="font-bold text-gray-900">Номер инвойса:</span>{" "}
                  {invoiceOrder.number}/{invoiceDetails.sequence}
                </p>
                {invoiceDetails.comment ? (
                  <p>
                    <span className="font-bold text-gray-900">Комментарий:</span>{" "}
                    {invoiceDetails.comment}
                  </p>
                ) : null}
              </div>

              {/* Позиции заказа: товар, количество, цена, сумма */}
              <div className="overflow-x-auto rounded-md border border-gray-200 bg-white">
                <table className="w-full min-w-[560px] text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 text-left text-gray-600">
                      <th scope="col" className="px-4 py-2.5 font-medium">
                        Товар
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-left font-medium">
                        Кол-во
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-left font-medium">
                        Цена
                      </th>
                      <th scope="col" className="px-4 py-2.5 text-right font-medium">
                        Сумма
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoiceOrder.items.map((item, index) => (
                      <tr key={index} className="border-b border-gray-100 align-top">
                        <td className="px-4 py-3 text-gray-900">{item.name}</td>
                        <td className="px-4 py-3 tabular-nums">{item.quantity}</td>
                        <td className="px-4 py-3 tabular-nums">{formatPrice(item.price)}</td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {formatPrice(item.price * item.quantity)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td colSpan={3} className="px-4 pt-3 text-right font-bold text-gray-900">
                        Итого по товарам
                      </td>
                      <td className="px-4 pt-3 text-right font-bold tabular-nums text-gray-900">
                        {formatPrice(invoiceItemsSum)}
                      </td>
                    </tr>
                    <tr>
                      <td colSpan={3} className="px-4 pt-1.5 text-right font-bold text-gray-900">
                        Доставка
                      </td>
                      <td className="px-4 pt-1.5 text-right font-bold tabular-nums text-gray-900">
                        {invoiceDeliveryFee > 0 ? formatPrice(invoiceDeliveryFee) : "Бесплатно"}
                      </td>
                    </tr>
                    <tr>
                      <td colSpan={3} className="px-4 py-3 text-right font-bold text-gray-900">
                        Итого по заказу
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums text-gray-900">
                        {formatPrice(invoiceOrder.total)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Сумма инвойса и способ оплаты */}
              <div className="overflow-hidden rounded-md border border-gray-200 bg-white">
                <div className="flex items-baseline justify-end gap-6 px-4 py-3">
                  <span className="text-base font-bold text-gray-900">Сумма инвойса</span>
                  <span className="w-24 text-right text-base font-bold tabular-nums text-gray-900">
                    {formatPrice(invoiceDetails.amount)}
                  </span>
                </div>
                <div className="flex items-center justify-end gap-2 border-t border-gray-200 px-4 py-3 text-sm text-gray-700">
                  <CreditCard className="size-4 text-gray-500" aria-hidden="true" />
                  {invoiceOrder.payment === "cash" ? "При получении" : "Картой онлайн"}
                </div>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* Выход - только на обзоре и в настройках: на подстраницах (заказ,
          отзыв, форма адреса) он мешает основному действию */}
      {view === "overview" || view === "settings" ? (
        <Button
          type="button"
          variant="outline"
          onClick={() => void signOut()}
          className="mx-auto mt-6 flex rounded-full border-gray-300"
        >
          <LogOut className="size-4" aria-hidden="true" />
          Выйти
        </Button>
      ) : null}
    </div>
  );
}
