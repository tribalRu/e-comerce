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
                <div
                  style={{
                    display: "grid",
                    gap: 10,
                    paddingLeft: 14,
                    borderLeft: `2px solid ${p.border}`,
                  }}
                >
                  {regionGroup.cities.map((cityGroup) => (
                    <div
                      key={cityGroup.city}
                      style={{ display: "grid", gap: 6 }}
                    >
                      <h4 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>
                        {cityGroup.city}
                      </h4>
                      <div style={{ display: "grid", gap: 6, paddingLeft: 12 }}>
                        {cityGroup.terms.map((term) => (
                          <div
                            key={term.id}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 12,
                              padding: "8px 12px",
                              border: `1px solid ${p.border}`,
                              borderRadius: 10,
                              flexWrap: "wrap",
                            }}
                          >
                            <div
                              style={{
                                display: "flex",
                                gap: 10,
                                flexWrap: "wrap",
                                alignItems: "center",
                              }}
                            >
                              <strong style={{ fontSize: 14 }}>
                                {CARRIERS.find(([value]) => value === term.carrier)?.[1] ??
                                  term.carrier}
                              </strong>
                              <span style={{ fontWeight: 600 }}>{term.days} дн.</span>
                              <span style={{ color: p.muted, fontSize: 13 }}>
                                {term.source === "manual"
                                  ? "вручную"
                                  : `авто (заказов: ${term.samples})`}
                              </span>
                            </div>
                            <div style={{ display: "flex", gap: 8 }}>
                              <button
                                type="button"
                                onClick={() => startEdit(term)}
                                disabled={busy}
                                style={{ ...secondary, height: 32, padding: "0 12px" }}
                              >
                                Изменить
                              </button>
                              <button
                                type="button"
                                onClick={() => void remove(term.id)}
                                disabled={busy}
                                style={{ ...secondary, height: 32, padding: "0 12px" }}
                              >
                                Удалить
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
