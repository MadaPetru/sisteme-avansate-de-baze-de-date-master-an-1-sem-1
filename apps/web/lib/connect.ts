const CONNECT = () => process.env.CONNECT_URL ?? "http://127.0.0.1:8083";

export async function connectGet(path: string) {
  const res = await fetch(`${CONNECT()}${path}`, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`Kafka Connect ${path} → HTTP ${res.status}`);
  }
  return res.json();
}

export async function connectPost(path: string) {
  const res = await fetch(`${CONNECT()}${path}`, { method: "POST", cache: "no-store" });
  if (!res.ok && res.status !== 202 && res.status !== 204) {
    const text = await res.text();
    throw new Error(text || `Kafka Connect ${path} → HTTP ${res.status}`);
  }
  return { ok: true };
}

export async function listConnectorStatus() {
  try {
    const names: string[] = await connectGet("/connectors");
    const details = await Promise.all(
      names.map(async (name) => {
        try {
          const status = await connectGet(`/connectors/${name}/status`);
          return { name, status, error: null as string | null };
        } catch (error) {
          return { name, status: null, error: error instanceof Error ? error.message : "eroare" };
        }
      }),
    );
    return details;
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Connect indisponibil",
      connectors: [] as never[],
    };
  }
}
