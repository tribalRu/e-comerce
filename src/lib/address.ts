// Разбор адреса ПВЗ из виджетов доставки: «полный адрес» -> город + остаток.
// Нужен, чтобы при выборе точки на карте город попадал в своё поле формы,
// а не целиком в «Адрес, строка 1».

const STREET_PART =
  /^(ул\.|улица|пр-т|пр\.|проспект|пер\.|переулок|ш\.|шоссе|наб\.|набережная|пл\.|площадь|б-р|бульвар|мкр\.?|микрорайон|д\.|дом|стр\.|строение|корп\.|корпус|кв\.|квартира)/i;

const DISTRICT_PART = /(район|р-н)/i;

function stripCityPrefix(value: string): string {
  return value
    .replace(/^(г\.|город|п\.|пос\.|посёлок|поселок|с\.|село|д\.|деревня|рп|пгт)\s+/i, "")
    .trim();
}

/**
 * «Россия, Ростовская область, Донецк, улица Казакова, 72» ->
 * { city: "Донецк", address: "улица Казакова, 72" }.
 * Если город не удаётся выделить, city пустой, address - исходная строка.
 */
export function splitCityAddress(full: string): { city: string; address: string } {
  const clean = full.replace(/^Россия[\s,]*/i, "").replace(/\s+/g, " ").trim();
  const parts = clean
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

  // Город идёт после области/края/республики, пропуская район
  const regionIndex = parts.findIndex((part) =>
    /(область|обл\.|край|республика|респ\.|автономный округ)/i.test(part),
  );
  if (regionIndex >= 0) {
    const nextIndex = parts.findIndex(
      (part, index) => index > regionIndex && !DISTRICT_PART.test(part),
    );
    if (nextIndex > regionIndex) {
      if (STREET_PART.test(parts[nextIndex])) {
        return { city: "", address: parts.slice(nextIndex).join(", ") };
      }
      return {
        city: stripCityPrefix(parts[nextIndex]),
        address: parts.slice(nextIndex + 1).join(", "),
      };
    }
  }

  // Иначе город стоит перед улицей
  const streetIndex = parts.findIndex((part) => STREET_PART.test(part));
  if (streetIndex > 0) {
    return {
      city: stripCityPrefix(parts[streetIndex - 1]),
      address: parts.slice(streetIndex).join(", "),
    };
  }
  if (parts.length > 1) {
    return { city: stripCityPrefix(parts[0]), address: parts.slice(1).join(", ") };
  }

  // Без запятых: «Донецк улица Казакова 72»
  const match = clean.match(
    /^(.+?)\s+((?:ул\.|улица|пр\.|проспект|пер\.|переулок|ш\.|шоссе|наб\.|набережная|пл\.|площадь|б-р|бульвар|мкр\.?)\s.*)$/i,
  );
  if (match) return { city: stripCityPrefix(match[1]), address: match[2] };
  return { city: "", address: clean };
}
