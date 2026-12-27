// Разбор адреса ПВЗ из виджетов доставки на части формы:
// область/район, город, улица с домом и прочее.
//
// Нужен, чтобы при выборе точки на карте адрес раскладывался по полям,
// а не целиком попадал в «Адрес, строка 1».

const STREET_PART =
  /^(ул\.|улица|пр-т|пр\.|проспект|пер\.|переулок|ш\.|шоссе|наб\.|набережная|пл\.|площадь|б-р|бульвар|мкр\.?|микрорайон|д\.|дом|стр\.|строение|корп\.|корпус|кв\.|квартира)/i;

// Слово-маркер улицы для строки без запятых
const STREET_MARKER =
  /^(ул\.?|улица|пр-т|пр\.?|проспект|пер\.?|переулок|ш\.?|шоссе|наб\.?|набережная|пл\.?|площадь|б-р|бульвар|мкр\.?|микрорайон)$/i;

// Федеральный округ (Приволжский и т.п.) в адрес не входит - отбрасываем
const FEDERAL_DISTRICT_PART = /федеральн(?:ый|ого)\s+округ/i;

// Область, край, республика, автономный округ/область, муниципальные образования,
// район, город федерального значения и их сокращения - не улица и не город.
const REGION_PART =
  /(область|обл\.|край|республика|респ\.|автономный\s+округ|автономная\s+область|авт\.?\s*(?:округ|окр\.?|обл\.?)|муниципальный\s+округ|городской\s+округ|сельское\s+поселение|городское\s+поселение|сельсовет|поссовет|город\s+федерального\s+значения|район|р-н)/i;

// Сокращения регионов (ХМАО, ЯНАО, ЕАО, ХМАО-Югра, ...)
const REGION_ABBREVIATION = /(?<![\p{L}])(?:ао|хмао|янао|нао|чао|еао|югра)(?![\p{L}])/iu;

// Республики, в названии которых нет слова «Республика»: «Татарстан», «Удмуртия».
const REPUBLIC_NAME =
  /^(?:татарстан|башкортостан|башкирия|удмуртия|чувашия|чувашская|якутия|саха|крым|марий\s+эл|адыгея|алтай|дагестан|ингушетия|кабардино-балкария|калмыкия|карачаево-черкесия|карелия|коми|мордовия|северная\s+осетия(?:\s*[-—–]\s*алания)?|алания|тыва|тува|хакасия|чечня)(?:\s|$)/i;

/** Часть адреса - регион/район, а не город или улица. */
function isRegionPart(part: string): boolean {
  const value = part.trim();
  return (
    REGION_PART.test(value) ||
    REGION_ABBREVIATION.test(value) ||
    REPUBLIC_NAME.test(value)
  );
}

/** Строка целиком - название региона (республики/области/...), а не города. */
export function isRegionName(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.length > 0 &&
    (REGION_PART.test(trimmed) ||
      REGION_ABBREVIATION.test(trimmed) ||
      REPUBLIC_NAME.test(trimmed))
  );
}

// Прилагательное перед маркером согласуется с ним по роду:
// «Большая улица» - улица, а «Нижний Новгород улица» - город.
const ADJECTIVE_ENDINGS = {
  fem: /(ая|яя)$/i,
  masc: /(ый|ий|ой)$/i,
  neuter: /(ое|ее)$/i,
};

// Маркер населённого пункта в начале части: «село Тимирязевское», «г. Томск»
const CITY_PREFIX =
  /^(г\.|город|п\.|пос\.|посёлок|поселок|с\.|село|д\.|деревня|рп|пгт|аул|станица|хутор)\s+/i;

function stripCityPrefix(value: string): string {
  return value.replace(CITY_PREFIX, "").trim();
}

function streetGender(marker: string): keyof typeof ADJECTIVE_ENDINGS | null {
  const word = marker.split(/\s+/)[0] ?? "";
  if (/^(улица|ул\.?|площадь|пл\.?|набережная|наб\.?)$/i.test(word)) return "fem";
  if (/^(проспект|пр-т|пр\.?|переулок|пер\.?|бульвар|б-р|тупик)$/i.test(word)) return "masc";
  if (/^(шоссе|ш\.?)$/i.test(word)) return "neuter";
  return null;
}

/** Прилагательное ли это к маркеру улицы («Большая» к «улица»). */
function isStreetAdjective(candidate: string, marker: string): boolean {
  const gender = streetGender(marker);
  if (!gender) return false;
  const words = candidate.split(/\s+/);
  const last = words[words.length - 1] ?? "";
  return ADJECTIVE_ENDINGS[gender].test(last);
}

export interface ParsedAddress {
  /** Область, край, республика, район */
  region: string;
  /** Город/населённый пункт */
  city: string;
  /** Улица, дом, квартира, индекс */
  address: string;
  /** Остальное, что не попало в поля выше */
  extra: string;
}

/**
 * «Россия, Ростовская область, Донецк, улица Казакова, 72» ->
 * { region: "Ростовская область", city: "Донецк", address: "улица Казакова, 72", extra: "" }.
 */
export function splitCityAddress(full: string): ParsedAddress {
  const clean = full.replace(/^Россия[\s,]*/i, "").replace(/\s+/g, " ").trim();
  const parts = clean
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !FEDERAL_DISTRICT_PART.test(part));

  const regionParts = [...new Set(parts.filter((part) => isRegionPart(part)))];
  const rest = parts.filter((part) => !isRegionPart(part));

  const parsed: ParsedAddress = {
    region: regionParts.join(", "),
    city: "",
    address: "",
    extra: "",
  };

  const streetIndex = rest.findIndex((part) => STREET_PART.test(part));
  if (streetIndex >= 0) {
    // «Хабаровск, Большая, улица, 97A»: «Большая» - часть улицы, не город
    let index = streetIndex;
    while (index > 0 && isStreetAdjective(rest[index - 1], rest[index])) index -= 1;
    parsed.city = index > 0 ? stripCityPrefix(rest[index - 1]) : "";
    parsed.address = rest.slice(index).join(", ");
    parsed.extra = index > 1 ? rest.slice(0, index - 1).join(", ") : "";
  } else if (rest.length > 0) {
    parsed.city = stripCityPrefix(rest[0]);
    parsed.address = rest.slice(1).join(", ");
  }

  // Без запятых: «Хабаровск Большая улица 97A»
  if (!parsed.address) {
    const words = clean.split(/\s+/).filter(Boolean);
    const markerIndex = words.findIndex(
      (word, index) => index > 0 && STREET_MARKER.test(word),
    );
    if (markerIndex > 0) {
      let index = markerIndex;
      while (index > 0 && isStreetAdjective(words[index - 1], words[index])) index -= 1;
      parsed.city = stripCityPrefix(words.slice(0, index).join(" "));
      parsed.address = words.slice(index).join(" ");
    }
  }

  if (!parsed.address && !parsed.city && !parsed.region) parsed.address = clean;
  return parsed;
}

/**
 * Город из подсказки автосаджеста: «Республика Татарстан (Татарстан), Казань» ->
 * «Казань». Пустая строка, если подсказка - регион или страна.
 */
export function cityFromSuggestion(suggestion: string): string {
  const parsed = splitCityAddress(suggestion);
  if (parsed.city) return parsed.city;
  const clean = suggestion.replace(/^Россия[\s,]*/i, "").replace(/\s+/g, " ").trim();
  if (!clean || isRegionName(clean)) return "";
  return stripCityPrefix(clean);
}

/**
 * Строки для показа адреса: индекс, область, город/село/деревня, улица, дом.
 * Адрес хранится одной строкой, поэтому разбор эвристический: отдельная
 * часть ровно из 6 цифр считается индексом.
 */
export function addressLines(address: string): string[] {
  const parts = address
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !FEDERAL_DISTRICT_PART.test(part));

  let index = "";
  const indexPart = parts.findIndex((part) => /^(индекс\s*)?\d{6}$/i.test(part));
  if (indexPart >= 0) {
    index = (parts[indexPart].match(/\d{6}/) ?? [""])[0];
    parts.splice(indexPart, 1);
  }

  const region = [...new Set(parts.filter((part) => isRegionPart(part)))].join(", ");
  const rest = parts.filter((part) => !isRegionPart(part));

  // С маркером («село …») населённый пункт показываем как есть: тип важен.
  // Иначе разбираем общим splitCityAddress.
  if (rest.length > 0 && CITY_PREFIX.test(rest[0])) {
    const city = rest.shift() as string;
    return [index, region, city, rest.join(", ")].filter(Boolean);
  }
  const parsed = splitCityAddress(rest.join(", "));
  return [
    index,
    region,
    parsed.city,
    [parsed.address, parsed.extra].filter(Boolean).join(", "),
  ].filter(Boolean);
}

export interface AddressParts {
  /** Почтовый индекс */
  index: string;
  region: string;
  city: string;
  /** Улица, дом, квартира */
  street: string;
  /** Вторая строка: корпус, офис, квартира - что не влезло в улицу */
  line2: string;
}

/** Разбор готовой строки адреса на части: старые записи и свободный ввод. */
export function parseAddressParts(address: string): AddressParts {
  const parts = address
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !FEDERAL_DISTRICT_PART.test(part));

  let index = "";
  const indexPart = parts.findIndex((part) => /^(индекс\s*)?\d{6}$/i.test(part));
  if (indexPart >= 0) {
    index = (parts[indexPart].match(/\d{6}/) ?? [""])[0];
    parts.splice(indexPart, 1);
  }

  const region = [...new Set(parts.filter((part) => isRegionPart(part)))].join(", ");
  const rest = parts.filter((part) => !isRegionPart(part));
  const parsed = splitCityAddress(rest.join(", "));
  return { index, region, city: parsed.city, street: parsed.address, line2: parsed.extra };
}
