// Справочники значений для характеристик товара.
//
// Один источник правды для клиента и сервера: ключи и лимиты полей, значения
// по умолчанию и типы строк таблицы SpecOption. Значения хранятся отдельными
// записями (а не склеенной строкой), чтобы позже можно было строить по ним
// индексы и умный поиск.

/** Ключи характеристик, у которых значение выбирается из справочника */
export const SPEC_OPTION_FIELD_KEYS = [
  "dollType",
  "productLine",
  "series",
  "license",
  "character",
  "characterGroup",
  "theme",
  "material",
  "hairColor",
  "hairLength",
  "hairType",
  "hairMaterial",
  "eyelashes",
  "sculpt",
  "bodyType",
  "fashion",
  "accessories",
  "eyeColor",
  "skinTone",
  "ageGroups",
  "articulation",
  "batteryType",
  "countryOfOrigin",
  "activity",
  "occasion",
  "packaging",
  "warranty",
] as const;

export type SpecOptionField = (typeof SPEC_OPTION_FIELD_KEYS)[number];

export interface SpecOptionFieldMeta {
  label: string;
  /** Максимум символов в значении (как в валидации API товара) */
  maxLength: number;
  /** Поле хранит несколько значений (массив в характеристиках) */
  multi?: boolean;
  /** Сколько значений можно выбрать в мультиполе */
  maxItems?: number;
  /** Значение поля зависит от значения другого поля */
  parentField?: SpecOptionField;
}

/** Метаданные полей: подписи, лимиты и зависимости */
export const SPEC_OPTION_FIELDS: Record<SpecOptionField, SpecOptionFieldMeta> = {
  dollType: { label: "Тип куклы", maxLength: 80 },
  productLine: { label: "Линейка", maxLength: 80 },
  // Серия выбирается из справочника только после выбора линейки
  series: { label: "Серия", maxLength: 80, parentField: "productLine" },
  license: { label: "Лицензия", maxLength: 80 },
  character: { label: "Персонаж", maxLength: 80 },
  characterGroup: { label: "Группа персонажей", maxLength: 80 },
  theme: { label: "Тематика", maxLength: 60, multi: true, maxItems: 10 },
  material: { label: "Материал", maxLength: 80 },
  hairColor: { label: "Цвет волос", maxLength: 60 },
  hairLength: { label: "Длина волос", maxLength: 60 },
  hairType: { label: "Тип волос", maxLength: 60, parentField: "hairLength" },
  hairMaterial: { label: "Материал волос", maxLength: 60 },
  eyelashes: { label: "Ресницы", maxLength: 80 },
  sculpt: { label: "Скульпт", maxLength: 80 },
  bodyType: { label: "Тип тела", maxLength: 120 },
  fashion: { label: "Аутфит", maxLength: 300 },
  accessories: { label: "Аксессуары", maxLength: 300, multi: true, maxItems: 12 },
  eyeColor: { label: "Цвет глаз", maxLength: 60 },
  skinTone: { label: "Тон кожи", maxLength: 60 },
  ageGroups: { label: "Возрастные группы", maxLength: 40, multi: true, maxItems: 6 },
  articulation: { label: "Артикуляция", maxLength: 120 },
  batteryType: { label: "Тип батареек", maxLength: 60 },
  countryOfOrigin: { label: "Страна производства", maxLength: 60 },
  activity: { label: "Сюжет игры", maxLength: 80 },
  occasion: { label: "Повод для подарка", maxLength: 60, multi: true, maxItems: 8 },
  packaging: { label: "Упаковка", maxLength: 120 },
  warranty: { label: "Гарантия", maxLength: 120 },
};

export function isSpecOptionField(value: unknown): value is SpecOptionField {
  return (
    typeof value === "string" &&
    (SPEC_OPTION_FIELD_KEYS as readonly string[]).includes(value)
  );
}

/** Строка справочника, как её отдаёт GET /api/spec-options */
export interface SpecOptionItem {
  id: number;
  field: string;
  value: string;
  parentField: string;
  parentValue: string;
  sort: number;
}

/** Начальный справочник: значение и (для зависимых полей) родитель */
type DefaultSpecOption = string | [value: string, parentValue: string];

const DEFAULT_VALUES: Record<SpecOptionField, readonly DefaultSpecOption[]> = {
  dollType: [
    "Кукла моды",
    "Кукла-малыш",
    "Коллекционная кукла",
    "Интерактивная кукла",
    "Игровой набор",
  ],
  productLine: [
    "Модный показ",
    "Летняя коллекция",
    "Малыши",
    "Винтаж",
    "Театр",
    "Ветеринар",
    "Школа",
    "Кукольный дом",
  ],
  // Серий по умолчанию нет: они создаются из формы и привязаны к линейке
  series: [],
  license: [
    "Оригинальный бренд",
    "Собственная линейка",
    "Disney",
    "Barbie",
    "Mattel",
    "Hasbro",
  ],
  character: ["Виктория", "София", "Мия", "Мила", "Анастасия", "Соня", "Близнецы"],
  characterGroup: ["Сёстры", "Подруги", "Семья", "Питомцы"],
  theme: [
    "Мода",
    "Хранение",
    "Салон красоты",
    "Ветеринария",
    "Школа",
    "Дом",
    "Праздник",
    "Путешествия",
  ],
  material: ["Пластик", "Текстиль", "Пластик, текстиль", "Винил", "Фарфор", "Резина"],
  hairColor: ["Русые", "Блонд", "Брюнет", "Рыжие", "Чёрные", "Розовые", "Разноцветные"],
  hairLength: ["Короткие", "Средние", "Длинные", "Очень длинные"],
  // Тип волос зависит от длины: в списке показываем только подходящие варианты
  hairType: [
    ["Прямые", "Короткие"],
    ["Волнистые", "Короткие"],
    ["Кудрявые", "Короткие"],
    ["Прямые", "Средние"],
    ["Волнистые", "Средние"],
    ["Кудрявые", "Средние"],
    ["Локоны", "Средние"],
    ["Прямые", "Длинные"],
    ["Волнистые", "Длинные"],
    ["Кудрявые", "Длинные"],
    ["Локоны", "Длинные"],
    ["Заплетённые", "Длинные"],
    ["Прямые", "Очень длинные"],
    ["Волнистые", "Очень длинные"],
    ["Локоны", "Очень длинные"],
    ["Заплетённые", "Очень длинные"],
  ],
  eyeColor: ["Голубые", "Карие", "Зелёные", "Серые", "Янтарные", "Фиолетовые"],
  skinTone: ["Светлый", "Средний", "Тёмный", "Загорелый", "Фарфоровый"],
  ageGroups: [
    "Дошкольники",
    "Младшие школьники",
    "Подростки",
    "Взрослые коллекционеры",
  ],
  articulation: [
    "5 точек подвижности",
    "7 точек подвижности",
    "9 точек подвижности",
    "12 точек подвижности",
    "Шарнирная",
  ],
  batteryType: ["2 × AAA (в комплекте)", "2 × AA", "3 × LR44", "Не требуются"],
  countryOfOrigin: ["Китай", "Вьетнам", "Индонезия", "Малайзия", "Таиланд", "Мексика"],
  activity: [
    "Салон красоты",
    "Ветеринар",
    "Школа",
    "Дом",
    "Мода",
    "Путешествия",
  ],
  occasion: [
    "День рождения",
    "Новый год",
    "8 Марта",
    "Выпускной",
    "Коллекционирование",
  ],
  packaging: ["Коробка с окном", "Подарочная коробка", "Блистер", "Открытая коробка"],
  warranty: [
    "Гарантия производителя 1 год",
    "Гарантия производителя 2 года",
    "Без гарантии",
  ],
  hairMaterial: ["Saran", "Nylon", "Канэкалон", "Хлопок"],
  eyelashes: ["Нарисованные", "Вклеенные", "Вросшие"],
  sculpt: [],
  bodyType: ["GlamFlex body Ver 01", "Made to Move", "Standard"],
  fashion: [],
  accessories: [],
};

/** Строки для первичного заполнения таблицы SpecOption */
export function defaultSpecOptionRows(): Array<{
  field: SpecOptionField;
  value: string;
  parentField: string;
  parentValue: string;
  sort: number;
}> {
  const rows: Array<{
    field: SpecOptionField;
    value: string;
    parentField: string;
    parentValue: string;
    sort: number;
  }> = [];
  for (const field of SPEC_OPTION_FIELD_KEYS) {
    const parentField = SPEC_OPTION_FIELDS[field].parentField ?? "";
    DEFAULT_VALUES[field].forEach((item, index) => {
      const [value, parentValue] = typeof item === "string" ? [item, ""] : item;
      rows.push({ field, value, parentField, parentValue, sort: index });
    });
  }
  return rows;
}

/** Разложить плоский список по ключам характеристик */
export function groupSpecOptions(
  items: SpecOptionItem[]
): Record<string, SpecOptionItem[]> {
  const grouped: Record<string, SpecOptionItem[]> = {};
  for (const item of items) {
    (grouped[item.field] ??= []).push(item);
  }
  for (const field of Object.keys(grouped)) {
    grouped[field].sort((a, b) => a.sort - b.sort || a.value.localeCompare(b.value, "ru"));
  }
  return grouped;
}
