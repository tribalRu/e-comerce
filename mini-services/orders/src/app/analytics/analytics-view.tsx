"use client";

// Аналитика в админке orders: заказанные позиции и география доставки
// отдельными экранами. Данные - GET /api/admin/analytics;
// заказы «Отменён» и «Доставлен» не в счёте.

import { useEffect, useMemo, useState } from "react";
import { useAdminTheme } from "@/lib/admin-theme";
import { matchesQuery, queryWords } from "@/lib/analytics-search";
import { AnalyticsMap } from "./analytics-map";

interface AnalyticsItem {
  productId: number;
  name: string;
  quantity: number;
}

interface Destination {
  place: string;
  region: string;
  count: number;
  lat: number | null;
  lon: number | null;
}

interface AnalyticsData {
  items: AnalyticsItem[];
  destinations: Destination[];
}

type SortMode = "name" | "count";

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Подсветка совпадений поиска в названии товара (слова ищутся по подстроке)
function HighlightedName({
  name,
  query,
  color,
}: {
  name: string;
  query: string;
  color: string;
}) {
  const words = queryWords(query);
  if (words.length === 0) return <>{name}</>;
  const pattern = new RegExp(`(${words.map(escapeRegExp).join("|")})`, "gi");
  return (
    <>
      {name.split(pattern).map((part, index) =>
        index % 2 === 1 ? (
          <mark key={index} style={{ background: "none", color, fontWeight: 700 }}>
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

export function AnalyticsView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState<"positions" | "geography">("positions");
  const [sort, setSort] = useState<SortMode>("name");
  // Поиск по ассортименту: query - в поле, debouncedQuery - после паузы в наборе
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    fetch("/api/admin/analytics", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((body: AnalyticsData) => setData(body))
      .catch(() => setError(true));
  }, []);

  // Мгновенная фильтрация с паузой: список обновляется после 250 мс без ввода
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Точки карты: только места с координатами; массив стабилен между рендерами
  const mapPoints = useMemo(
    () =>
      (data?.destinations ?? []).flatMap((destination) =>
        destination.lat !== null && destination.lon !== null
          ? [
              {
                place: destination.place,
                count: destination.count,
                lat: destination.lat,
                lon: destination.lon,
              },
            ]
          : [],
      ),
    [data],
  );

  // Список городов: по алфавиту или по количеству заказов (убывание)
  const sortedDestinations = useMemo(() => {
    const list = [...(data?.destinations ?? [])];
    if (sort === "count") {
      return list.sort(
        (a, b) => b.count - a.count || a.place.localeCompare(b.place, "ru"),
      );
    }
    return list.sort((a, b) => a.place.localeCompare(b.place, "ru"));
  }, [data, sort]);

  const filteredItems = useMemo(
    () => (data?.items ?? []).filter((item) => matchesQuery(item.name, debouncedQuery)),
    [data, debouncedQuery],
  );

  const totalQuantity = filteredItems.reduce((sum, item) => sum + item.quantity, 0);

  const card: React.CSSProperties = {
    background: p.card,
    border: `1px solid ${p.border}`,
    borderRadius: 12,
    padding: 16,
    color: p.text,
  };
  const button: React.CSSProperties = {
    height: 38,
    padding: "0 16px",
    border: `1px solid ${p.inputBorder}`,
    borderRadius: 8,
    background: p.secondaryBg,
    color: p.secondaryText,
    fontWeight: 600,
    fontSize: 14,
    cursor: "pointer",
    textDecoration: "none",
    display: "inline-flex",
    alignItems: "center",
  };
  const activeTab: React.CSSProperties = {
    ...button,
    background: "#CC0000",
    borderColor: "#CC0000",
    color: "#fff",
  };
  const input: React.CSSProperties = {
    height: 34,
    padding: "0 10px",
    border: `1px solid ${p.inputBorder}`,
    borderRadius: 8,
    fontSize: 13,
    background: p.inputBg,
    color: p.inputText,
  };
  const counterCircle: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 28,
    height: 28,
    padding: "0 6px",
    borderRadius: 999,
    background: "#CC0000",
    color: "#fff",
    fontSize: 12,
    fontWeight: 700,
    boxSizing: "border-box",
    flexShrink: 0,
  };
  const sectionHint: React.CSSProperties = { margin: "0 0 12px", color: p.muted, fontSize: 13 };
  const summaryChip: React.CSSProperties = {
    padding: "6px 12px",
    borderRadius: 8,
    background: dark ? "rgba(255, 255, 255, 0.07)" : "#f3f3f3",
    color: p.muted,
    fontSize: 14,
  };
  const quantityBadge: React.CSSProperties = {
    padding: "4px 10px",
    borderRadius: 8,
    background: "rgba(204, 0, 0, 0.16)",
    color: p.accent,
    fontWeight: 700,
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
  };

  return (
    <main
      style={{
        padding: 24,
        display: "grid",
        gap: 16,
        alignContent: "start",
        minHeight: "100vh",
        boxSizing: "border-box",
        background: p.page,
        color: p.text,
      }}
    >
      <header style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <a href="/" style={button}>
          ← Заказы
        </a>
        <h1 style={{ fontSize: 22, margin: 0 }}>Аналитика</h1>
        <button
          type="button"
          onClick={() => setTab("positions")}
          style={tab === "positions" ? activeTab : button}
        >
          Ассортимент
        </button>
        <button
          type="button"
          onClick={() => setTab("geography")}
          style={tab === "geography" ? activeTab : button}
        >
          Карта доставки
        </button>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Переключить тему"
          style={{ ...button, width: 38, padding: 0, fontSize: 16, justifyContent: "center", marginLeft: "auto" }}
        >
          {dark ? "☀️" : "🌙"}
        </button>
      </header>

      {error ? (
        <section style={card}>
          <p style={{ margin: 0, color: "#A80000" }}>Не удалось загрузить аналитику.</p>
        </section>
      ) : data === null ? (
        <section style={card}>
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        </section>
      ) : tab === "positions" ? (
        <section style={card}>
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 16,
              flexWrap: "wrap",
            }}
          >
            <div>
              <h2 style={{ margin: 0, fontSize: 18 }}>Заказано покупателями</h2>
              <p style={{ ...sectionHint, margin: "4px 0 0" }}>
                Активные заказы, без «Отменён» и «Доставлен»
              </p>
            </div>
            <div style={{ position: "relative", width: "min(420px, 100%)" }}>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Поиск по названию товара"
                aria-label="Поиск по названию товара"
                style={{
                  ...input,
                  width: "100%",
                  height: 42,
                  fontSize: 15,
                  paddingRight: 34,
                  boxSizing: "border-box",
                }}
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setDebouncedQuery("");
                  }}
                  aria-label="Очистить поиск"
                  style={{
                    position: "absolute",
                    right: 6,
                    top: "50%",
                    transform: "translateY(-50%)",
                    border: "none",
                    background: "none",
                    color: p.muted,
                    cursor: "pointer",
                    fontSize: 18,
                    lineHeight: 1,
                    padding: 4,
                  }}
                >
                  ×
                </button>
              ) : null}
            </div>
          </div>

          <div style={{ display: "flex", gap: 8, margin: "14px 0" }}>
            <span style={summaryChip}>
              Позиций:{" "}
              <strong>
                {filteredItems.length}
                {debouncedQuery ? ` из ${data.items.length}` : ""}
              </strong>
            </span>
            <span style={summaryChip}>
              Единиц: <strong>{totalQuantity}</strong>
            </span>
          </div>

          {filteredItems.length === 0 ? (
            <p style={{ margin: 0, color: p.muted }}>
              {debouncedQuery
                ? `Ничего не найдено по запросу “${debouncedQuery}”`
                : "Заказанных позиций нет."}
            </p>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {filteredItems.map((item) => (
                <div
                  key={item.productId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "14px 16px",
                    borderRadius: 10,
                    border: `1px solid ${p.border}`,
                    fontSize: 15,
                  }}
                >
                  <svg
                    width={22}
                    height={22}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    style={{ flexShrink: 0, color: p.muted }}
                  >
                    <path d="m7.5 4.27 9 5.15" />
                    <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
                    <path d="m3.3 7 8.7 5 8.7-5" />
                    <path d="M12 22V12" />
                  </svg>
                  <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>
                    <HighlightedName name={item.name} query={debouncedQuery} color={p.accent} />
                  </span>
                  <span style={quantityBadge}>× {item.quantity}</span>
                </div>
              ))}
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              marginTop: 12,
              paddingTop: 12,
              borderTop: `1px solid ${p.border}`,
              fontSize: 15,
            }}
          >
            <span style={{ color: p.muted }}>Итого</span>
            <strong>{totalQuantity} шт.</strong>
          </div>
        </section>
      ) : (
        // Экран карты: слева города, справа карта на всю оставшуюся область
        <section
          style={{
            ...card,
            padding: 0,
            overflow: "hidden",
            height: "calc(100vh - 150px)",
            minHeight: 420,
            display: "grid",
            gridTemplateColumns: "minmax(220px, 300px) 1fr",
          }}
        >
          <aside
            style={{
              borderRight: `1px solid ${p.border}`,
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
            }}
          >
            <div
              style={{
                padding: 12,
                display: "grid",
                gap: 8,
                borderBottom: `1px solid ${p.border}`,
              }}
            >
              <strong style={{ fontSize: 14 }}>Города доставки</strong>
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortMode)}
                aria-label="Сортировка городов"
                style={input}
              >
                <option value="name">По алфавиту</option>
                <option value="count">По количеству</option>
              </select>
              <span style={{ fontSize: 12, color: p.muted }}>
                Координаты от Яндекс Геокодера; места без координат остаются в списке.
              </span>
            </div>
            {sortedDestinations.length === 0 ? (
              <p style={{ margin: 0, padding: 12, color: p.muted }}>Доставок нет.</p>
            ) : (
              <ul
                style={{
                  listStyle: "none",
                  margin: 0,
                  padding: 8,
                  overflowY: "auto",
                  display: "grid",
                  gap: 4,
                  alignContent: "start",
                  minHeight: 0,
                }}
              >
                {sortedDestinations.map((destination) => (
                  <li
                    key={`${destination.place}|${destination.region}`}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      padding: "6px 8px",
                      borderRadius: 8,
                      border: `1px solid ${p.border}`,
                      fontSize: 14,
                    }}
                  >
                    <span style={counterCircle}>{destination.count}</span>
                    <span style={{ display: "grid", minWidth: 0 }}>
                      <span style={{ overflowWrap: "anywhere" }}>{destination.place}</span>
                      {destination.region && destination.region !== destination.place ? (
                        <span style={{ color: p.muted, fontSize: 12 }}>
                          {destination.region}
                        </span>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </aside>
          <div style={{ minHeight: 0, position: "relative" }}>
            {mapPoints.length > 0 ? (
              <AnalyticsMap points={mapPoints} />
            ) : (
              <p style={{ margin: 0, padding: 16, color: p.muted }}>
                Нет координат для карты.
              </p>
            )}
          </div>
        </section>
      )}
    </main>
  );
}
