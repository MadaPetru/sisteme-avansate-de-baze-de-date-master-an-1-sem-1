"use client";

import { useEffect, useState } from "react";

type Customer = { id: number; full_name: string };
type Product = { id: number; name: string; unit_price: number; available_stock: number };
type Order = { id: number; full_name: string; status: string; total_amount: number };
type Item = { id: number; product_name: string; quantity: number; line_total: number };

async function api(path: string, init?: RequestInit) {
  const res = await fetch(path, { ...init, headers: { "Content-Type": "application/json" } });
  const data = await res.json();
  if (!res.ok || data.ok === false) throw new Error(data.error ?? "Eroare");
  return data;
}

export default function CasaPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [customerId, setCustomerId] = useState(1);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [productId, setProductId] = useState(1);
  const [qty, setQty] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function refresh() {
    const [c, p, o] = await Promise.all([api("/api/customers"), api("/api/products"), api("/api/orders")]);
    setCustomers(c.customers);
    setProducts(p.products);
    setOrders(o.orders);
    if (p.products?.[0]) setProductId(p.products[0].id);
    if (c.customers?.[0]) setCustomerId(c.customers[0].id);
  }

  async function loadOrder(id: number) {
    const data = await api(`/api/orders/${id}`);
    setActiveId(id);
    setItems(data.items);
  }

  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h2 className="text-2xl font-semibold">Scriere MySQL</h2>
        <p className="mt-1 text-sm text-ink/70">
          Comandă manuală (1–2 produse). Pentru sute/mii de înregistrări folosește butoanele +10 / +100 din{" "}
          <a className="underline" href="/teste">Teste Kafka</a>.
        </p>
      </div>

      {error && <p className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {info && <p className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{info}</p>}

      <section className="panel space-y-3 p-4">
        <label className="block text-sm">
          Client
          <select className="mt-1 w-full rounded border px-3 py-2" value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>{c.full_name}</option>
            ))}
          </select>
        </label>
        <button
          className="btn-primary"
          onClick={async () => {
            try {
              setError(null);
              const data = await api("/api/orders", {
                method: "POST",
                body: JSON.stringify({ customerId, channel: "click_collect", notes: "" }),
              });
              setInfo(`Comanda #${data.order.id} deschisă`);
              await refresh();
              await loadOrder(data.order.id);
            } catch (e) {
              setError(e instanceof Error ? e.message : "Eroare");
            }
          }}
        >
          Comandă nouă
        </button>
      </section>

      {activeId && (
        <section className="panel space-y-3 p-4">
          <h3 className="font-semibold">Comanda #{activeId}</h3>
          <div className="flex flex-wrap gap-2">
            <select className="rounded border px-2 py-2 text-sm" value={productId} onChange={(e) => setProductId(Number(e.target.value))}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({Number(p.unit_price).toFixed(2)} lei, stoc {p.available_stock})
                </option>
              ))}
            </select>
            <input className="w-20 rounded border px-2" type="number" min={1} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
            <button
              className="btn-ghost"
              onClick={async () => {
                try {
                  setError(null);
                  await api(`/api/orders/${activeId}/items`, {
                    method: "POST",
                    body: JSON.stringify({ productId, quantity: qty }),
                  });
                  await loadOrder(activeId);
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Eroare");
                }
              }}
            >
              Adaugă produs
            </button>
          </div>

          <ul className="text-sm">
            {items.map((item) => (
              <li key={item.id}>
                {item.quantity} × {item.product_name} = {Number(item.line_total).toFixed(2)} lei
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-2">
            <button
              className="btn-primary"
              onClick={async () => {
                try {
                  setError(null);
                  await api(`/api/orders/${activeId}/pay`, { method: "POST", body: JSON.stringify({ method: "card" }) });
                  setInfo("Plătită — trece în Kafka → Mongo");
                  await loadOrder(activeId);
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Eroare");
                }
              }}
            >
              Încasează
            </button>
            <button
              className="btn-warn"
              onClick={async () => {
                try {
                  setError(null);
                  await api(`/api/orders/${activeId}/cancel`, { method: "POST" });
                  setInfo("Anulată");
                  await loadOrder(activeId);
                  await refresh();
                } catch (e) {
                  setError(e instanceof Error ? e.message : "Eroare");
                }
              }}
            >
              Anulează
            </button>
          </div>
        </section>
      )}

      <section className="panel overflow-x-auto p-4">
        <h3 className="mb-2 font-semibold">Ultimele comenzi</h3>
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b text-ink/50">
              <th className="py-1">#</th>
              <th>Client</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {orders.slice(0, 30).map((o) => (
              <tr key={o.id} className="border-b border-ink/5">
                <td className="py-1">{o.id}</td>
                <td>{o.full_name}</td>
                <td>{o.status}</td>
                <td>
                  <button className="btn-ghost" onClick={() => loadOrder(o.id)}>Deschide</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
