"use client";

import { useCallback, useEffect, useState } from "react";

type Metrics = {
  lostMessagesEstimate: number;
  mysqlCounts?: Record<string, number>;
  mongoCounts?: Record<string, number>;
  sinkLagOrders?: number | null;
  dlqHighWatermark?: number | null;
  connectors?: { name: string; status: { connector?: { state?: string }; tasks?: { state: string }[] } | null }[];
};

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json();
  if (!res.ok || data.ok === false) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

export default function TestePage() {
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [metrics, setMetrics] = useState<Metrics | null>(null);

  const push = useCallback((msg: string) => {
    setLog((prev) => [`${new Date().toLocaleTimeString("ro-RO")}  ${msg}`, ...prev].slice(0, 60));
  }, []);

  const refresh = useCallback(async () => {
    const m = await api("/api/replication/metrics");
    setMetrics(m);
    return m as Metrics;
  }, []);

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
    const t = setInterval(() => refresh().catch(() => null), 3000);
    return () => clearInterval(t);
  }, [refresh]);

  async function waitAlign(maxSec: number) {
    const started = Date.now();
    for (let i = 0; i < maxSec; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const m = await refresh();
      push(`… ${i + 1}s  MySQL ${m.mysqlCounts?.orders} → Mongo ${m.mongoCounts?.orders}  (diff ${m.lostMessagesEstimate})`);
      if (m.lostMessagesEstimate === 0 && m.mysqlCounts?.orders === m.mongoCounts?.orders) {
        push(`OK aliniat în ${Date.now() - started} ms`);
        return true;
      }
    }
    push("Încă nu e aliniat — uită-te la diff-ul de sus.");
    return false;
  }

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    push(`START: ${name}`);
    try {
      await fn();
      push(`GATA: ${name}`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(msg);
      push(`EROARE: ${msg}`);
    } finally {
      setBusy(false);
      await refresh().catch(() => null);
    }
  }

  async function addOrders(n: number) {
    await run(`Adaugă ${n} comenzi`, async () => {
      const r = await api("/api/lab/burst", { method: "POST", body: JSON.stringify({ count: n }) });
      push(`MySQL: ${JSON.stringify(r.result)}`);
      await waitAlign(n > 200 ? 120 : 60);
    });
  }

  const mysqlOrders = metrics?.mysqlCounts?.orders ?? "—";
  const mongoOrders = metrics?.mongoCounts?.orders ?? "—";
  const diff = metrics?.lostMessagesEstimate ?? "—";

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div>
        <h2 className="text-2xl font-semibold">Teste Kafka</h2>
        <p className="mt-1 text-sm text-ink/70">
          Adaugi comenzi în MySQL → Kafka le mută → apar în Mongo. Poți opri bucăți din lanț și vedea recovery.
        </p>
      </div>

      {error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="panel p-3">
          <p className="text-xs text-ink/50">MySQL</p>
          <p className="text-2xl font-semibold">{mysqlOrders}</p>
        </div>
        <div className="panel p-3">
          <p className="text-xs text-ink/50">Mongo</p>
          <p className="text-2xl font-semibold">{mongoOrders}</p>
        </div>
        <div className="panel p-3">
          <p className="text-xs text-ink/50">Diff</p>
          <p className="text-2xl font-semibold">{diff}</p>
        </div>
      </div>

      <section className="panel space-y-3 p-4">
        <h3 className="font-semibold">1. Adaugă date (un click)</h3>
        <p className="text-sm text-ink/65">Creează comenzi plătite în MySQL. Apoi așteaptă să ajungă în Mongo.</p>
        <div className="flex flex-wrap gap-2">
          {[10, 50, 100, 500, 1000].map((n) => (
            <button key={n} className="btn-primary" disabled={busy} onClick={() => addOrders(n)}>
              +{n}
            </button>
          ))}
        </div>
      </section>

      <section className="panel space-y-3 p-4">
        <h3 className="font-semibold">2. Sink oprit (Kafka ține mesajele, Mongo nu)</h3>
        <p className="text-sm text-ink/65">
          Oprește consumul Mongo → adaugă 50 → Mongo rămâne în urmă → pornește la loc → catch-up.
        </p>
        <button
          className="btn-primary"
          disabled={busy}
          onClick={() =>
            run("Sink down → recovery", async () => {
              await api("/api/replication/connectors/zilnic-mongo-sink/pause", { method: "POST" });
              push("Sink oprit");
              await api("/api/lab/burst", { method: "POST", body: JSON.stringify({ count: 50 }) });
              push("Am adăugat 50 cu sink oprit — Diff ar trebui să crească");
              await refresh();
              await new Promise((r) => setTimeout(r, 1500));
              await api("/api/replication/connectors/zilnic-mongo-sink/resume", { method: "POST" });
              push("Sink pornit — catch-up");
              await waitAlign(90);
            })
          }
        >
          Rulează
        </button>
      </section>

      <section className="panel space-y-3 p-4">
        <h3 className="font-semibold">3. Source oprit (MySQL scrie, Kafka nu primește încă)</h3>
        <p className="text-sm text-ink/65">Debezium pauză → burst 50 → resume → citește din binlog.</p>
        <button
          className="btn-primary"
          disabled={busy}
          onClick={() =>
            run("Source down → recovery", async () => {
              await api("/api/replication/connectors/zilnic-mysql-source/pause", { method: "POST" });
              push("Source oprit");
              await api("/api/lab/burst", { method: "POST", body: JSON.stringify({ count: 50 }) });
              push("50 comenzi doar în MySQL");
              await refresh();
              await api("/api/replication/connectors/zilnic-mysql-source/resume", { method: "POST" });
              push("Source pornit");
              await waitAlign(90);
            })
          }
        >
          Rulează
        </button>
      </section>

      <section className="panel space-y-3 p-4">
        <h3 className="font-semibold">4. Kafka down</h3>
        <p className="text-sm text-ink/65">
          Oprește brokerul → scrii în MySQL → repornești Kafka + Connect → recovery din binlog.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-warn"
            disabled={busy}
            onClick={() =>
              run("Stop Kafka", async () => {
                await api("/api/lab/infra", { method: "POST", body: JSON.stringify({ action: "stop", service: "kafka" }) });
                push("Kafka oprit. Poți da +50 acum.");
              })
            }
          >
            Oprește Kafka
          </button>
          <button className="btn-ghost" disabled={busy} onClick={() => addOrders(50)}>
            +50 cât e down
          </button>
          <button
            className="btn-primary"
            disabled={busy}
            onClick={() =>
              run("Start Kafka + Connect", async () => {
                await api("/api/lab/infra", { method: "POST", body: JSON.stringify({ action: "start", service: "kafka" }) });
                push("Kafka start… 8s");
                await new Promise((r) => setTimeout(r, 8000));
                await api("/api/lab/infra", {
                  method: "POST",
                  body: JSON.stringify({ action: "restart", service: "kafka-connect" }),
                });
                push("Connect restart… 15s");
                await new Promise((r) => setTimeout(r, 15000));
                await waitAlign(120);
              })
            }
          >
            Repornește tot
          </button>
        </div>
      </section>

      <section className="panel p-4">
        <h3 className="mb-2 font-semibold">Jurnal</h3>
        <ol className="max-h-64 space-y-1 overflow-y-auto font-mono text-xs text-ink/80">
          {log.length === 0 && <li className="text-ink/40">Apasă un buton…</li>}
          {log.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      </section>
    </div>
  );
}
