"use client";

// Список банков, которые можно выбрать при записи платежа в карточке заказа:
// добавление и удаление названий. Платежи хранят название строкой, поэтому
// удаление банка не меняет уже записанные оплаты.

import { useCallback, useEffect, useState } from "react";
import { AdminHeader } from "@/components/admin-header";
import { adminStyles, useAdminTheme } from "@/lib/admin-theme";

interface Bank {
  id: string;
  name: string;
}

export function BanksView() {
  const { dark, p, toggleTheme } = useAdminTheme();
  const [banks, setBanks] = useState<Bank[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { page, card, input, button, secondary } = adminStyles(p);

  const apply = (data: { banks: Bank[] }) => {
    setBanks(data.banks);
    setError(null);
  };

  const load = useCallback(() => {
    fetch("/api/admin/banks", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error())))
      .then(apply)
      .catch(() => setError("Не удалось загрузить список банков"));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/banks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: value }),
      });
      const data = (await res.json().catch(() => null)) as
        | { banks?: Bank[]; error?: string }
        | null;
      if (!res.ok || !data?.banks) {
        setError(data?.error ?? "Не удалось добавить банк");
        return;
      }
      apply({ banks: data.banks });
      setName("");
    } catch {
      setError("Не удалось добавить банк");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/banks/${id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => null)) as
        | { banks?: Bank[]; error?: string }
        | null;
      if (!res.ok || !data?.banks) {
        setError(data?.error ?? "Не удалось удалить банк");
        return;
      }
      apply({ banks: data.banks });
    } catch {
      setError("Не удалось удалить банк");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main style={page}>
      <AdminHeader
        title="Банки для оплат"
        back={{ href: "/", label: "← Заказы" }}
        dark={dark}
        p={p}
        toggleTheme={toggleTheme}
      />

      <section style={{ ...card, display: "grid", gap: 12 }}>
        <form onSubmit={(event) => void add(event)} style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="Название банка, например Сбербанк"
            aria-label="Название банка"
            maxLength={60}
            style={{ ...input, flex: 1, minWidth: 220 }}
          />
          <button type="submit" disabled={busy || !name.trim()} style={{ ...button, opacity: busy ? 0.6 : 1 }}>
            Добавить
          </button>
        </form>
        <span style={{ color: p.muted, fontSize: 13 }}>
          Список используется в карточке заказа при записи платежа.
        </span>
        {error ? <p style={{ margin: 0, color: "#A80000" }}>{error}</p> : null}
      </section>

      <section style={{ ...card }}>
        {banks === null ? (
          <p style={{ margin: 0, color: p.muted }}>Загружаем…</p>
        ) : banks.length === 0 ? (
          <p style={{ margin: 0, color: p.muted }}>Банков пока нет — добавьте первый выше.</p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {banks.map((bank) => (
              <div
                key={bank.id}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 12,
                  padding: "10px 12px",
                  border: `1px solid ${p.border}`,
                  borderRadius: 10,
                }}
              >
                <strong style={{ fontSize: 15 }}>{bank.name}</strong>
                <button
                  type="button"
                  onClick={() => void remove(bank.id)}
                  disabled={busy}
                  style={{ ...secondary, height: 32, padding: "0 12px" }}
                >
                  Удалить
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
