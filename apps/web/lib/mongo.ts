import { MongoClient, type Db } from "mongodb";

let client: MongoClient | null = null;
let dbPromise: Promise<Db> | null = null;

export async function getMongo(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const uri =
        process.env.MONGODB_URI ??
        "mongodb://zilnic_app:zilnic_app@127.0.0.1:27017/zilnic?authSource=zilnic";
      client = new MongoClient(uri);
      await client.connect();
      return client.db(process.env.MONGODB_DB ?? "zilnic");
    })();
  }
  return dbPromise;
}

export async function storedFunctionBody(id: string): Promise<string> {
  const db = await getMongo();
  const doc = await db.collection("stored_functions").findOne({ _id: id as never });
  if (!doc?.value) {
    throw new Error(`Funcția Mongo ${id} lipsește. Verifică init-ul containerului.`);
  }
  return String(doc.value);
}
