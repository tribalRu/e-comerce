"use client";

// Остатки на складах: таблица остатков, журнал транзакций, форма настройки
// и форма перемещения между складами.

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, formatDateTime, useAdminTheme } from "@/lib/admin-theme";
import type {
  StockTransactionView,
  StockView,
  WarehouseView,
} from "@/lib/admin-types";
import { STOCK_KIND_LABELS } from "@/lib/purchase-ui";

export function StockViewPage() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [warehouses, setWarehouses] = useState<WarehouseView[]>([]);
  const [stocks, setStocks] = useState<StockView[] | null>(null);
  const [transactions, setTransactions] = useState<StockTransactionView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [productId, setProductId] = useState("");
  const [warehouseId, setWarehouseId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [reserved, setReserved] = useState("");
  const [note, setNote] = useState("");

  const [transferProductId, setTransferProductId] = useState("");
  const [fromWarehouseId, setFromWarehouseId] = useState("");
  const [toWarehouseId, setToWarehouseId] = useState("");
  const [transferQuantity, setTransferQuantity] = useState("");
  const [transferNote, setTransferNote] = useState("");

  const load = useCallback(() => {
    setError(null);
    Promise.all([
      fetch("/api/admin/warehouses", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("warehouses")),
      ),
      fetch("/api/admin/stock", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("stock")),
      ),
      fetch("/api/admin/stock?transactions=1&limit=50", { cache: "no-store" }).then((res) =>
        res.ok ? res.json() : Promise.reject(new Error("transactions")),
      ),
    ])
      .then(
        ([warehouseData, stockData, transactionData]: [
          { warehouses: WarehouseView[] },
          { stocks: StockView[] },
          { transactions: StockTransactionView[] },
        ]) => {
          setWarehouses(warehouseData.warehouses);
          setStocks(stockData.stocks);
          setTransactions(transactionData.transactions);
          setWarehouseId((value) => value || warehouseData.warehouses[0]?.id || "");
          setFromWarehouseId((value) => value || warehouseData.warehouses[0]?.id || "");
          setToWarehouseId(
            (value) => value || warehouseData.warehouses[1]?.id || warehouseData.warehouses[0]?.id || "",
          );
        },
      )
      .catch(() => {
        setError("Не удалось загрузить остатки");
        setStocks([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const saveStock = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch("/api/admin/stock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: Number(productId),
        warehouseId,
        quantity: Number(quantity),
        ...(reserved !== "" ? { reserved: Number(reserved) } : {}),
        note: note.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить остаток");
      return;
    }
    setNotice(`Остаток товара #${productId} сохранён`);
    setProductId("");
    setQuantity("");
    setReserved("");
    setNote("");
    load();
  };

  const saveTransfer = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    const response = await fetch("/api/admin/stock/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        productId: Number(transferProductId),
        fromWarehouseId,
        toWarehouseId,
        quantity: Number(transferQuantity),
        note: transferNote.trim(),
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось переместить остаток");
      return;
    }
    setNotice("Остаток перемещён");
    setTransferProductId("");
    setTransferQuantity("");
    setTransferNote("");
    load();
  };

  const { page, card, input, button, secondary } = adminStyles(p);
  const field = { display: "grid", gap: 4, fontSize: 13 } as CSSProperties;
  const labelStyle = { color: p.muted, fontWeight: 600 } as CSSProperties;
  const warehouseName = (id: string) =>
    warehouses.find((warehouse) => warehouse.id === id)?.name ?? id.slice(0, 8);

  return (
    <main style={page}>
      <AdminHeader title="Остатки" current="stock" dark={dark} p={p} toggleTheme={toggleTheme} />

      {error ? <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{error}</p> : null}
      {notice ? (
        <p style={{ ...card, color: "#0f7b3f", margin: 0, padding: 12 }}>{notice}</p>
      ) : null}

      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))" }}>
        <form onSubmit={(event) => void saveStock(event)} style={{ ...card, display: "grid", gap: 10 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Настроить остаток</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 140px" }}>
              <span style={labelStyle}>ID товара сайта</span>
              <input
                value={productId}
                onChange={(event) => setProductId(event.target.value)}
                style={input}
                inputMode="numeric"
                placeholder="15"
                required
              />
            </label>
            <label style={{ ...field, flex: "1 1 180px" }}>
              <span style={labelStyle}>Склад</span>
              <select
                value={warehouseId}
                onChange={(event) => setWarehouseId(event.target.value)}
                style={input}
                required
              >
                <option value="" disabled>
                  Выберите склад
                </option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, width: 120 }}>
              <span style={labelStyle}>Количество</span>
              <input
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
                style={input}
                inputMode="numeric"
                required
              />
            </label>
            <label style={{ ...field, width: 120 }}>
              <span style={labelStyle}>Резерв</span>
              <input
                value={reserved}
                onChange={(event) => setReserved(event.target.value)}
                style={input}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
          </div>
          <label style={field}>
            <span style={labelStyle}>Причина правки</span>
            <input value={note} onChange={(event) => setNote(event.target.value)} style={input} />
          </label>
          <div>
            <button type="submit" style={button} disabled={saving}>
              {saving ? "Сохраняем…" : "Сохранить остаток"}
            </button>
          </div>
        </form>

        <form onSubmit={(event) => void saveTransfer(event)} style={{ ...card, display: "grid", gap: 10 }}>
          <h2 style={{ fontSize: 16, margin: 0 }}>Перемещение между складами</h2>
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ ...field, flex: "1 1 140px" }}>
              <span style={labelStyle}>ID товара сайта</span>
              <input
                value={transferProductId}
                onChange={(event) => setTransferProductId(event.target.value)}
                style={input}
                inputMode="numeric"
                required
              />
            </label>
            <label style={{ ...field, flex: "1 1 180px" }}>
              <span style={labelStyle}>Со склада</span>
              <select
                value={fromWarehouseId}
                onChange={(event) => setFromWarehouseId(event.target.value)}
                style={input}
                required
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, flex: "1 1 180px" }}>
              <span style={labelStyle}>На склад</span>
              <select
                value={toWarehouseId}
                onChange={(event) => setToWarehouseId(event.target.value)}
                style={input}
                required
              >
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ ...field, width: 120 }}>
              <span style={labelStyle}>Количество</span>
              <input
                value={transferQuantity}
                onChange={(event) => setTransferQuantity(event.target.value)}
                style={input}
                inputMode="numeric"
                required
              />
            </label>
          </div>
          <label style={field}>
            <span style={labelStyle}>Комментарий</span>
            <input
              value={transferNote}
              onChange={(event) => setTransferNote(event.target.value)}
              style={input}
            />
          </label>
          <div>
            <button type="submit" style={{ ...secondary, height: 38 }} disabled={saving}>
              Переместить
            </button>
          </div>
        </form>
      </div>

      <section style={{ ...card, overflowX: "auto" }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Остатки по складам</h2>
        {stocks === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : stocks.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Остатков пока нет.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Товар</th>
                <th style={{ padding: 6 }}>Склад</th>
                <th style={{ padding: 6 }}>Количество</th>
                <th style={{ padding: 6 }}>Резерв</th>
                <th style={{ padding: 6 }}>Доступно</th>
              </tr>
            </thead>
            <tbody>
              {stocks.map((stock) => (
                <tr key={stock.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6, fontWeight: 600 }}>#{stock.productId}</td>
                  <td style={{ padding: 6 }}>{stock.warehouse.name}</td>
                  <td style={{ padding: 6 }}>{stock.quantity}</td>
                  <td style={{ padding: 6 }}>{stock.reserved}</td>
                  <td style={{ padding: 6, fontWeight: 600 }}>{stock.available}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section style={{ ...card, overflowX: "auto" }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Журнал изменений</h2>
        {transactions.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Записей нет.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Дата</th>
                <th style={{ padding: 6 }}>Товар</th>
                <th style={{ padding: 6 }}>Склад</th>
                <th style={{ padding: 6 }}>Изменение</th>
                <th style={{ padding: 6 }}>Операция</th>
                <th style={{ padding: 6 }}>Комментарий</th>
              </tr>
            </thead>
            <tbody>
              {transactions.map((transaction) => (
                <tr key={transaction.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                    {formatDateTime(transaction.createdAt)}
                  </td>
                  <td style={{ padding: 6 }}>#{transaction.productId}</td>
                  <td style={{ padding: 6 }}>{warehouseName(transaction.warehouseId)}</td>
                  <td style={{ padding: 6, fontWeight: 600 }}>
                    {transaction.delta > 0 ? `+${transaction.delta}` : transaction.delta}
                  </td>
                  <td style={{ padding: 6 }}>
                    {STOCK_KIND_LABELS[transaction.kind] ?? transaction.kind}
                  </td>
                  <td style={{ padding: 6 }}>{transaction.note || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
