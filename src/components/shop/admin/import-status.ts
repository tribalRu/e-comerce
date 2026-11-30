// Подписи, стили и безопасные хелперы для импорта и его элементов.
// Отдельный модуль — чтобы вкладка «Импорт» и форма товара использовали
// одни и те же словари. Неизвестные статусы не ломают отображение:
// показываем нейтральную подпись и серый бейдж.

export const IMPORT_STATUS_LABELS: Record<string, string> = {
  pending: "В очереди",
  processing: "Выполняется",
  completed: "Завершён",
  partial: "Завершён частично",
  failed: "Ошибка",
};

export const IMPORT_ITEM_STATUS_LABELS: Record<string, string> = {
  pending: "В очереди",
  processing: "Обрабатывается",
  created: "Создан",
  skipped: "Пропущен",
  updated: "Обновлён",
  failed: "Ошибка",
};

export const IMPORT_KIND_LABELS: Record<string, string> = {
  import: "Импорт",
  refresh: "Обновление",
};

const IMPORT_STATUS_CLASSES: Record<string, string> = {
  pending: "bg-amber-50 text-amber-700 ring-amber-200",
  processing: "bg-sky-50 text-sky-700 ring-sky-200",
  completed: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  partial: "bg-amber-50 text-amber-700 ring-amber-200",
  failed: "bg-[#FCE8E8] text-[#CC0000] ring-[#F5C2C2]",
};

const IMPORT_ITEM_STATUS_CLASSES: Record<string, string> = {
  pending: "bg-gray-100 text-gray-600 ring-gray-200",
  processing: "bg-sky-50 text-sky-700 ring-sky-200",
  created: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  updated: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  skipped: "bg-gray-100 text-gray-600 ring-gray-200",
  failed: "bg-[#FCE8E8] text-[#CC0000] ring-[#F5C2C2]",
};

export function importStatusLabel(status: string): string {
  return IMPORT_STATUS_LABELS[status] ?? "Неизвестный статус";
}

export function importItemStatusLabel(status: string): string {
  return IMPORT_ITEM_STATUS_LABELS[status] ?? "Неизвестный статус";
}

export function importKindLabel(kind: string): string {
  return IMPORT_KIND_LABELS[kind] ?? "Импорт";
}

export function importStatusClasses(status: string): string {
  return IMPORT_STATUS_CLASSES[status] ?? "bg-gray-100 text-gray-600 ring-gray-200";
}

export function importItemStatusClasses(status: string): string {
  return IMPORT_ITEM_STATUS_CLASSES[status] ?? "bg-gray-100 text-gray-600 ring-gray-200";
}

/** pending/processing — импорт ещё идёт, его нужно опрашивать */
export function isImportActive(status: string): boolean {
  return status === "pending" || status === "processing";
}

const SOURCE_LABELS: Record<string, string> = {
  amazon: "Amazon",
  walmart: "Walmart",
  target: "Target",
  mattel: "Mattel",
  youloveit: "YouLoveIt",
  toybytoy: "ToyByToy",
};

export function importSourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

/** Подпись источника в списке ссылок на товар */
export function sourceNameLabel(source: string): string {
  if (source === "translation") return "Перевод";
  return importSourceLabel(source);
}

/**
 * Подпись варианта в переключателе «Источник:»: человеческое имя источника
 * и хвост ссылки. Вариант перевода — просто «Перевод».
 */
export function sourceVariantLabel(source: {
  source: string;
  url: string;
}): string {
  if (source.source === "translation") return sourceNameLabel(source.source);
  return `${sourceNameLabel(source.source)} · ${source.url.slice(-40)}`;
}

/** Источник фотографий товара (этап 9) */
const PHOTO_SOURCE_LABELS: Record<string, string> = {
  original: "исходный URL",
  youloveit: "YouLoveIt",
  mattel: "Mattel",
};

export function photoSourceLabel(source: string): string {
  return PHOTO_SOURCE_LABELS[source] ?? source;
}

/** URL, который безопасно вставлять в href (только http/https) */
export function safeHttpUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Сокращённая ссылка для показа: без протокола и с многоточием в конце */
export function shortenUrl(value: string, maxLength = 64): string {
  const display = value.replace(/^https?:\/\//i, "");
  return display.length > maxLength ? `${display.slice(0, maxLength - 1)}…` : display;
}

/** ISO-дата → «21.11.2026, 14:05» (ru-RU); пустая/битая — прочерк */
export function formatImportDate(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/** Оригинальная цена с валютой: «USD 33.00» */
export function formatOriginalPrice(
  price: number | null | undefined,
  currency: string | null | undefined,
): string | null {
  if (price == null || !Number.isFinite(price)) return null;
  const amount = price.toFixed(2);
  return currency ? `${currency} ${amount}` : amount;
}
