"use client";

import { useEffect, useState } from "react";

type Ticket = {
  orderId: number;
  status: string;
  customerName: string;
  phone: string;
  totalAmount: number;
  slaMinutes: number;
  slaLabel: string;
  sourceLagMs: number | null;
  lines: { name: string; sku: string; quantity: number }[];
};

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" } });
  const data = await res.json();
  if (!res.ok || data.ok === false) throw new Error(data.error ?? "Eroare");
  return data;
}

export default function PickingPage() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [counts, setCounts] = useState<{ ordersInMongo?: number; tickets?: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updated, setUpdated] = useState("");

  async function load() {
    const data = await api("/api/picking");
    setTickets(data.tickets ?? []);
    setCounts(data.counts ?? null);
    setUpdated(new Date().toLocaleTimeString("ro-RO"));
    setError(null);
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
    const t = setInterval(() => load().catch((e) => setError(e.message)), 4000);
    return () => clearInterval(t);
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">Citire MongoDB</h2>
        <p className="mt-1 text-sm text-ink/70">
          Comenzi replicate din Kafka. Dacă e gol, adaugă date din <a className="underline" href="/teste">Teste Kafka</a> (+10 / +50).
        </p>
        <p className="mt-1 text-xs text-ink/50">
          Actualizat {updated || "—"}
          {counts ? ` · ${counts.ordersInMongo ?? 0} orders în Mongo · ${counts.tickets ?? 0} afișate` : ""}
        </p>
      </div>

      {error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      {tickets.length === 0 && !error && (
        <p className="panel p-5 text-sm text-ink/70">Nicio comandă în Mongo încă. Așteaptă câteva secunde după un burst sau verifică Metrici.</p>
      )}

      <div className="space-y-3">
        {tickets.map((ticket) => (
          <article key={ticket.orderId} className="panel p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold">
                  #{ticket.orderId} · {ticket.customerName}
                </h3>
                <p className="text-sm text-ink/60">{ticket.phone}</p>
              </div>
              <div className="text-right text-sm">
                <span className="rounded bg-moss/10 px-2 py-0.5 text-moss">{ticket.status}</span>
                <p className="mt-1 text-ink/50">{Number(ticket.totalAmount).toFixed(2)} lei</p>
              </div>
            </div>
            <ul className="mt-3 space-y-0.5 text-sm">
              {ticket.lines.map((line, idx) => (
                <li key={idx}>
                  {line.quantity} × {line.name}
                </li>
              ))}
            </ul>
            {(ticket.status === "paid" || ticket.status === "picking" || ticket.status === "ready") && (
              <div className="mt-3 flex flex-wrap gap-2">
                {ticket.status === "paid" && (
                  <button
                    className="btn-ghost"
                    onClick={() =>
                      api(`/api/orders/${ticket.orderId}/status`, {
                        method: "POST",
                        body: JSON.stringify({ status: "picking" }),
                      }).then(load)
                    }
                  >
                    Picking
                  </button>
                )}
                {ticket.status === "picking" && (
                  <button
                    className="btn-ghost"
                    onClick={() =>
                      api(`/api/orders/${ticket.orderId}/status`, {
                        method: "POST",
                        body: JSON.stringify({ status: "ready" }),
                      }).then(load)
                    }
                  >
                    Gata
                  </button>
                )}
                {ticket.status === "ready" && (
                  <button
                    className="btn-ghost"
                    onClick={() =>
                      api(`/api/orders/${ticket.orderId}/status`, {
                        method: "POST",
                        body: JSON.stringify({ status: "collected" }),
                      }).then(load)
                    }
                  >
                    Predată
                  </button>
                )}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
