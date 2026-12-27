import { describe, expect, it } from "vitest";
import { groupDeliveryTerms } from "@/lib/delivery-term-groups";

function term(overrides: {
  id: string;
  region: string;
  city: string;
  carrier?: string;
}) {
  return {
    id: overrides.id,
    carrier: overrides.carrier ?? "post",
    region: overrides.region,
    city: overrides.city,
    days: 1,
    source: "manual",
    samples: 0,
  };
}

describe("groupDeliveryTerms", () => {
  it("группирует регион → город, сортируя оба уровня по алфавиту", () => {
    const grouped = groupDeliveryTerms([
      term({ id: "1", region: "Омская область", city: "Тара" }),
      term({ id: "2", region: "Амурская область", city: "Благовещенск" }),
      term({ id: "3", region: "Омская область", city: "Омск" }),
      term({ id: "4", region: "Республика Татарстан", city: "Казань" }),
      term({ id: "5", region: "Омская область", city: "Омск", carrier: "yandex" }),
    ]);

    expect(grouped.map((group) => group.region)).toEqual([
      "Амурская область",
      "Омская область",
      "Республика Татарстан",
    ]);
    expect(grouped[1].cities.map((city) => city.city)).toEqual(["Омск", "Тара"]);
    expect(grouped[1].cities[0].terms.map((row) => `${row.id}:${row.carrier}`)).toEqual([
      "3:post",
      "5:yandex",
    ]);
  });

  it("пустой список → пустая иерархия", () => {
    expect(groupDeliveryTerms([])).toEqual([]);
  });
});
