// Временный смоук-тест характеристик карточки: PUT /api/products/[id] со specs
// (имперские → метрические конверсия на сервере) и sourceCodes, отрицательные
// проверки и восстановление исходного состояния. Запуск: node scripts/specs-smoke.js
// (порт переопределяется переменной BASE: $env:BASE='http://localhost:3001')
const BASE = process.env.BASE ?? "http://localhost:3001";
const ID = 15;

let failures = 0;
function check(name, condition, detail) {
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${condition ? "" : ` — ${JSON.stringify(detail)}`}`);
  if (!condition) failures += 1;
}

async function put(body) {
  const res = await fetch(`${BASE}/api/products/${ID}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  let json = null;
  try {
    json = await res.json();
  } catch {}
  return { status: res.status, json };
}

async function main() {
  // Исходное состояние товара (для восстановления)
  const res = await fetch(`${BASE}/api/products/${ID}`);
  if (!res.ok) throw new Error(`GET /api/products/${ID} ${res.status}`);
  const original = await res.json();

  // 1. PUT specs: имперские единицы + строки/списки/булевы + коды площадок.
  //    Сервер обязан пересчитать метрические из имперских (каноничное хранилище)
  const r1 = await put({
    specs: {
      dollType: "Кукла моды",
      theme: ["Мода", "Подиум"],
      chokingHazard: true,
      pieces: 14,
      ageMaxYears: 13,
      highlights: ["Глазки открываются", "Расчёска в комплекте"],
      dimensions: { heightIn: 24, widthIn: 8, depthIn: 6 },
      weightLb: 1,
      weightOz: 2,
    },
    sourceCodes: {
      amazon: "B08XYZ1234",
      target: "091-47-0001",
      walmart: "55480142",
      mattel: "HKT36",
      upc: "887961757413",
    },
  });
  check("PUT specs 200", r1.status === 200, r1);
  const specs1 = r1.json && r1.json.specs ? JSON.parse(r1.json.specs) : null;
  const codes1 = r1.json && r1.json.sourceCodes ? JSON.parse(r1.json.sourceCodes) : null;
  check("heightCm из heightIn (24 → 61)", specs1 && specs1.dimensions.heightCm === 61, specs1 && specs1.dimensions);
  check("widthCm из widthIn (8 → 20.3)", specs1 && specs1.dimensions.widthCm === 20.3, specs1 && specs1.dimensions);
  check("depthCm из depthIn (6 → 15.2)", specs1 && specs1.dimensions.depthCm === 15.2, specs1 && specs1.dimensions);
  check("weightKg из lb+oz (1 lb 2 oz → 0.51)", specs1 && specs1.weightKg === 0.51, specs1);
  check("текстовые поля сохранены", specs1 && specs1.dollType === "Кукла моды", specs1);
  check("список theme сохранён", specs1 && Array.isArray(specs1.theme) && specs1.theme.length === 2, specs1 && specs1.theme);
  check("булево chokingHazard=true", specs1 && specs1.chokingHazard === true, specs1);
  check("highlights сохранены", specs1 && specs1.highlights.length === 2, specs1 && specs1.highlights);
  check("коды площадок сохранены", codes1 && codes1.amazon === "B08XYZ1234" && codes1.upc === "887961757413", codes1);

  // 2. Состояние не должно зависеть от endpoint: GET возвращает то же
  const res2 = await fetch(`${BASE}/api/products/${ID}`);
  const data2 = await res2.json();
  const specs2 = data2.specs ? JSON.parse(data2.specs) : null;
  check("GET возвращает specs", !!specs2 && specs2.weightKg === 0.51, specs2);
  check("GET возвращает sourceCodes", data2.sourceCodes && JSON.parse(data2.sourceCodes).mattel === "HKT36", data2.sourceCodes);

  // 3. PUT только metric (без имперских): сохраняются как есть
  const r3 = await put({ specs: { dimensions: { heightCm: 90 }, weightKg: 0.75 } });
  const specs3 = r3.json && r3.json.specs ? JSON.parse(r3.json.specs) : null;
  check("только cm: heightCm=90 без heightIn", specs3 && specs3.dimensions.heightCm === 90 && specs3.dimensions.heightIn === undefined, specs3);
  check("только kg: weightKg=0.75", specs3 && specs3.weightKg === 0.75, specs3);

  // 4. PUT без specs вообще — характеристики не трогаются (partial-семантика)
  const r4 = await put({ stock: original.stock });
  const specs4 = r4.json && r4.json.specs ? JSON.parse(r4.json.specs) : null;
  check("PUT без specs не очищает характеристики", specs4 && specs4.weightKg === 0.75, specs4);

  // 5. Очистка: specs=null → пустая строка
  const r5 = await put({ specs: null, sourceCodes: null });
  check("specs=null очищает (пусто)", r5.json && r5.json.specs === "", r5.json && r5.json.specs);
  check("sourceCodes=null очищает (пусто)", r5.json && r5.json.sourceCodes === "", r5.json && r5.json.sourceCodes);

  // 6. Отрицательные проверки
  const neg1 = await put({ specs: "не объект" });
  check("specs строкой → 400", neg1.status === 400, neg1);
  const neg2 = await put({ specs: { pieces: "много" } });
  check("specs pieces строкой → 400", neg2.status === 400, neg2);
  const neg3 = await put({ specs: { dimensions: { heightIn: 99999 } } });
  check("specs heightIn из диапазона → 400", neg3.status === 400, neg3);
  const neg4 = await put({ specs: { weightOz: 17 } });
  check("specs weightOz > 16 → 400", neg4.status === 400, neg4);
  const neg5 = await put({ specs: { highlights: Array.from({ length: 13 }, (_, i) => `Пункт ${i}`) } });
  check("specs highlights > 12 → 400", neg5.status === 400, neg5);
  const neg6 = await put({ sourceCodes: { amazon: "BAD CODE!" } });
  check("sourceCodes плохой символ → 400", neg6.status === 400, neg6);
  const neg7 = await put({ sourceCodes: { upc: "abc123" } });
  check("sourceCodes upc не цифры → 400", neg7.status === 400, neg7);

  // 7. Восстановление исходного состояния (до теста у товара не было specs)
  const rRestore = await put({
    specs: original.specs || null,
    sourceCodes: original.sourceCodes || null,
    stock: original.stock,
  });
  check("восстановление specs", rRestore.status === 200, rRestore);

  console.log(failures === 0 ? "\nALL PASS" : `\n${failures} FAILURES`);
  if (failures > 0) process.exit(1);
}

main().catch((error) => {
  console.error("SMOKE FAIL", error);
  process.exit(1);
});
