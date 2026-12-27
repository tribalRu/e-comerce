"use client";

// Админка закупок: вход по паролю (cookie km_admin), список заказов поставщику
// с фильтрами по статусу и поставщику.

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, formatDate, formatUSD, useAdminTheme } from "@/lib/admin-theme";
import type { PurchaseOrderView, SupplierView } from "@/lib/admin-types";
import {
  ORDER_STATUSES,
  ORDER_STATUS_COLORS,
  ORDER_STATUS_LABELS,
} from "@/lib/purchase-ui";

export default function PurchasingAdminPage() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [orders, setOrders] = useState<PurchaseOrderView[] | null>(null);
  const [suppliers, setSuppliers] = useState<SupplierView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [supplierFilter, setSupplierFilter] = useState("all");

  const loadOrders = useCallback(() => {
    setError(null);
    const params = new URLSearchParams();
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (supplierFilter !== "all") params.set("supplierId", supplierFilter);
    fetch(`/api/admin/orders?${params.toString()}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load"))))
      .then((data: { orders: PurchaseOrderView[] }) => setOrders(data.orders))
      .catch(() => {
        setError("Не удалось загрузить заказы");
        setOrders([]);
      });
  }, [statusFilter, supplierFilter]);

  useEffect(() => {
    fetch("/api/admin/session", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("session"))))
      .then((data: { admin: boolean }) => setAdmin(data.admin))
      .catch(() => setAdmin(false));
  }, []);

  useEffect(() => {
    if (!admin) return;
    loadOrders();
  }, [admin, loadOrders]);

  useEffect(() => {
    if (!admin) return;
    fetch("/api/admin/suppliers", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("suppliers"))))
      .then((data: { suppliers: SupplierView[] }) => setSuppliers(data.suppliers))
      .catch(() => {});
  }, [admin]);

  const login = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoginError(null);
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setLoginError(data?.error ?? "Не удалось войти");
      return;
    }
    setPassword("");
    setAdmin(true);
  };

  const { page, card, input, button, secondary, themeButton } = adminStyles(p);

  if (admin === null) {
    return <main style={page}>Загружаем…</main>;
  }

  if (!admin) {
    return (
      <main
        style={{
          padding: 24,
          maxWidth: 360,
          minHeight: "100vh",
          boxSizing: "border-box",
          background: p.page,
          color: p.text,
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h1 style={{ fontSize: 22, marginTop: 0 }}>Закупки — вход</h1>
          <button
            type="button"
            onClick={toggleTheme}
            style={themeButton}
            aria-label="Переключить тему"
          >
            {dark ? "☀️" : "🌙"}
          </button>
        </div>
        <form onSubmit={(event) => void login(event)} style={{ ...card, display: "grid", gap: 12 }}>
          <label htmlFor="admin-password" style={{ fontSize: 14, fontWeight: 600 }}>
            Пароль администратора
          </label>
          <input
            id="admin-password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            style={input}
            autoComplete="current-password"
          />
          <button type="submit" style={button}>
            Войти
          </button>
          {loginError ? <p style={{ color: "#A80000", margin: 0 }}>{loginError}</p> : null}
        </form>
      </main>
    );
  }

  return (
    <main style={page}>
      <AdminHeader
        title="Закупки"
        current="orders"
        extra={
          <a
            href="/orders/new"
            style={{
              ...button,
              display: "inline-flex",
              alignItems: "center",
              textDecoration: "none",
            }}
          >
            Новый заказ
          </a>
        }
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      <div style={{ ...card, display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
        <select
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
          aria-label="Фильтр по статусу"
          style={input}
        >
          <option value="all">Все статусы</option>
          {ORDER_STATUSES.map((status) => (
            <option key={status} value={status}>
              {ORDER_STATUS_LABELS[status] ?? status}
            </option>
          ))}
        </select>
        <select
          value={supplierFilter}
          onChange={(event) => setSupplierFilter(event.target.value)}
          aria-label="Фильтр по поставщику"
          style={input}
        >
          <option value="all">Все поставщики</option>
          {suppliers.map((supplier) => (
            <option key={supplier.id} value={supplier.id}>
              {supplier.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => loadOrders()} style={secondary}>
          Обновить
        </button>
        {orders ? (
          <span style={{ marginLeft: "auto", fontSize: 13, color: p.muted }}>
            Заказов: {orders.length}
          </span>
        ) : null}
      </div>

      <section style={{ ...card, overflowX: "auto" }}>
        {error ? (
          <p style={{ margin: 0, color: "#A80000" }}>{error}</p>
        ) : orders === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : orders.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Заказов нет.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Номер</th>
                <th style={{ padding: 6 }}>Дата</th>
                <th style={{ padding: 6 }}>Поставщик</th>
                <th style={{ padding: 6 }}>Позиции</th>
                <th style={{ padding: 6 }}>Сумма</th>
                <th style={{ padding: 6 }}>Оплачено</th>
                <th style={{ padding: 6 }}>Статус</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => (
                <tr key={order.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6 }}>
                    <a
                      href={`/orders/${order.id}`}
                      style={{
                        fontWeight: 700,
                        color: p.accent,
                        textDecoration: "underline",
                      }}
                    >
                      {order.number}
                    </a>
                  </td>
                  <td style={{ padding: 6 }}>
                    {formatDate(order.createdAt)}
                    {order.orderNumber ? (
                      <span style={{ display: "block", color: p.muted, fontSize: 12 }}>
                        заказ сайта {order.orderNumber}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6 }}>{order.supplier.name}</td>
                  <td style={{ padding: 6, minWidth: 220 }}>
                    {order.items.length === 0 ? (
                      <span style={{ color: p.muted }}>—</span>
                    ) : (
                      <span style={{ display: "grid", gap: 2 }}>
                        {order.items.map((item) => (
                          <span key={item.id}>
                            {item.quantity}× {item.name}
                            <span style={{ color: p.muted }}> · {formatUSD(item.unitUSD)}/шт</span>
                          </span>
                        ))}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: 6, whiteSpace: "nowrap", fontWeight: 600 }}>
                    {formatUSD(order.totalUSD)}
                    {order.paidUSD > 0 ? (
                      <span
                        style={{
                          display: "block",
                          fontSize: 12,
                          fontWeight: 400,
                          color: order.paidUSD >= order.totalUSD ? "#0f7b3f" : "#b45309",
                        }}
                      >
                        {order.paidUSD >= order.totalUSD
                          ? "оплачено"
                          : `оплачено ${formatUSD(order.paidUSD)}`}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                    {order.paidUSD > 0 ? formatUSD(order.paidUSD) : "—"}
                  </td>
                  <td style={{ padding: 6 }}>
                    <span
                      style={{
                        color: ORDER_STATUS_COLORS[order.status] ?? p.text,
                        fontWeight: 600,
                      }}
                    >
                      {ORDER_STATUS_LABELS[order.status] ?? order.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
