import { callProcedure, firstResult } from "@/lib/mysql";
import { getMongo } from "@/lib/mongo";
import { CDC_TOPIC_LIST, DLQ_TOPIC, consumerLag, topicHighWatermarks } from "@/lib/kafka";
import { listConnectorStatus } from "@/lib/connect";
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

export async function GET() {
  try {
    const packet = await callProcedure("sp_source_counts");
    const mysqlCounts = firstResult(packet)[0] as Record<string, number> | undefined;
    const db = await getMongo();

    const mongoCounts: Record<string, number> = {};
    for (const table of TABLES) {
      mongoCounts[table] = await db.collection(MONGO_COLLECTIONS[table]).countDocuments();
    }

    const mismatches = TABLES.map((table) => {
      const mysql = Number(mysqlCounts?.[table] ?? 0);
      const mongo = mongoCounts[table] ?? 0;
      return {
        table,
        mysql,
        mongo,
        missingInMongo: Math.max(0, mysql - mongo),
        extraInMongo: Math.max(0, mongo - mysql),
      };
    });

    let kafka: Record<string, { high: number; partitions: number }> | { error: string } | null = null;
    let lag: number | null = null;
    try {
      kafka = await Promise.race([
        topicHighWatermarks(),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("Kafka timeout (broker down?)")), 5000)),
      ]);
      lag = await Promise.race([
        consumerLag("connect-zilnic-mongo-sink", "zilnic.zilnic.orders"),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
    } catch (error) {
      kafka = { error: error instanceof Error ? error.message : "Kafka indisponibil" };
    }

    const connectors = await Promise.race([
      listConnectorStatus(),
      new Promise<{ error: string; connectors: never[] }>((resolve) =>
        setTimeout(() => resolve({ error: "Connect timeout", connectors: [] }), 5000),
      ),
    ]);
    const capturedAt = Date.now();

    await db.collection("replication_stats").insertOne({
      capturedAt: new Date(capturedAt),
      mysqlCounts,
      mongoCounts,
      mismatches,
      kafka,
      lag,
    });

    return Response.json({
      ok: true,
      capturedAt,
      mysqlCounts,
      mongoCounts,
      mismatches,
      lostMessagesEstimate: mismatches.reduce((s, m) => s + m.missingInMongo, 0),
      kafka,
      sinkLagOrders: lag,
      dlqHighWatermark: kafka && !("error" in kafka) ? kafka[DLQ_TOPIC]?.high ?? 0 : null,
      connectors,
      cdcTopics: CDC_TOPIC_LIST,
    });
  } catch (error) {
    return jsonError(error, 500);
  }
}
