// Справочник стран для автоподстановки в полях «Страна»:
// ISO 3166-1 alpha-2, русские и английские названия через Intl.DisplayNames.

export interface CountryOption {
  code: string;
  name: string;
  english: string;
}

const CODES =
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split(
    " ",
  );

const OVERRIDES: Record<string, string> = {
  US: "США",
  GB: "Великобритания",
  KR: "Южная Корея",
  KP: "КНДР",
  AE: "ОАЭ",
  CZ: "Чехия",
  TR: "Турция",
  CN: "Китай",
  HK: "Гонконг",
  TW: "Тайвань",
  RU: "Россия",
};

function buildNames(locale: string): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type: "region" });
  } catch {
    return null;
  }
}

const ruNames = buildNames("ru");
const enNames = buildNames("en");

function displayName(formatter: Intl.DisplayNames | null, code: string): string {
  if (!formatter) return code;
  try {
    return formatter.of(code) ?? code;
  } catch {
    return code;
  }
}

export const COUNTRIES: CountryOption[] = CODES.map((code) => ({
  code,
  name: OVERRIDES[code] ?? displayName(ruNames, code),
  english: displayName(enNames, code),
}))
  .filter((country) => country.name !== country.code)
  .sort((a, b) => a.name.localeCompare(b.name, "ru"));

const POPULAR_CODES = ["US", "GB", "DE", "CN", "JP", "KR", "FR", "IT", "ES", "CA", "RU"];
const POPULAR = POPULAR_CODES.map((code) => COUNTRIES.find((c) => c.code === code)).filter(
  (country): country is CountryOption => Boolean(country),
);

/** Подсказки стран по введённому тексту (код, русское или английское название). */
export function searchCountries(query: string, limit = 8): CountryOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return POPULAR.slice(0, limit);

  const ranked = COUNTRIES.map((country) => {
    const code = country.code.toLowerCase();
    const name = country.name.toLowerCase();
    const english = country.english.toLowerCase();
    let rank = -1;
    if (code === q) rank = 0;
    else if (code.startsWith(q)) rank = 1;
    else if (name.startsWith(q)) rank = 2;
    else if (name.includes(q)) rank = 3;
    else if (english.startsWith(q)) rank = 4;
    else if (english.includes(q)) rank = 5;
    return { country, rank };
  })
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.country.name.localeCompare(b.country.name, "ru"));

  return ranked.slice(0, limit).map((item) => item.country);
}
