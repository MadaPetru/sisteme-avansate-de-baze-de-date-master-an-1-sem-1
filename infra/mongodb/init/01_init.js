const dbName = "zilnic";
db = db.getSiblingDB(dbName);

db.createUser({
  user: "zilnic_app",
  pwd: "zilnic_app",
  roles: [{ role: "readWrite", db: dbName }],
});

const orderTicketSchema = {
  bsonType: "object",
  title: "OrderTicket",
  required: ["orderId", "status", "customerName", "lines", "totalAmount"],
  properties: {
    orderId: { bsonType: ["int", "long", "double"], description: "ID comandă MySQL" },
    status: { bsonType: "string" },
    customerName: { bsonType: "string" },
    phone: { bsonType: "string" },
    totalAmount: { bsonType: ["double", "int", "decimal", "long"] },
    pickupSlot: { bsonType: ["date", "string", "null"] },
    slaMinutes: { bsonType: ["int", "double", "long"] },
    slaLabel: { bsonType: "string" },
    lines: {
      bsonType: "array",
      items: {
        bsonType: "object",
        required: ["productId", "name", "quantity"],
        properties: {
          productId: { bsonType: ["int", "long", "double"] },
          sku: { bsonType: "string" },
          name: { bsonType: "string" },
          quantity: { bsonType: ["int", "long", "double"] },
          unitPrice: { bsonType: ["double", "int", "decimal", "long"] },
        },
      },
    },
    replicatedAt: { bsonType: ["date", "null"] },
  },
};

const inventorySnapshotSchema = {
  bsonType: "object",
  title: "InventorySnapshot",
  required: ["id", "quantity"],
  properties: {
    id: { bsonType: ["int", "long", "double"], description: "product_id din MySQL" },
    quantity: { bsonType: ["int", "long", "double"] },
    reorder_level: { bsonType: ["int", "long", "double"] },
    alertLevel: { bsonType: "string" },
    __source_ts_ms: { bsonType: ["long", "int", "double"] },
    __op: { bsonType: "string" },
  },
};

db.createCollection("order_tickets", {
  validator: { $jsonSchema: orderTicketSchema },
  validationLevel: "moderate",
});

db.createCollection("inventory_live", {
  validator: { $jsonSchema: inventorySnapshotSchema },
  validationLevel: "moderate",
});

db.createCollection("replication_stats");
db.createCollection("stored_functions");
db.createCollection("customers");
db.createCollection("products");
db.createCollection("orders");
db.createCollection("order_items");
db.createCollection("payments");

db.order_tickets.createIndex({ orderId: 1 }, { unique: true });
db.order_tickets.createIndex({ status: 1, pickupSlot: 1 });
db.inventory_live.createIndex({ quantity: 1 });
db.orders.createIndex({ status: 1, created_at: -1 });
db.order_items.createIndex({ order_id: 1 });
db.products.createIndex({ category: 1, name: 1 });

function fn_line_total(quantity, unitPrice) {
  return Math.round(Number(quantity) * Number(unitPrice) * 100) / 100;
}

function fn_stock_alert(quantity, reorderLevel) {
  const q = Number(quantity);
  const r = Number(reorderLevel ?? 8);
  if (q <= 0) return "epuizat";
  if (q <= r) return "critic";
  if (q <= r * 2) return "scazut";
  return "ok";
}

function fn_sla_minutes(createdAt, pickupSlot) {
  const start = createdAt ? new Date(createdAt).getTime() : Date.now();
  const end = pickupSlot ? new Date(pickupSlot).getTime() : start + 2 * 3600 * 1000;
  return Math.round((end - start) / 60000);
}

function fn_sla_label(slaMinutes, status) {
  if (["collected", "cancelled"].includes(status)) return "inchis";
  if (slaMinutes <= 30) return "urgent";
  if (slaMinutes <= 90) return "normal";
  return "relaxat";
}

function fn_picking_progress(lines, pickedCount) {
  const total = Array.isArray(lines) ? lines.length : 0;
  if (total === 0) return 0;
  return Math.round((Number(pickedCount) / total) * 100);
}

function fn_replication_lag_ms(sourceTs, mongoTs) {
  const src = Number(sourceTs || 0);
  const dst = mongoTs ? new Date(mongoTs).getTime() : Date.now();
  if (!src) return null;
  return Math.max(0, dst - src);
}

const functions = [
  { _id: "fn_line_total", value: fn_line_total.toString(), description: "Calculează valoarea unei linii de picking." },
  { _id: "fn_stock_alert", value: fn_stock_alert.toString(), description: "Clasifică stocul: epuizat / critic / scăzut / ok." },
  { _id: "fn_sla_minutes", value: fn_sla_minutes.toString(), description: "Minute rămase până la intervalul de ridicare." },
  { _id: "fn_sla_label", value: fn_sla_label.toString(), description: "Etichetă SLA pentru ecranul din magazin." },
  { _id: "fn_picking_progress", value: fn_picking_progress.toString(), description: "Procent de linii pregătite." },
  { _id: "fn_replication_lag_ms", value: fn_replication_lag_ms.toString(), description: "Lag replicare sursă vs Mongo." },
];

db.stored_functions.deleteMany({});
db.stored_functions.insertMany(functions);

try {
  db.system.js.deleteMany({ _id: { $in: functions.map((f) => f._id) } });
  functions.forEach((f) => {
    db.system.js.insertOne({ _id: f._id, value: eval("(" + f.value + ")") });
  });
} catch (e) {
  print("system.js optional: " + e);
}

db.replication_stats.insertOne({
  _id: "bootstrap",
  note: "Colecție pentru snapshot-uri de metrici calculate din aplicație și din laboratorul de haos.",
  createdAt: new Date(),
});
