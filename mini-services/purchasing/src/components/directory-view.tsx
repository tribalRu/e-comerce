"use client";

// Справочник поставщиков или форвардеров: список, создание, редактирование
// (включая адреса приёма заказов) и удаление.

import { useCallback, useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { AdminHeader, type AdminSection } from "@/components/admin-header";
import { adminStyles, useAdminTheme } from "@/lib/admin-theme";
import type { AddressView, ForwarderView, SupplierView } from "@/lib/admin-types";
import { SUPPLIER_STATUS_LABELS } from "@/lib/purchase-ui";

interface AddressForm {
  country: string;
  label: string;
  address: string;
  recipient: string;
  phone: string;
  isDefault: boolean;
}

interface DirectoryItem {
  id: string;
  name: string;
  country: string;
  status: string;
  comment: string;
  addresses: AddressView[];
  count: number;
}

const EMPTY_ADDRESS: AddressForm = {
  country: "",
  label: "",
  address: "",
  recipient: "",
  phone: "",
  isDefault: false,
};

export function DirectoryView({ kind }: { kind: "suppliers" | "forwarders" }) {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [items, setItems] = useState<DirectoryItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [country, setCountry] = useState("");
  const [status, setStatus] = useState("active");
  const [comment, setComment] = useState("");
  const [addresses, setAddresses] = useState<AddressForm[]>([]);
  const [saving, setSaving] = useState(false);

  const labels =
    kind === "suppliers"
      ? { title: "Поставщики", one: "поставщика", section: "suppliers" as AdminSection, count: "заказов" }
      : { title: "Форвардеры", one: "форвардера", section: "forwarders" as AdminSection, count: "отправок" };

  const load = useCallback(() => {
    setError(null);
    fetch(`/api/admin/${kind}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("load"))))
      .then((data: Record<string, unknown>) => {
        const raw = (kind === "suppliers" ? data.suppliers : data.forwarders) as
          | SupplierView[]
          | ForwarderView[]
          | undefined;
        const mapped: DirectoryItem[] = (raw ?? []).map((item) => ({
          id: item.id,
          name: item.name,
          country: item.country,
          status: item.status,
          comment: item.comment,
          addresses: item.addresses,
          count:
            kind === "suppliers"
              ? (item as SupplierView)._count.orders
              : (item as ForwarderView)._count.shipments,
        }));
        setItems(mapped);
      })
      .catch(() => {
        setError("Не удалось загрузить список");
        setItems([]);
      });
  }, [kind]);

  useEffect(() => {
    load();
  }, [load]);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setCountry("");
    setStatus("active");
    setComment("");
    setAddresses([]);
  };

  const startEdit = (item: DirectoryItem) => {
    setEditingId(item.id);
    setName(item.name);
    setCountry(item.country);
    setStatus(item.status);
    setComment(item.comment);
    setAddresses(
      item.addresses.map((address) => ({
        country: address.country,
        label: address.label,
        address: address.address,
        recipient: address.recipient,
        phone: address.phone,
        isDefault: address.isDefault,
      })),
    );
  };

  const patchAddress = (index: number, patch: Partial<AddressForm>) => {
    setAddresses((current) =>
      current.map((address, i) => {
        if (i !== index) {
          return patch.isDefault ? { ...address, isDefault: false } : address;
        }
        return { ...address, ...patch };
      }),
    );
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    const payload = {
      name: name.trim(),
      country: country.trim(),
      status,
      comment: comment.trim(),
      addresses: addresses.map((address) => ({
        country: address.country.trim(),
        label: address.label.trim(),
        address: address.address.trim(),
        recipient: address.recipient.trim(),
        phone: address.phone.trim(),
        isDefault: address.isDefault,
      })),
    };
    const response = await fetch(
      editingId ? `/api/admin/${kind}/${editingId}` : `/api/admin/${kind}`,
      {
        method: editingId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    ).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось сохранить");
      return;
    }
    resetForm();
    load();
  };

  const remove = async (item: DirectoryItem) => {
    if (!window.confirm(`Удалить ${labels.one} «${item.name}»?`)) return;
    setError(null);
    const response = await fetch(`/api/admin/${kind}/${item.id}`, { method: "DELETE" }).catch(
      () => null,
    );
    if (!response?.ok) {
      const data = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error ?? "Не удалось удалить");
      return;
    }
    if (editingId === item.id) resetForm();
    load();
  };

  const { page, card, input, button, secondary } = adminStyles(p);
  const field = { display: "grid", gap: 4, fontSize: 13 } as CSSProperties;
  const labelStyle = { color: p.muted, fontWeight: 600 } as CSSProperties;

  return (
    <main style={page}>
      <AdminHeader title={labels.title} current={labels.section} dark={dark} p={p} toggleTheme={toggleTheme} />

      {error ? (
        <p style={{ ...card, color: "#A80000", margin: 0, padding: 12 }}>{error}</p>
      ) : null}

      <form onSubmit={(event) => void save(event)} style={{ ...card, display: "grid", gap: 12 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>
          {editingId ? `Редактировать ${labels.one}` : `Добавить ${labels.one}`}
        </h2>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <label style={{ ...field, flex: "1 1 220px" }}>
            <span style={labelStyle}>Название</span>
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              style={input}
              placeholder="Amazon"
              required
            />
          </label>
          <label style={{ ...field, width: 180 }}>
            <span style={labelStyle}>Страна</span>
            <input
              value={country}
              onChange={(event) => setCountry(event.target.value)}
              style={input}
              placeholder="US"
              required
            />
          </label>
          <label style={{ ...field, width: 180 }}>
            <span style={labelStyle}>Статус</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)} style={input}>
              <option value="active">{SUPPLIER_STATUS_LABELS.active}</option>
              <option value="suspended">{SUPPLIER_STATUS_LABELS.suspended}</option>
            </select>
          </label>
          <label style={{ ...field, flex: "1 1 240px" }}>
            <span style={labelStyle}>Комментарий</span>
            <input value={comment} onChange={(event) => setComment(event.target.value)} style={input} />
          </label>
        </div>

        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <strong style={{ fontSize: 14 }}>Адреса приёма заказов</strong>
            <button
              type="button"
              onClick={() => setAddresses((current) => [...current, { ...EMPTY_ADDRESS }])}
              style={{ ...secondary, height: 30, fontSize: 13 }}
            >
              + Адрес
            </button>
          </div>
          {addresses.length === 0 ? (
            <span style={{ fontSize: 13, color: p.muted }}>Адресов пока нет.</span>
          ) : (
            addresses.map((address, index) => (
              <div
                key={index}
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  alignItems: "flex-end",
                  border: `1px solid ${p.border}`,
                  borderRadius: 8,
                  padding: 10,
                }}
              >
                <label style={{ ...field, flex: "1 1 260px" }}>
                  <span style={labelStyle}>Адрес</span>
                  <input
                    value={address.address}
                    onChange={(event) => patchAddress(index, { address: event.target.value })}
                    style={input}
                    required
                  />
                </label>
                <label style={{ ...field, width: 110 }}>
                  <span style={labelStyle}>Страна</span>
                  <input
                    value={address.country}
                    onChange={(event) => patchAddress(index, { country: event.target.value })}
                    style={input}
                    required
                  />
                </label>
                <label style={{ ...field, width: 140 }}>
                  <span style={labelStyle}>Подпись</span>
                  <input
                    value={address.label}
                    onChange={(event) => patchAddress(index, { label: event.target.value })}
                    style={input}
                  />
                </label>
                <label style={{ ...field, width: 160 }}>
                  <span style={labelStyle}>Получатель</span>
                  <input
                    value={address.recipient}
                    onChange={(event) => patchAddress(index, { recipient: event.target.value })}
                    style={input}
                  />
                </label>
                <label style={{ ...field, width: 150 }}>
                  <span style={labelStyle}>Телефон</span>
                  <input
                    value={address.phone}
                    onChange={(event) => patchAddress(index, { phone: event.target.value })}
                    style={input}
                  />
                </label>
                <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, height: 38 }}>
                  <input
                    type="checkbox"
                    checked={address.isDefault}
                    onChange={(event) => patchAddress(index, { isDefault: event.target.checked })}
                  />
                  Основной
                </label>
                <button
                  type="button"
                  onClick={() => setAddresses((current) => current.filter((_, i) => i !== index))}
                  style={{ ...secondary, height: 32, fontSize: 13 }}
                >
                  Убрать
                </button>
              </div>
            ))
          )}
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
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Список</h2>
        {items === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : items.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Пока пусто.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ textAlign: "left", color: p.muted }}>
                <th style={{ padding: 6 }}>Название</th>
                <th style={{ padding: 6 }}>Страна</th>
                <th style={{ padding: 6 }}>Статус</th>
                <th style={{ padding: 6 }}>Адреса</th>
                <th style={{ padding: 6 }}>{labels.count}</th>
                <th style={{ padding: 6 }} />
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} style={{ borderTop: `1px solid ${p.rowBorder}` }}>
                  <td style={{ padding: 6, fontWeight: 600 }}>
                    {item.name}
                    {item.comment ? (
                      <span style={{ display: "block", fontWeight: 400, color: p.muted, fontSize: 12 }}>
                        {item.comment}
                      </span>
                    ) : null}
                  </td>
                  <td style={{ padding: 6 }}>{item.country || "—"}</td>
                  <td style={{ padding: 6 }}>
                    {SUPPLIER_STATUS_LABELS[item.status] ?? item.status}
                  </td>
                  <td style={{ padding: 6, minWidth: 240 }}>
                    {item.addresses.length === 0 ? (
                      <span style={{ color: p.muted }}>—</span>
                    ) : (
                      <span style={{ display: "grid", gap: 4 }}>
                        {item.addresses.map((address) => (
                          <span key={address.id} style={{ fontSize: 13 }}>
                            {address.isDefault ? "★ " : ""}
                            {address.label ? `${address.label}: ` : ""}
                            {address.address}
                            <span style={{ color: p.muted }}>
                              {address.country ? ` (${address.country})` : ""}
                            </span>
                          </span>
                        ))}
                      </span>
                    )}
                  </td>
                  <td style={{ padding: 6 }}>{item.count}</td>
                  <td style={{ padding: 6, whiteSpace: "nowrap" }}>
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      style={{ ...secondary, height: 30, fontSize: 13, marginRight: 6 }}
                    >
                      Изменить
                    </button>
                    <button
                      type="button"
                      onClick={() => void remove(item)}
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
