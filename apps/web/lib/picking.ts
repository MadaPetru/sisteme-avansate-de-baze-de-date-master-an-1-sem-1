import { Code } from "mongodb";
import { getMongo, storedFunctionBody } from "./mongo";

function num(v: unknown) {
  if (v == null) return 0;
  if (typeof v === "number") return v;
  if (typeof v === "bigint") return Number(v);
  if (typeof v === "object" && v !== null && "low" in (v as object)) {
    // BSON Long-like
    return Number(v as never);
  }
  return Number(v);
}

function asDate(v: unknown): Date | null {
  if (!v) return null;
  if (v instanceof Date) return v;
  const n = num(v);
  if (!n) return null;
  // Debezium often sends epoch ms
  return new Date(n < 1e12 ? n * 1000 : n);
}

export async function materializePickingTickets() {
  const db = await getMongo();

  const [slaMinutesBody, slaLabelBody, lineTotalBody, stockAlertBody, lagBody] = await Promise.all([
    storedFunctionBody("fn_sla_minutes"),
    storedFunctionBody("fn_sla_label"),
    storedFunctionBody("fn_line_total"),
    storedFunctionBody("fn_stock_alert"),
    storedFunctionBody("fn_replication_lag_ms"),
  ]);

  // eslint-disable-next-line no-new-func
  const fnSlaMinutes = new Function(`return (${slaMinutesBody})`)() as (a: unknown, b: unknown) => number;
  // eslint-disable-next-line no-new-func
  const fnSlaLabel = new Function(`return (${slaLabelBody})`)() as (m: number, s: string) => string;
  // eslint-disable-next-line no-new-func
  const fnLineTotal = new Function(`return (${lineTotalBody})`)() as (q: unknown, p: unknown) => number;
  // eslint-disable-next-line no-new-func
  const fnStockAlert = new Function(`return (${stockAlertBody})`)() as (q: unknown, r: unknown) => string;
  // eslint-disable-next-line no-new-func
  const fnLag = new Function(`return (${lagBody})`)() as (src: unknown, now: unknown) => number | null;

  const orders = await db
    .collection("orders")
    .find({ status: { $in: ["paid", "picking", "ready", "collected", "awaiting_payment"] } })
    .sort({ id: -1 })
    .limit(200)
    .toArray();

  // Debezium scrie Long; încărcăm colecțiile mici și legăm în JS ca să evităm mismatch de tip.
  const [customers, allItems, products, inventory] = await Promise.all([
    db.collection("customers").find({}).toArray(),
    db.collection("order_items").find({}).toArray(),
    db.collection("products").find({}).toArray(),
    db.collection("inventory_live").find({}).toArray(),
  ]);

  const orderIdSet = new Set(orders.map((o) => num(o.id)));
  const items = allItems.filter((item) => orderIdSet.has(num(item.order_id)));

  const customerById = new Map(customers.map((c) => [num(c.id), c]));
  const productById = new Map(products.map((p) => [num(p.id), p]));
  const itemsByOrder = new Map<number, typeof items>();
  for (const item of items) {
    const oid = num(item.order_id);
    const list = itemsByOrder.get(oid) ?? [];
    list.push(item);
    itemsByOrder.set(oid, list);
  }

  const now = new Date();
  const tickets = orders.map((order) => {
    const oid = num(order.id);
    const customer = customerById.get(num(order.customer_id));
    const rawLines = itemsByOrder.get(oid) ?? [];
    const lines = rawLines.map((line) => {
      const product = productById.get(num(line.product_id));
      return {
        productId: num(line.product_id),
        quantity: num(line.quantity),
        unitPrice: num(line.unit_price),
        sku: String(product?.sku ?? ""),
        name: String(product?.name ?? `produs #${line.product_id}`),
        lineTotal: fnLineTotal(line.quantity, line.unit_price),
      };
    });
    const createdAt = asDate(order.created_at);
    const pickupSlot = asDate(order.pickup_slot);
    const slaMinutes = fnSlaMinutes(createdAt ?? now, pickupSlot);
    const status = String(order.status);
    return {
      orderId: oid,
      status,
      channel: String(order.channel ?? ""),
      customerName: String(customer?.full_name ?? "Client"),
      phone: String(customer?.phone ?? ""),
      totalAmount: num(order.total_amount),
      pickupSlot: pickupSlot?.toISOString() ?? null,
      notes: order.notes ? String(order.notes) : "",
      createdAt: createdAt?.toISOString() ?? null,
      slaMinutes,
      slaLabel: fnSlaLabel(slaMinutes, status),
      lines,
      progress: status === "ready" || status === "collected" ? 100 : status === "picking" ? 50 : 0,
      sourceLagMs: fnLag(order.__source_ts_ms, now),
      op: order.__op ? String(order.__op) : null,
    };
  });

  if (tickets.length) {
    try {
      const ops = tickets.map((ticket) => ({
        updateOne: {
          filter: { orderId: ticket.orderId },
          update: { $set: { ...ticket, replicatedAt: new Date() } },
          upsert: true,
        },
      }));
      await db.collection("order_tickets").bulkWrite(ops, {
        ordered: false,
        // tipurile Debezium (Long) nu trec mereu pe $jsonSchema strict
        bypassDocumentValidation: true,
      });
    } catch {
      // citirea rămâne validă chiar dacă cache-ul order_tickets eșuează
    }
  }

  const liveStock = inventory.map((row) => {
    const product = productById.get(num(row.id));
    return {
      productId: num(row.id),
      quantity: num(row.quantity),
      reorderLevel: num(row.reorder_level),
      name: product?.name ? String(product.name) : `#${row.id}`,
      sku: product?.sku ? String(product.sku) : "",
      category: product?.category ? String(product.category) : "",
      unitPrice: num(product?.unit_price),
      alertLevel: fnStockAlert(row.quantity, row.reorder_level),
      lagMs: fnLag(row.__source_ts_ms, now),
      op: row.__op ? String(row.__op) : null,
      sourceTs: row.__source_ts_ms ?? null,
    };
  });

  liveStock.sort((a, b) => a.quantity - b.quantity);

  return {
    tickets,
    liveStock,
    counts: {
      ordersInMongo: await db.collection("orders").countDocuments(),
      tickets: tickets.length,
      inventory: liveStock.length,
    },
  };
}

export async function categoryMapReduce() {
  const db = await getMongo();
  const command = await db.command({
    mapReduce: "order_items",
    map: new Code(`
      function () {
        emit(String(this.product_id), { qty: Number(this.quantity) || 0, lines: 1 });
      }
    `),
    reduce: new Code(`
      function (key, values) {
        var acc = { qty: 0, lines: 0 };
        for (var i = 0; i < values.length; i++) {
          acc.qty += values[i].qty;
          acc.lines += values[i].lines;
        }
        return acc;
      }
    `),
    out: { inline: 1 },
  });
  const raw = (command.results ?? []) as { _id: string; value: { qty: number; lines: number } }[];

  const products = await db.collection("products").find({}).toArray();
  const byId = new Map(products.map((p) => [Number(p.id), p]));

  const byCategory: Record<string, { qty: number; lines: number; skuCount: number }> = {};
  for (const row of raw) {
    const product = byId.get(Number(row._id));
    const cat = String(product?.category ?? "necunoscut");
    if (!byCategory[cat]) byCategory[cat] = { qty: 0, lines: 0, skuCount: 0 };
    byCategory[cat].qty += Number(row.value?.qty ?? 0);
    byCategory[cat].lines += Number(row.value?.lines ?? 0);
    byCategory[cat].skuCount += 1;
  }

  return { raw, byCategory };
}
