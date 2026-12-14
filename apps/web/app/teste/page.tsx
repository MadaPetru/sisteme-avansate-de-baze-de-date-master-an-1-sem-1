"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
  const [kafkaDownSec, setKafkaDownSec] = useState(30);
  const [kafkaWaiting, setKafkaWaiting] = useState(false);
  const resumeKafkaNow = useRef(false);

  const push = useCallback((msg: string) => {
    setLog((prev) => [`${new Date().toLocaleTimeString("ro-RO")}  ${msg}`, ...prev].slice(0, 60));
  }, []);

  const refreshing = useRef(false);

  const refresh = useCallback(async () => {
    if (refreshing.current) return null;
    refreshing.current = true;
    try {
      // endpoint ușor: doar MySQL/Mongo, fără timeout Kafka
      const m = await api("/api/replication/counts");
      setMetrics((prev) => ({ ...(prev ?? {}), ...m }));
      return m as Metrics;
    } finally {
      refreshing.current = false;
    }
  }, []);

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
    const t = setInterval(() => refresh().catch(() => null), 800);
    return () => clearInterval(t);
  }, [refresh]);

  async function waitAlign(maxSec: number) {
    const started = Date.now();
    for (let i = 0; i < maxSec; i++) {
      await new Promise((r) => setTimeout(r, 800));
      const m = await refresh();
      if (!m) continue;
      push(`… ${i + 1}  MySQL ${m.mysqlCounts?.orders} → Mongo ${m.mongoCounts?.orders}  (diff ${m.lostMessagesEstimate})`);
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
        <h3 className="font-semibold">2. Sync oprit (Kafka ține mesajele, Mongo nu)</h3>
        <p className="text-sm text-ink/65">
          Oprește sync-ul spre Mongo → adaugă 50 → Mongo rămâne în urmă → pornește la loc → catch-up.
        </p>
        <button
          className="btn-primary"
          disabled={busy}
          onClick={() =>
            run("Sync down → recovery", async () => {
              await api("/api/replication/connectors/zilnic-mongo-sink/pause", { method: "POST" });
              push("Sync oprit");
              await api("/api/lab/burst", { method: "POST", body: JSON.stringify({ count: 50 }) });
              push("Am adăugat 50 cu sync oprit — Diff ar trebui să crească");
              await refresh();
              await new Promise((r) => setTimeout(r, 1500));
              await api("/api/replication/connectors/zilnic-mongo-sink/resume", { method: "POST" });
              push("Sync pornit — catch-up");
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
          Oprește brokerul → scrie în MySQL cât e down → așteaptă N secunde → repornește Kafka + Connect → recovery.
        </p>
        <label className="flex flex-wrap items-center gap-2 text-sm">
          Secunde cât rămâne Kafka down
          <input
            type="number"
            min={5}
            max={600}
            className="w-24 rounded border px-2 py-1"
            value={kafkaDownSec}
            disabled={busy}
            onChange={(e) => setKafkaDownSec(Math.max(5, Math.min(600, Number(e.target.value) || 5)))}
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn-primary"
            disabled={busy}
            onClick={() =>
              run(`Kafka down ${kafkaDownSec}s → recovery`, async () => {
                resumeKafkaNow.current = false;
                setKafkaWaiting(true);
                try {
                  await api("/api/lab/infra", { method: "POST", body: JSON.stringify({ action: "stop", service: "kafka" }) });
                  push(`Kafka oprit. Rămâne down ${kafkaDownSec}s (sau apasă „Pornește Kafka acum”).`);
                  await api("/api/lab/burst", { method: "POST", body: JSON.stringify({ count: 50 }) });
                  push("Am scris 50 comenzi în MySQL cât Kafka e down");
                  for (let left = kafkaDownSec; left > 0; left -= 1) {
                    if (resumeKafkaNow.current) {
                      push("Pornire anticipată — am întrerupt așteptarea");
                      break;
                    }
                    if (left === kafkaDownSec || left % 5 === 0 || left <= 5) {
                      push(`Kafka încă down… ${left}s rămase`);
                    }
                    await new Promise((r) => setTimeout(r, 1000));
                  }
                } finally {
                  setKafkaWaiting(false);
                  resumeKafkaNow.current = false;
                }
                await api("/api/lab/infra", { method: "POST", body: JSON.stringify({ action: "start", service: "kafka" }) });
                push("Kafka start… aștept 8s");
                await new Promise((r) => setTimeout(r, 8000));
                await api("/api/lab/infra", {
                  method: "POST",
                  body: JSON.stringify({ action: "restart", service: "kafka-connect" }),
                });
                push("Connect restart… aștept 15s");
                await new Promise((r) => setTimeout(r, 15000));
                await waitAlign(120);
              })
            }
          >
            Rulează (down {kafkaDownSec}s)
          </button>
          <button
            className="btn-primary"
            disabled={!kafkaWaiting}
            onClick={() => {
              resumeKafkaNow.current = true;
              push("Cerere: pornește Kafka acum");
            }}
          >
            Pornește Kafka acum
          </button>
          <button
            className="btn-warn"
            disabled={busy}
            onClick={() =>
              run("Stop Kafka (manual)", async () => {
                await api("/api/lab/infra", { method: "POST", body: JSON.stringify({ action: "stop", service: "kafka" }) });
                push("Kafka oprit manual. Adaugă date, apoi Repornește.");
              })
            }
          >
            Doar oprește
          </button>
          <button
            className="btn-ghost"
            disabled={busy && !kafkaWaiting}
            onClick={() => {
              if (kafkaWaiting) {
                resumeKafkaNow.current = true;
                push("Cerere: pornește Kafka acum");
                return;
              }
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
              });
            }}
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
