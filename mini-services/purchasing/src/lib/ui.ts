// Общие классы Tailwind для админки закупок (единый стиль админки сайта).

export const CARD_CLASS =
  "rounded-xl border border-gray-200 bg-white p-4 sm:p-5 dark:border-white/10";

export const SELECT_CLASS =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm text-gray-900 shadow-xs outline-none transition-[color,box-shadow] focus-visible:border-[#CC0000] focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-input/30 dark:text-gray-100";

// Единый стиль фильтров админки: pill-поля как в «Управлении заказами»
// и в остальных разделах закупок/админки сайта.
export const FILTER_SELECT_CLASS =
  "h-10 rounded-full border border-gray-300 bg-white px-4 text-sm text-gray-700 shadow-xs outline-none transition-colors focus-visible:border-[#CC0000] focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20 dark:border-white/15 dark:bg-[#18181b] dark:text-gray-200";

export const FILTER_INPUT_CLASS =
  "h-10 rounded-full border border-gray-300 bg-white px-4 text-sm text-gray-700 shadow-xs outline-none transition-colors placeholder:text-gray-400 focus-visible:border-[#CC0000] focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20 dark:border-white/15 dark:bg-[#18181b] dark:text-gray-200";

export const FILTER_SEARCH_INPUT_CLASS =
  "h-10 rounded-full border border-gray-300 bg-white pl-9 pr-4 text-sm text-gray-700 shadow-xs outline-none transition-colors placeholder:text-gray-400 focus-visible:border-[#CC0000] focus-visible:ring-[3px] focus-visible:ring-[#CC0000]/20 dark:border-white/15 dark:bg-[#18181b] dark:text-gray-200";

export const ERROR_BANNER_CLASS =
  "rounded-xl border border-[#F5C2C2] bg-[#FCE8E8] px-4 py-3 text-sm text-[#A80000] dark:border-white/15";

export const SUCCESS_BANNER_CLASS =
  "rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700 dark:border-white/15";

export const RED_PILL_BUTTON_CLASS =
  "rounded-full bg-[#CC0000] text-white hover:bg-[#A80000]";

export const OUTLINE_PILL_BUTTON_CLASS = "rounded-full border-gray-300";
