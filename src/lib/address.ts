// Разбор адреса ПВЗ из виджетов доставки на части формы:
// область/район, город, улица с домом и прочее.
//
// Нужен, чтобы при выборе точки на карте адрес раскладывался по полям,
// а не целиком попадал в «Адрес, строка 1».

const STREET_PART =
  /^(ул\.|улица|пр-т|пр\.|проспект|пер\.|переулок|ш\.|шоссе|наб\.|набережная|пл\.|площадь|б-р|бульвар|мкр\.?|микрорайон|д\.|дом|стр\.|строение|корп\.|корпус|кв\.|квартира)/i;

// Область, край, республика, автономный округ и район - не улица
const REGION_PART = /(область|обл\.|край|республика|респ\.|автономный округ|район|р-н)/i;

function stripCityPrefix(value: string): string {
  return value
    .replace(/^(г\.|город|п\.|пос\.|посёлок|поселок|с\.|село|д\.|деревня|рп|пгт)\s+/i, "")
    .trim();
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
    .filter(Boolean);

  const regionParts = parts.filter((part) => REGION_PART.test(part));
  const rest = parts.filter((part) => !REGION_PART.test(part));

  const parsed: ParsedAddress = {
    region: regionParts.join(", "),
    city: "",
    address: "",
    extra: "",
  };

  const streetIndex = rest.findIndex((part) => STREET_PART.test(part));
  if (streetIndex > 0) {
    parsed.city = stripCityPrefix(rest[streetIndex - 1]);
    parsed.address = rest.slice(streetIndex).join(", ");
    parsed.extra = rest.slice(0, streetIndex - 1).join(", ");
  } else if (streetIndex === 0) {
    parsed.address = rest.join(", ");
  } else if (rest.length > 0) {
    parsed.city = stripCityPrefix(rest[0]);
    parsed.address = rest.slice(1).join(", ");
  }

  // Без запятых: «Донецк улица Казакова 72»
  if (!parsed.address) {
    const match = clean.match(
      /^(.+?)\s+((?:ул\.|улица|пр\.|проспект|пер\.|переулок|ш\.|шоссе|наб\.|набережная|пл\.|площадь|б-р|бульвар|мкр\.?)\s.*)$/i,
    );
    if (match) {
      parsed.city = stripCityPrefix(match[1]);
      parsed.address = match[2];
    }
  }
  if (!parsed.address && !parsed.city && !parsed.region) parsed.address = clean;
  return parsed;
}
