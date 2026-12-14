import { callProcedure, firstResult } from "@/lib/mysql";
import { getMongo } from "@/lib/mongo";
import { jsonError } from "@/lib/errors";

export const dynamic = "force-dynamic";

const TABLES = ["customers", "products", "inventory", "orders", "order_items", "payments"] as const;
const MONGO_COLLECTIONS: Record<(typeof TABLES)[number], string> = {
  customers: "customers",
  products: "products",
  inventory: "inventory_live",
  orders: "orders",
  order_items: "order_items",
  payments: "payments",
};

/** Contor rapid MySQL vs Mongo — fără Kafka/Connect (pentru UI live). */
export async function GET() {
  try {
    const packet = await callProcedure("sp_source_counts");
    const mysqlCounts = firstResult(packet)[0] as Record<string, number> | undefined;
    const db = await getMongo();

    const mongoCounts: Record<string, number> = {};
    await Promise.all(
      TABLES.map(async (table) => {
        mongoCounts[table] = await db.collection(MONGO_COLLECTIONS[table]).countDocuments();
      }),
    );

    let lostMessagesEstimate = 0;
    for (const table of TABLES) {
      lostMessagesEstimate += Math.max(0, Number(mysqlCounts?.[table] ?? 0) - (mongoCounts[table] ?? 0));
    }

    return Response.json({
      ok: true,
      capturedAt: Date.now(),
      mysqlCounts,
      mongoCounts,
      lostMessagesEstimate,
    });
  } catch (error) {
    return jsonError(error, 500);
  }
}
