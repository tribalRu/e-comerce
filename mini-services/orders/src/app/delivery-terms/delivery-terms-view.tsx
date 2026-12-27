"use client";

// Справочник сроков доставки: список строк (ТК, регион, город, дни),
// добавление, правка и удаление. Ручная правка помечает строку manual,
// auto-строки уточняются по доставленным заказам.

import { useCallback, useEffect, useRef, useState } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, useAdminTheme } from "@/lib/admin-theme";
import { groupDeliveryTerms } from "@/lib/delivery-term-groups";

interface Term {
  id: string;
  carrier: string;
  region: string;
  city: string;
  days: number;
  source: string;
  samples: number;
}

interface TermsPayload {
  terms: Term[];
  regions: string[];
  cities: string[];
}

const CARRIERS: [string, string][] = [
  ["post", "Почта России"],
  ["yandex", "Яндекс Доставка"],
  ["ozon", "OZON Доставка"],
];

const CARRIER_LOGOS: Record<string, string> = {
  post: "/icons/delivery-russian-post.svg",
  yandex: "/icons/delivery-yandex_icon.svg",
  ozon: "/icons/delivery-ozon.svg",
};

const CITY_ROW_GRID =
  "minmax(140px, 1.1fr) repeat(3, minmax(180px, 1fr))";

function PencilIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14" />
      <path d="M5 12h14" />
    </svg>
  );
}

/** Внешние подсказки области/города из Геосаджеста (через сайт), с задержкой ввода. */
function useRemoteSuggestions(kind: "region" | "city", query: string): string[] {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      setSuggestions([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(
        `/api/admin/delivery-terms/suggest?kind=${kind}&query=${encodeURIComponent(text)}`,
        { signal: controller.signal, cache: "no-store" },
      )
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { suggestions?: string[] } | null) => {
          if (!controller.signal.aborted) setSuggestions(data?.suggestions ?? []);
        })
        .catch(() => {
          if (!controller.signal.aborted) setSuggestions([]);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [kind, query]);
  return suggestions;
}

/** Варианты для datalist: внешние подсказки первыми, затем накопленные локально. */
function mergeOptions(local: string[], remote: string[]): string[] {
  const seen = new Map<string, string>();
  for (const value of [...remote, ...local]) {
    const key = value.toLowerCase();
    if (!seen.has(key)) seen.set(key, value);
  }
  return [...seen.values()];
}

export function DeliveryTermsView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [terms, setTerms] = useState<Term[] | null>(null);
  const [regions, setRegions] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [carrier, setCarrier] = useState("post");
  const [region, setRegion] = useState("");
  const [city, setCity] = useState("");
  const [days, setDays] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [geocodedRegions, setGeocodedRegions] = useState<string[]>([]);
  const { page, card, input, button, secondary } = adminStyles(p);
  const remoteRegions = useRemoteSuggestions("region", region);
  const remoteCities = useRemoteSuggestions("city", city);
  const lookupTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lookupSeq = useRef(0);
  const daysRef = useRef<HTMLInputElement | null>(null);
  // Регион, подставленный геокодером, обновляется при смене города; ручной - нет
  const regionAuto = useRef(false);
  const regionRef = useRef(region);
  regionRef.current = region;

  useEffect(
    () => () => {
      if (lookupTimer.current) clearTimeout(lookupTimer.current);
    },
    [],
  );

  const apply = (data: TermsPayload) => {
    setTerms(data.terms);
    setRegions(data.regions);
    setCities(data.cities);
    setError(null);
  };

  // Область по городу через геокодер сайта - как в форме адреса ЛК
  const lookupRegion = async (cityValue: string) => {
    const cityText = cityValue.trim();
    if (cityText.length < 3) return;
    const seq = ++lookupSeq.current;
    const response = await fetch(
      `/api/admin/delivery-terms/lookup?city=${encodeURIComponent(cityText)}`,
      { cache: "no-store" },
    ).catch(() => null);
    if (!response?.ok || seq !== lookupSeq.current) return;
    const data = (await response.json().catch(() => null)) as
      | { found?: boolean; region?: string; regionOptions?: string[] }
      | null;
    if (!data?.found || seq !== lookupSeq.current) return;
    const options = Array.isArray(data.regionOptions) ? data.regionOptions : [];
    setGeocodedRegions(options);
    const detected = data.region || options[0] || "";
    if (detected && (!regionRef.current.trim() || regionAuto.current)) {
      regionAuto.current = true;
      setRegion(detected);
    }
  };

  const scheduleRegionLookup = (cityValue: string) => {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    setGeocodedRegions([]);
    if (cityValue.trim().length < 3) {
      lookupTimer.current = null;
      return;
    }
    lookupTimer.current = setTimeout(() => {
      lookupTimer.current = null;
      void lookupRegion(cityValue);
    }, 500);
  };

  const load = useCallback(() => {
    fetch("/api/admin/delivery-terms", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then(apply)
      .catch(() => setError("Не удалось загрузить справочник сроков"));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    lookupTimer.current = null;
    lookupSeq.current += 1;
    regionAuto.current = false;
    setGeocodedRegions([]);
    setEditingId(null);
    setCarrier("post");
    setRegion("");
    setCity("");
    setDays("");
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsedDays = Number(days);
    if (!region.trim() || !city.trim() || !Number.isInteger(parsedDays) || parsedDays < 0) {
      setError("Укажите регион, город и целое число дней");
      return;
    }
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch(
        editingId ? `/api/admin/delivery-terms/${editingId}` : "/api/admin/delivery-terms",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            carrier,
            region: region.trim(),
            city: city.trim(),
            days: parsedDays,
          }),
        },
      );
      const data = (await res.json().catch(() => null)) as
        | (Partial<TermsPayload> & { error?: string })
        | null;
      if (!res.ok || !data?.terms || !data.regions || !data.cities) {
        setError(data?.error ?? "Не удалось сохранить срок");
        return;
      }
      apply({ terms: data.terms, regions: data.regions, cities: data.cities });
      resetForm();
    } catch {
      setError("Не удалось сохранить срок");
    } finally {
      setBusy(false);
    }
  };

  // Добавление срока для ТК из строки города: город и регион уже заполнены,
  // остаётся ввести только количество дней
  const startAdd = (carrierValue: string, cityName: string, regionName: string) => {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    lookupTimer.current = null;
    lookupSeq.current += 1;
    regionAuto.current = false;
    setGeocodedRegions([]);
    setEditingId(null);
    setCarrier(carrierValue);
    setRegion(regionName);
    setCity(cityName);
    setDays("");
    setError(null);
    setTimeout(() => {
      daysRef.current?.focus();
      daysRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 0);
  };

  const startEdit = (term: Term) => {
    if (lookupTimer.current) clearTimeout(lookupTimer.current);
    lookupTimer.current = null;
    lookupSeq.current += 1;
    regionAuto.current = false;
    setGeocodedRegions([]);
    setEditingId(term.id);
    setCarrier(term.carrier);
    setRegion(term.region);
    setCity(term.city);
    setDays(String(term.days));
    setError(null);
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/delivery-terms/${id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => null)) as
        | (Partial<TermsPayload> & { error?: string })
        | null;
      if (!res.ok || !data?.terms || !data.regions || !data.cities) {
        setError(data?.error ?? "Не удалось удалить срок");
        return;
      }
      apply({ terms: data.terms, regions: data.regions, cities: data.cities });
      if (editingId === id) resetForm();
    } catch {
      setError("Не удалось удалить срок");
    } finally {
      setBusy(false);
    }
  };

  const groupedTerms = terms ? groupDeliveryTerms(terms) : [];

  return (
    <main style={page}>
      <AdminHeader
        title="Сроки доставки по ТК"
        back={{ href: "/", label: "← Заказы" }}
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      <section style={{ ...card, display: "grid", gap: 12 }}>
        <form onSubmit={(event) => void submit(event)} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <select
            value={carrier}
            onChange={(event) => setCarrier(event.target.value)}
            aria-label="Транспортная компания"
            style={{ ...input, width: 170 }}
          >
            {CARRIERS.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <input
            value={city}
            onChange={(event) => {
              setCity(event.target.value);
              scheduleRegionLookup(event.target.value);
            }}
            onBlur={() => {
              // Город введён, а область пуста - уточняем сразу при уходе с поля
              if (city.trim().length >= 3 && !region.trim()) {
                if (lookupTimer.current) clearTimeout(lookupTimer.current);
                void lookupRegion(city);
              }
            }}
            placeholder="Город"
            aria-label="Город"
            list="delivery-term-cities"
            maxLength={200}
            style={{ ...input, flex: 1, minWidth: 140 }}
          />
          <datalist id="delivery-term-cities">
            {mergeOptions(cities, remoteCities).map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <input
            value={region}
            onChange={(event) => {
              regionAuto.current = false;
              setRegion(event.target.value);
            }}
            placeholder="Регион, например Омская область"
            aria-label="Регион"
            list="delivery-term-regions"
            maxLength={200}
            style={{ ...input, flex: 1, minWidth: 180 }}
          />
          <datalist id="delivery-term-regions">
            {mergeOptions(regions, [...geocodedRegions, ...remoteRegions]).map((value) => (
              <option key={value} value={value} />
            ))}
          </datalist>
          <input
            ref={daysRef}
            value={days}
            onChange={(event) => setDays(event.target.value)}
            placeholder="Дней"
            aria-label="Срок в днях"
            inputMode="numeric"
            style={{ ...input, width: 90 }}
          />
          <button type="submit" disabled={busy} style={{ ...button, opacity: busy ? 0.6 : 1 }}>
            {editingId ? "Сохранить" : "Добавить"}
          </button>
          {editingId ? (
            <button type="button" onClick={resetForm} style={{ ...secondary }}>
              Отмена
            </button>
          ) : null}
        </form>
        <span style={{ color: p.muted, fontSize: 13 }}>
          Сроки для сайта и гостевого расчёта. Ручные строки не перезаписываются авто-уточнением.
        </span>
        {error ? <p style={{ margin: 0, color: "#A80000" }}>{error}</p> : null}
      </section>

      <section style={{ ...card }}>
        {terms === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : terms.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Строк пока нет — добавьте первую выше.</p>
        ) : (
          <div style={{ display: "grid", gap: 20 }}>
            {groupedTerms.map((regionGroup) => (
              <section
                key={regionGroup.region}
                style={{ display: "grid", gap: 8 }}
              >
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
                  {regionGroup.region}
                </h3>
                <div style={{ overflowX: "auto" }}>
                  <div
                    style={{
                      display: "grid",
                      gap: 8,
                      minWidth: 760,
                      paddingLeft: 14,
                      borderLeft: `2px solid ${p.border}`,
                    }}
                  >
                    {regionGroup.cities.map((cityGroup) => (
                      <div
                        key={cityGroup.city}
                        style={{
                          display: "grid",
                          gridTemplateColumns: CITY_ROW_GRID,
                          gap: 8,
                          alignItems: "center",
                          padding: "8px 12px",
                          border: `1px solid ${p.border}`,
                          borderRadius: 10,
                        }}
                      >
                        <strong style={{ fontSize: 14 }}>{cityGroup.city}</strong>
                        {CARRIERS.map(([value, label]) => {
                          const term = cityGroup.terms.find(
                            (row) => row.carrier === value,
                          );
                          if (!term) {
                            return (
                              <button
                                key={value}
                                type="button"
                                onClick={() =>
                                  startAdd(value, cityGroup.city, regionGroup.region)
                                }
                                aria-label={`Добавить срок ${label} для города ${cityGroup.city}`}
                                title={`Добавить срок: ${label} — ${cityGroup.city}`}
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 4,
                                  width: "fit-content",
                                  height: 30,
                                  padding: "0 8px",
                                  border: `1px dashed ${p.inputBorder}`,
                                  borderRadius: 8,
                                  background: "transparent",
                                  color: p.muted,
                                  cursor: "pointer",
                                }}
                              >
                                <img
                                  src={CARRIER_LOGOS[value]}
                                  alt=""
                                  width={22}
                                  height={22}
                                  style={{
                                    width: 22,
                                    height: 22,
                                    objectFit: "contain",
                                    opacity: 0.45,
                                    flexShrink: 0,
                                  }}
                                />
                                <PlusIcon />
                              </button>
                            );
                          }
                          return (
                            <div
                              key={value}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                                flexWrap: "wrap",
                              }}
                            >
                              <img
                                src={CARRIER_LOGOS[value]}
                                alt={label}
                                title={label}
                                width={24}
                                height={24}
                                style={{
                                  width: 24,
                                  height: 24,
                                  objectFit: "contain",
                                  flexShrink: 0,
                                }}
                              />
                              <span style={{ fontWeight: 700 }}>{term.days} дн.</span>
                              <span style={{ color: p.muted, fontSize: 12 }}>
                                {term.source === "manual"
                                  ? "вручную"
                                  : `авто (${term.samples})`}
                              </span>
                              <button
                                type="button"
                                onClick={() => startEdit(term)}
                                disabled={busy}
                                aria-label={`Изменить срок ${label} для города ${cityGroup.city}`}
                                title={`Изменить срок: ${label} — ${cityGroup.city}`}
                                style={{
                                  ...secondary,
                                  width: 30,
                                  height: 30,
                                  padding: 0,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  flexShrink: 0,
                                }}
                              >
                                <PencilIcon />
                              </button>
                              <button
                                type="button"
                                onClick={() => void remove(term.id)}
                                disabled={busy}
                                aria-label={`Удалить срок ${label} для города ${cityGroup.city}`}
                                title={`Удалить срок: ${label} — ${cityGroup.city}`}
                                style={{
                                  ...secondary,
                                  width: 30,
                                  height: 30,
                                  padding: 0,
                                  display: "inline-flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  flexShrink: 0,
                                }}
                              >
                                <TrashIcon />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
