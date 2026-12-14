"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Explain } from "@/components/Explain";

type Metrics = {
  capturedAt: number;
  mysqlCounts: Record<string, number>;
  mongoCounts: Record<string, number>;
  mismatches: { table: string; mysql: number; mongo: number; missingInMongo: number; extraInMongo: number }[];
  lostMessagesEstimate: number;
  kafka: Record<string, { high: number; partitions: number }> | { error: string } | null;
  sinkLagOrders: number | null;
  dlqHighWatermark: number | null;
  connectors: { name: string; status: { connector?: { state?: string }; tasks?: { state: string }[] } | null }[] | { error: string };
};

export default function ReplicarePage() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [history, setHistory] = useState<{ t: string; lost: number; ordersMysql: number; ordersMongo: number }[]>([]);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/replication/metrics", { cache: "no-store" });
    const data = await res.json();
    if (!res.ok || data.ok === false) throw new Error(data.error ?? "Eroare metrici");
    setMetrics(data);
    setHistory((prev) =>
      [
        ...prev,
        {
          t: new Date().toLocaleTimeString("ro-RO"),
          lost: data.lostMessagesEstimate,
          ordersMysql: Number(data.mysqlCounts?.orders ?? 0),
          ordersMongo: Number(data.mongoCounts?.orders ?? 0),
        },
      ].slice(-20),
    );
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
    const t = setInterval(() => load().catch((e) => setError(e.message)), 5000);
    return () => clearInterval(t);
  }, []);

  const chartData =
    metrics?.mismatches.map((m) => ({
      table: m.table,
      MySQL: m.mysql,
      MongoDB: m.mongo,
    })) ?? [];

  const connectors = Array.isArray(metrics?.connectors) ? metrics!.connectors : [];

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-semibold">Metrici replicare</h2>
      <p className="max-w-3xl text-sm text-ink/75">
        Compară MySQL vs Mongo vs Kafka. Mismatch = întârziere sau pierdere temporară. DLQ = mesaje respinse.
        Scenariile de down/recovery sunt pe pagina <a className="underline" href="/teste">Teste Kafka</a>.
      </p>
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}

      <div className="grid gap-4 md:grid-cols-4">
        {[
          { label: "Pierderi estimate", value: metrics?.lostMessagesEstimate ?? "—" },
          { label: "Lag sink (orders)", value: metrics?.sinkLagOrders ?? "n/a" },
          { label: "DLQ high watermark", value: metrics?.dlqHighWatermark ?? "—" },
          { label: "Actualizat", value: metrics ? new Date(metrics.capturedAt).toLocaleTimeString("ro-RO") : "—" },
        ].map((card) => (
          <article key={card.label} className="panel p-4">
            <p className="text-xs uppercase tracking-widest text-moss">{card.label}</p>
            <p className="mt-2 font-display text-3xl">{card.value}</p>
          </article>
        ))}
      </div>

      <section className="panel p-5 h-80">
        <h3 className="mb-3">Rânduri MySQL vs documente MongoDB</h3>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="table" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Legend />
            <Bar dataKey="MySQL" fill="#1f6a45" />
            <Bar dataKey="MongoDB" fill="#c46b3a" />
          </BarChart>
        </ResponsiveContainer>
      </section>

      <section className="panel p-5 h-72">
        <h3 className="mb-3">Istoric scurt (această sesiune de browser)</h3>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={history}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="t" />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Legend />
            <Bar dataKey="ordersMysql" fill="#1f6a45" name="orders MySQL" />
            <Bar dataKey="ordersMongo" fill="#c46b3a" name="orders Mongo" />
          </BarChart>
        </ResponsiveContainer>
      </section>

      <section className="panel overflow-x-auto p-5">
        <h3 className="mb-3">Mismatch pe entitate</h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-ink/60">
              <th className="py-2">Tabel</th>
              <th>MySQL</th>
              <th>Mongo</th>
              <th>Lipsă în Mongo</th>
              <th>În plus în Mongo</th>
            </tr>
          </thead>
          <tbody>
            {metrics?.mismatches.map((m) => (
              <tr key={m.table} className="border-b border-ink/5">
                <td className="py-2">{m.table}</td>
                <td>{m.mysql}</td>
                <td>{m.mongo}</td>
                <td>{m.missingInMongo}</td>
                <td>{m.extraInMongo}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel p-5">
        <h3 className="mb-3">Kafka Connect</h3>
        {"error" in (metrics?.connectors ?? {}) && <p>{(metrics?.connectors as { error: string }).error}</p>}
        <ul className="space-y-2 text-sm">
          {connectors.map((c) => (
            <li key={c.name}>
              <strong>{c.name}</strong> — connector {c.status?.connector?.state ?? "?"} · tasks{" "}
              {c.status?.tasks?.map((t) => t.state).join(", ") ?? "n/a"}
            </li>
          ))}
        </ul>
        {metrics?.kafka && "error" in metrics.kafka ? (
          <p className="mt-3 text-sm text-clay">Kafka: {String((metrics.kafka as { error: string }).error)}</p>
        ) : (
          <ul className="mt-3 text-sm text-ink/70">
            {metrics?.kafka &&
              Object.entries(metrics.kafka as Record<string, { high: number; partitions: number }>).map(
                ([topic, info]) => (
                  <li key={topic}>
                    {topic}: high watermark {info.high} ({info.partitions} partiții)
                  </li>
                ),
              )}
          </ul>
        )}
        <p className="mt-4 text-sm">
          Kafka UI intern: <a className="underline" href="http://127.0.0.1:8080" target="_blank">http://127.0.0.1:8080</a>
        </p>
      </section>

      <Explain title="Cum citim pierderile">
        <p>Dacă oprești sink-ul din laborator, MySQL continuă să crească iar Mongo rămâne pe loc. `missingInMongo` crește — sunt mesaje nedeservite, nu neapărat distruse.</p>
        <p>După resume, lag-ul trebuie să scadă și contoarele să se alinieze. Dacă DLQ crește, evenimentele au fost refuzate (schemă, validare, cheie).</p>
      </Explain>
    </div>
  );
}
