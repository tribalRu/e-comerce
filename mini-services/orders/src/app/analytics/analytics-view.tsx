"use client";

// Аналитика в админке orders: заказанные позиции и география доставки
// отдельными экранами. Данные - GET /api/admin/analytics;
// заказы «Отменён» и «Доставлен» не в счёте.

import { useEffect, useMemo, useState } from "react";
import { useAdminTheme } from "@/lib/admin-theme";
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

export function AnalyticsView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState<"positions" | "geography">("positions");
  const [sort, setSort] = useState<SortMode>("name");
  // Фильтр ассортимента: id товара строкой ("" - все товары)
  const [productFilter, setProductFilter] = useState("");

  useEffect(() => {
    fetch("/api/admin/analytics", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((body: AnalyticsData) => setData(body))
      .catch(() => setError(true));
  }, []);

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
    () =>
      (data?.items ?? []).filter(
        (item) => !productFilter || String(item.productId) === productFilter,
      ),
    [data, productFilter],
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
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
              marginBottom: 8,
            }}
          >
            <h2 style={{ margin: 0, fontSize: 16 }}>Ассортимент</h2>
            <select
              value={productFilter}
              onChange={(event) => setProductFilter(event.target.value)}
              aria-label="Фильтр по товару"
              style={{ ...input, maxWidth: 320 }}
            >
              <option value="">Все товары</option>
              {(data?.items ?? []).map((item) => (
                <option key={item.productId} value={String(item.productId)}>
                  {item.name}
                </option>
              ))}
            </select>
          </div>
          <p style={sectionHint}>
            Без заказов в статусах «Отменён» и «Доставлен». Позиций: {filteredItems.length},
            единиц: {totalQuantity}.
          </p>
          {filteredItems.length === 0 ? (
            <p style={{ margin: 0, color: p.muted }}>
              {productFilter ? "По фильтру ничего не найдено." : "Заказанных позиций нет."}
            </p>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <thead>
                <tr style={{ textAlign: "left", color: p.muted }}>
                  <th style={{ padding: 6 }}>Товар</th>
                  <th style={{ padding: 6, textAlign: "right" }}>Количество</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((item) => (
                  <tr key={item.productId} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                    <td style={{ padding: 6 }}>{item.name}</td>
                    <td
                      style={{
                        padding: 6,
                        textAlign: "right",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {item.quantity}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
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
