// Справочник валют и сопоставление «страна → валюта» для поля «Валюта»
// в заказе поставщику: ISO-код, символ и русское название.

import { COUNTRIES } from "@/lib/countries";

export interface CurrencyOption {
  code: string;
  name: string;
  symbol: string;
}

const RAW_CURRENCY_DATA: Array<[code: string, symbol: string, name: string]> = [
  ["USD", "$", "Доллар США"],
  ["EUR", "€", "Евро"],
  ["GBP", "£", "Фунт стерлингов"],
  ["CNY", "¥", "Китайский юань"],
  ["JPY", "¥", "Японская иена"],
  ["CAD", "CA$", "Канадский доллар"],
  ["AUD", "A$", "Австралийский доллар"],
  ["NZD", "NZ$", "Новозеландский доллар"],
  ["CHF", "₣", "Швейцарский франк"],
  ["RUB", "₽", "Российский рубль"],
  ["HKD", "HK$", "Гонконгский доллар"],
  ["TWD", "NT$", "Тайваньский доллар"],
  ["KRW", "₩", "Южнокорейская вона"],
  ["SGD", "S$", "Сингапурский доллар"],
  ["INR", "₹", "Индийская рупия"],
  ["IDR", "Rp", "Индонезийская рупия"],
  ["MYR", "RM", "Малайзийский ринггит"],
  ["THB", "฿", "Тайский бат"],
  ["VND", "₫", "Вьетнамский донг"],
  ["PHP", "₱", "Филиппинское песо"],
  ["PLN", "zł", "Польский злотый"],
  ["CZK", "Kč", "Чешская крона"],
  ["SEK", "kr", "Шведская крона"],
  ["NOK", "kr", "Норвежская крона"],
  ["DKK", "kr", "Датская крона"],
  ["HUF", "Ft", "Венгерский форинт"],
  ["RON", "lei", "Румынский лей"],
  ["BGN", "лв", "Болгарский лев"],
  ["TRY", "₺", "Турецкая лира"],
  ["ILS", "₪", "Израильский шекель"],
  ["AED", "د.إ", "Дирхам ОАЭ"],
  ["SAR", "﷼", "Саудовский риял"],
  ["QAR", "﷼", "Катарский риял"],
  ["KWD", "د.ك", "Кувейтский динар"],
  ["BRL", "R$", "Бразильский реал"],
  ["MXN", "MX$", "Мексиканское песо"],
  ["ARS", "AR$", "Аргентинское песо"],
  ["CLP", "CLP$", "Чилийское песо"],
  ["COP", "COL$", "Колумбийское песо"],
  ["PEN", "S/", "Перуанский соль"],
  ["ZAR", "R", "Южноафриканский рэнд"],
  ["EGP", "E£", "Египетский фунт"],
  ["UAH", "₴", "Украинская гривна"],
  ["KZT", "₸", "Казахстанский тенге"],
  ["BYN", "Br", "Белорусский рубль"],
];

const CURRENCY_DATA = RAW_CURRENCY_DATA.filter(
  (item, index, list) => list.findIndex((other) => other[0] === item[0]) === index,
);

export const CURRENCIES: CurrencyOption[] = CURRENCY_DATA.map(
  ([code, symbol, name]) => ({ code, name, symbol }),
);

const POPULAR_CODES = [
  "USD",
  "EUR",
  "GBP",
  "CNY",
  "JPY",
  "CAD",
  "AUD",
  "CHF",
  "RUB",
  "AED",
];
const POPULAR = POPULAR_CODES.map((code) =>
  CURRENCIES.find((currency) => currency.code === code),
).filter((currency): currency is CurrencyOption => Boolean(currency));

/** Подсказки валют по коду, названию или символу. */
export function searchCurrencies(query: string, limit = 8): CurrencyOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return POPULAR.slice(0, limit);

  const ranked = CURRENCIES.map((currency) => {
    const code = currency.code.toLowerCase();
    const name = currency.name.toLowerCase();
    const symbol = currency.symbol.toLowerCase();
    let rank = -1;
    if (code === q) rank = 0;
    else if (code.startsWith(q)) rank = 1;
    else if (name.startsWith(q)) rank = 2;
    else if (name.includes(q)) rank = 3;
    else if (symbol === q) rank = 4;
    else if (`${code} ${name}`.includes(q)) rank = 5;
    return { currency, rank };
  })
    .filter((item) => item.rank >= 0)
    .sort(
      (a, b) =>
        a.rank - b.rank || a.currency.code.localeCompare(b.currency.code),
    );

  return ranked.slice(0, limit).map((item) => item.currency);
}

const EUR_COUNTRIES = [
  "AT",
  "BE",
  "CY",
  "DE",
  "EE",
  "ES",
  "FI",
  "FR",
  "GR",
  "HR",
  "IE",
  "IT",
  "LT",
  "LU",
  "LV",
  "MT",
  "NL",
  "PT",
  "SI",
  "SK",
];

const COUNTRY_CURRENCY: Record<string, string> = {
  ...Object.fromEntries(EUR_COUNTRIES.map((code) => [code, "EUR"])),
  US: "USD",
  GB: "GBP",
  CA: "CAD",
  AU: "AUD",
  NZ: "NZD",
  CN: "CNY",
  HK: "HKD",
  TW: "TWD",
  JP: "JPY",
  KR: "KRW",
  SG: "SGD",
  IN: "INR",
  ID: "IDR",
  MY: "MYR",
  TH: "THB",
  VN: "VND",
  PH: "PHP",
  CH: "CHF",
  PL: "PLN",
  CZ: "CZK",
  SE: "SEK",
  NO: "NOK",
  DK: "DKK",
  HU: "HUF",
  RO: "RON",
  BG: "BGN",
  TR: "TRY",
  IL: "ILS",
  AE: "AED",
  SA: "SAR",
  QA: "QAR",
  KW: "KWD",
  BR: "BRL",
  MX: "MXN",
  AR: "ARS",
  CL: "CLP",
  CO: "COP",
  PE: "PEN",
  ZA: "ZAR",
  EG: "EGP",
  RU: "RUB",
  UA: "UAH",
  KZ: "KZT",
  BY: "BYN",
};

/** Код валюты по стране поставщика (ISO-код или название). */
export function currencyForCountry(rawCountry: string): string {
  const value = rawCountry.trim();
  if (!value) return "";
  const upper = value.toUpperCase();
  if (COUNTRY_CURRENCY[upper]) return COUNTRY_CURRENCY[upper];

  const country = COUNTRIES.find(
    (item) =>
      item.name.toLowerCase() === value.toLowerCase() ||
      item.english.toLowerCase() === value.toLowerCase(),
  );
  return country ? (COUNTRY_CURRENCY[country.code] ?? "") : "";
}
