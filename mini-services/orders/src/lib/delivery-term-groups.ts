// Группировка справочника сроков для админки: регион → город, по алфавиту.

export interface DeliveryTermGroupItem {
  id: string;
  carrier: string;
  region: string;
  city: string;
  days: number;
  source: string;
  samples: number;
}

export interface DeliveryTermCityGroup<
  T extends DeliveryTermGroupItem = DeliveryTermGroupItem,
> {
  city: string;
  terms: T[];
}

export interface DeliveryTermRegionGroup<
  T extends DeliveryTermGroupItem = DeliveryTermGroupItem,
> {
  region: string;
  cities: DeliveryTermCityGroup<T>[];
}

function compareRu(a: string, b: string): number {
  return a.localeCompare(b, "ru");
}

/** Иерархия регион → город; регионы и города внутри — по алфавиту. */
export function groupDeliveryTerms<T extends DeliveryTermGroupItem>(
  terms: readonly T[],
): DeliveryTermRegionGroup<T>[] {
  const byRegion = new Map<string, Map<string, T[]>>();
  for (const term of terms) {
    const region = term.region.trim();
    const city = term.city.trim();
    let cities = byRegion.get(region);
    if (!cities) {
      cities = new Map();
      byRegion.set(region, cities);
    }
    const list = cities.get(city);
    if (list) list.push(term);
    else cities.set(city, [term]);
  }
  return [...byRegion.entries()]
    .sort(([a], [b]) => compareRu(a, b))
    .map(([region, cities]) => ({
      region,
      cities: [...cities.entries()]
        .sort(([a], [b]) => compareRu(a, b))
        .map(([city, list]) => ({
          city,
          terms: [...list].sort((a, b) => compareRu(a.carrier, b.carrier)),
        })),
    }));
}
