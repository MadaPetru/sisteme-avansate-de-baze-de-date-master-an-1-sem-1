import { Kafka } from "kafkajs";

const CDC_TOPICS = [
  "zilnic.zilnic.customers",
  "zilnic.zilnic.products",
  "zilnic.zilnic.inventory",
  "zilnic.zilnic.orders",
  "zilnic.zilnic.order_items",
  "zilnic.zilnic.payments",
];

export const DLQ_TOPIC = "zilnic.dlq";

let kafka: Kafka | null = null;

export function getKafka() {
  if (!kafka) {
    kafka = new Kafka({
      clientId: "zilnic-dashboard",
      brokers: (process.env.KAFKA_BROKERS ?? "127.0.0.1:9094").split(","),
      connectionTimeout: 2500,
      requestTimeout: 4000,
    });
  }
  return kafka;
}

export async function topicHighWatermarks() {
  const admin = getKafka().admin();
  await admin.connect();
  try {
    const existing = await admin.listTopics();
    const topics = [...CDC_TOPICS, DLQ_TOPIC].filter((t) => existing.includes(t));
    const result: Record<string, { high: number; partitions: number }> = {};
    for (const topic of topics) {
      const offsets = await admin.fetchTopicOffsets(topic);
      const high = offsets.reduce((sum, p) => sum + Number(p.high), 0);
      result[topic] = { high, partitions: offsets.length };
    }
    return result;
  } finally {
    await admin.disconnect();
  }
}

export async function consumerLag(groupId: string, topic: string) {
  const admin = getKafka().admin();
  await admin.connect();
  try {
    const offsets = await admin.fetchOffsets({ groupId, topics: [topic] });
    const hw = await admin.fetchTopicOffsets(topic);
    const hwMap = new Map(hw.map((p) => [p.partition, Number(p.high)]));
    let lag = 0;
    for (const t of offsets) {
      for (const p of t.partitions) {
        const high = hwMap.get(p.partition) ?? 0;
        const current = p.offset === "-1" ? 0 : Number(p.offset);
        lag += Math.max(0, high - current);
      }
    }
    return lag;
  } catch {
    return null;
  } finally {
    await admin.disconnect();
  }
}

export const CDC_TOPIC_LIST = CDC_TOPICS;
