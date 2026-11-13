// Временный сценарий: демо-характеристики и коды площадок для товара 15
// (порт переопределяется переменной BASE: $env:BASE='http://localhost:3001')
const BASE = process.env.BASE ?? "http://localhost:3001";
const specs = {
  dollType: "Игровой набор",
  productLine: "Гардероб",
  theme: ["Мода", "Хранение"],
  material: "Пластик, текстиль",
  ageMaxYears: 12,
  ageGroups: ["Дошкольники", "Младшие школьники"],
  chokingHazard: true,
  pieces: 10,
  batteriesRequired: false,
  collectible: false,
  activity: "Переодевания",
  occasion: ["День рождения", "Новый год"],
  packaging: "Коробка с ручкой",
  warranty: "Гарантия производителя 1 год",
  highlights: [
    "10 нарядов на все случаи — от уютной пижамы до бального платья",
    "Вешалки и коробка для хранения в комплекте",
    "Одежду легко надевать — справится даже маленькая хозяйка",
    "Коробка складывается в чемоданчик — удобно брать в гости",
    "Бесконечные сочетания и первые уроки порядка в гардеробе",
  ],
  dimensions: { heightIn: 9.8, widthIn: 11.8, depthIn: 2.4 },
  weightLb: 1.1,
};
const sourceCodes = {
  amazon: "B08KQ9VP6R",
  target: "091-47-0001",
  walmart: "55480142",
  mattel: "HKT36",
  upc: "887961757413",
};
fetch(`${BASE}/api/products/15`, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ specs, sourceCodes }),
})
  .then((r) => r.json())
  .then((p) => console.log(JSON.stringify({ specs: JSON.parse(p.specs), sourceCodes: JSON.parse(p.sourceCodes) }, null, 1)))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  });
