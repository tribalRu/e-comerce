"use client";

// Справочник складов: список, создание, редактирование и удаление.

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, useAdminTheme } from "@/lib/admin-theme";
import type { WarehouseView } from "@/lib/admin-types";
import { WAREHOUSE_KIND_LABELS, WAREHOUSE_STATUS_LABELS } from "@/lib/purchase-ui";

const EMPTY_FORM = {
  name: "",
  kind: "store",
  country: "",
  address: "",
  status: "active",
};

export function WarehousesView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [warehouses, setWarehouses] = useState<WarehouseView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError(null);
    fetch("/api/admin/warehouses", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load"))))
      .then((data: { warehouses: WarehouseView[] }) => setWarehouses(data.warehouses))
      .catch(() => {
        setError("Не удалось загрузить склады");
        setWarehouses([]);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setForm({ ...EMPTY_FORM });
  };

  const startEdit = (warehouse: WarehouseView) => {
    setEditingId(warehouse.id);
    setForm({
      name: warehouse.name,
      kind: warehouse.kind,
      country: warehouse.country,
      address: warehouse.address,
      status: warehouse.status,
    });
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    const response = await fetch(
      editingId ? `/api/admin/warehouses/${editingId}` : "/api/admin/warehouses",
      {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          kind: form.kind,
          country: form.country.trim(),
          address: form.address.trim(),
          status: form.status,
        }),
      },
    ).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить склад");
      return;
    }
    resetForm();
    load();
  };

  const remove = async (warehouse: WarehouseView) => {
    if (!window.confirm(`Удалить склад «${warehouse.name}»?`)) return;
    const response = await fetch(`/api/admin/warehouses/${warehouse.id}`, {
      method: "DELETE",
    }).catch(() => null);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось удалить склад");
      return;
    }
    if (editingId === warehouse.id) resetForm();
    load();
  };

  const { page, card, input, button, secondary } = adminStyles(p);
  const field = { display: "grid", gap: 4, fontSize: 13 } as CSSProperties;
  const labelStyle = { color: p.muted, fontWeight: 600 } as CSSProperties;

  return (
    <main style={page}>
      <AdminHeader title="Склады" current="warehouses" dark={dark} p={p} toggleTheme={toggleTheme} />

      {error ? <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{error}</p> : null}

      <form onSubmit={(event) => void save(event)} style={{ ...card, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>
          {editingId ? "Редактировать склад" : "Добавить склад"}
        </h2>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <label style={{ ...field, flex: "1 1 220px" }}>
            <span style={labelStyle}>Название</span>
            <input
              value={form.name}
              onChange={(event) => setForm((f) => ({ ...f, name: event.target.value }))}
              style={input}
              placeholder="Склад Магазина"
              required
            />
          </label>
          <label style={{ ...field, width: 200 }}>
            <span style={labelStyle}>Тип</span>
            <select
              value={form.kind}
              onChange={(event) => setForm((f) => ({ ...f, kind: event.target.value }))}
              style={input}
            >
              <option value="store">{WAREHOUSE_KIND_LABELS.store}</option>
              <option value="forwarder">{WAREHOUSE_KIND_LABELS.forwarder}</option>
            </select>
          </label>
          <label style={{ ...field, width: 160 }}>
            <span style={labelStyle}>Страна</span>
            <input
              value={form.country}
              onChange={(event) => setForm((f) => ({ ...f, country: event.target.value }))}
              style={input}
              placeholder="RU"
            />
          </label>
          <label style={{ ...field, width: 160 }}>
            <span style={labelStyle}>Статус</span>
            <select
              value={form.status}
              onChange={(event) => setForm((f) => ({ ...f, status: event.target.value }))}
              style={input}
            >
              <option value="active">{WAREHOUSE_STATUS_LABELS.active}</option>
              <option value="inactive">{WAREHOUSE_STATUS_LABELS.inactive}</option>
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 280px" }}>
            <span style={labelStyle}>Адрес</span>
            <input
              value={form.address}
              onChange={(event) => setForm((f) => ({ ...f, address: event.target.value }))}
              style={input}
              placeholder="Полный адрес склада"
            />
          </label>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" style={button} disabled={saving}>
            {saving ? "Сохраняем…" : editingId ? "Сохранить изменения" : "Добавить"}
          </button>
          {editingId ? (
            <button type="button" onClick={resetForm} style={secondary}>
              Отмена
            </button>
          ) : null}
        </div>
      </form>

      <section style={{ ...card, overflowX: "auto" }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Список складов</h2>
        {warehouses === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : warehouses.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Складов нет.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Название</th>
                <th style={{ padding: 6 }}>Тип</th>
                <th style={{ padding: 6 }}>Страна</th>
                <th style={{ padding: 6 }}>Адрес</th>
                <th style={{ padding: 6 }}>Статус</th>
                <th style={{ padding: 6 }}>Позиций остатка</th>
                <th style={{ padding: 6 }} />
              </tr>
            </thead>
            <tbody>
              {warehouses.map((warehouse) => (
                <tr key={warehouse.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6, fontWeight: 600 }}>{warehouse.name}</td>
                  <td style={{ padding: 6 }}>
                    {WAREHOUSE_KIND_LABELS[warehouse.kind] ?? warehouse.kind}
                  </td>
                  <td style={{ padding: 6 }}>{warehouse.country || "—"}</td>
                  <td style={{ padding: 6 }}>{warehouse.address || "—"}</td>
                  <td style={{ padding: 6 }}>
                    {WAREHOUSE_STATUS_LABELS[warehouse.status] ?? warehouse.status}
                  </td>
                  <td style={{ padding: 6 }}>{warehouse._count.stock}</td>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                    <button
                      type="button"
                      onClick={() => startEdit(warehouse)}
                      style={{ ...secondary, height: 30, fontSize: 13, marginRight: 6 }}
                    >
                      Изменить
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(warehouse)}
                      style={{ ...secondary, height: 30, fontSize: 13 }}
                    >
                      Удалить
                    </button>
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
