"use client";

// Сводка «Заказы покупателей»: суммарные количества позиций из заказов сайта.
// Отменённые заказы без предоплаты не учитываются. Список по алфавиту;
// живой поиск и фильтры по полям таблицы / площадке / количеству.

import { useEffect, useMemo, useState } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, useAdminTheme } from "@/lib/admin-theme";

interface CustomerOrderCode {
  key: string;
  label: string;
  values: string[];
}

interface CustomerOrderPosition {
  productId: number;
  name: string;
  codes: CustomerOrderCode[];
  quantity: number;
}

type SearchField = "all" | "name" | "codes" | "quantity";
type QuantityFilter = "all" | "2" | "5" | "10";

function codesText(item: CustomerOrderPosition): string {
  return item.codes
    .map((code) => `${code.label} ${code.key} ${code.values.join(" ")}`)
    .join(" ");
}

export function CustomerOrdersView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [data, setData] = useState<CustomerOrderPosition[] | null>(null);
  const [error, setError] = useState(false);

  const [search, setSearch] = useState("");
  const [searchField, setSearchField] = useState<SearchField>("all");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [quantityFilter, setQuantityFilter] = useState<QuantityFilter>("all");

  useEffect(() => {
    fetch("/api/admin/customer-orders", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then((body: { items: CustomerOrderPosition[] }) => setData(body.items))
      .catch(() => setError(true));
  }, []);

  const platformOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of data ?? []) {
      for (const code of item.codes) {
        if (!map.has(code.key)) map.set(code.key, code.label);
      }
    }
    return [...map.entries()]
      .map(([key, label]) => ({ key, label }))
      .sort((a, b) => a.label.localeCompare(b.label, "ru"));
  }, [data]);

  const hasEmptyCodes = useMemo(
    () => (data ?? []).some((item) => item.codes.length === 0),
    [data],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const minQuantity = quantityFilter === "all" ? 0 : Number(quantityFilter);
    return (data ?? []).filter((item) => {
      if (minQuantity > 0 && item.quantity < minQuantity) return false;
      if (platformFilter === "none" && item.codes.length > 0) return false;
      if (
        platformFilter !== "all" &&
        platformFilter !== "none" &&
        !item.codes.some((code) => code.key === platformFilter)
      ) {
        return false;
      }
      if (!query) return true;
      const numericQuery = /^\d+$/.test(query);
      if (searchField === "name") return item.name.toLowerCase().includes(query);
      if (searchField === "codes") return codesText(item).toLowerCase().includes(query);
      if (searchField === "quantity") {
        return numericQuery && item.quantity === Number(query);
      }
      return (
        item.name.toLowerCase().includes(query) ||
        codesText(item).toLowerCase().includes(query) ||
        String(item.quantity).includes(query)
      );
    });
  }, [data, search, searchField, platformFilter, quantityFilter]);

  const totalQuantity = useMemo(
    () => filtered.reduce((sum, item) => sum + item.quantity, 0),
    [filtered],
  );

  const activeFilters =
    search.trim() !== "" ||
    searchField !== "all" ||
    platformFilter !== "all" ||
    quantityFilter !== "all";

  const resetFilters = () => {
    setSearch("");
    setSearchField("all");
    setPlatformFilter("all");
    setQuantityFilter("all");
  };

  const { page, card, input, secondary } = adminStyles(p);
  const inputStyle: React.CSSProperties = {
    ...input,
    height: 36,
    padding: "0 10px",
    borderRadius: 8,
  };
  const quantityBadge: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    minWidth: 40,
    padding: "4px 10px",
    borderRadius: 8,
    background: "rgba(204, 0, 0, 0.16)",
    color: p.accent,
    fontWeight: 700,
    whiteSpace: "nowrap",
    fontVariantNumeric: "tabular-nums",
  };
  const summaryChip: React.CSSProperties = {
    padding: "6px 12px",
    borderRadius: 8,
    background: dark ? "rgba(255, 255, 255, 0.07)" : "#f3f3f3",
    color: p.muted,
    fontSize: 14,
  };
  const codeChip: React.CSSProperties = {
    display: "inline-flex",
    alignItems: "center",
    padding: "3px 9px",
    borderRadius: 999,
    background: dark ? "rgba(255, 255, 255, 0.08)" : "#f0f0f0",
    color: p.text,
    fontSize: 13,
    whiteSpace: "nowrap",
  };

  return (
    <main style={page}>
      <AdminHeader
        title="Заказы покупателей"
        back={{ href: "/", label: "← Заказы" }}
        extra={
          <span style={{ color: p.muted, fontSize: 13 }}>
            Позиции из заказов сайта, кроме отменённых без предоплаты
          </span>
        }
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      {error ? (
        <section style={card}>
          <p style={{ margin: 0, color: "#A80000" }}>
            Не удалось загрузить заказы покупателей.
          </p>
        </section>
      ) : data === null ? (
        <section style={card}>
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        </section>
      ) : (
        <>
          <section
            style={{
              ...card,
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Живой поиск по позициям…"
              aria-label="Поиск по заказам покупателей"
              style={{ ...inputStyle, width: 240 }}
            />
            <select
              value={searchField}
              onChange={(event) => setSearchField(event.target.value as SearchField)}
              aria-label="Поле поиска"
              style={inputStyle}
            >
              <option value="all">Все поля</option>
              <option value="name">Английское название</option>
              <option value="codes">Код площадок</option>
              <option value="quantity">Количество</option>
            </select>
            <select
              value={platformFilter}
              onChange={(event) => setPlatformFilter(event.target.value)}
              aria-label="Фильтр по площадке"
              style={inputStyle}
            >
              <option value="all">Все площадки</option>
              {platformOptions.map((platform) => (
                <option key={platform.key} value={platform.key}>
                  {platform.label}
                </option>
              ))}
              {hasEmptyCodes ? <option value="none">Без кодов</option> : null}
            </select>
            <select
              value={quantityFilter}
              onChange={(event) => setQuantityFilter(event.target.value as QuantityFilter)}
              aria-label="Фильтр по количеству"
              style={inputStyle}
            >
              <option value="all">Любое количество</option>
              <option value="2">от 2</option>
              <option value="5">от 5</option>
              <option value="10">от 10</option>
            </select>
            {activeFilters ? (
              <button type="button" onClick={resetFilters} style={secondary}>
                Сбросить
              </button>
            ) : null}
            <span style={{ marginLeft: "auto", fontSize: 13, color: p.muted }}>
              Показано {filtered.length} из {data.length}
            </span>
          </section>

          <section style={{ ...card, display: "grid", gap: 14 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <span style={summaryChip}>
                Позиций: <strong>{filtered.length}</strong>
              </span>
              <span style={summaryChip}>
                Единиц: <strong>{totalQuantity}</strong>
              </span>
            </div>

            {data.length === 0 ? (
              <p style={{ margin: 0, color: p.muted }}>Заказов покупателей нет.</p>
            ) : filtered.length === 0 ? (
              <p style={{ margin: 0, color: p.muted }}>
                Ничего не найдено по выбранным фильтрам.
              </p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                  <thead>
                    <tr style={{ textAlign: "left", color: p.muted }}>
                      <th style={{ padding: "6px 8px" }}>Английское название</th>
                      <th style={{ padding: "6px 8px" }}>Код площадок</th>
                      <th style={{ padding: "6px 8px", textAlign: "right" }}>Количество</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((item) => (
                      <tr
                        key={item.productId}
                        style={{ borderTop: `1px solid ${p.rowBorder}` }}
                      >
                        <td
                          style={{
                            padding: "10px 8px",
                            fontWeight: 600,
                            overflowWrap: "anywhere",
                          }}
                        >
                          {item.name}
                        </td>
                        <td style={{ padding: "10px 8px" }}>
                          {item.codes.length === 0 ? (
                            <span style={{ color: p.muted }}>—</span>
                          ) : (
                            <span
                              style={{
                                display: "flex",
                                gap: 6,
                                flexWrap: "wrap",
                              }}
                            >
                              {item.codes.map((code) => (
                                <span key={code.key} style={codeChip}>
                                  {code.label} {code.values.join(", ")}
                                </span>
                              ))}
                            </span>
                          )}
                        </td>
                        <td style={{ padding: "10px 8px", textAlign: "right" }}>
                          <span style={quantityBadge}>{item.quantity}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
