import { jsonError } from "@/lib/errors";
import { listInfra, restartService, startService, stopService } from "@/lib/docker";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const services = await listInfra();
    return Response.json({ ok: true, services });
  } catch (error) {
    return jsonError(error, 500);
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = String(body.action ?? "");
    const service = String(body.service ?? "");

    if (action === "stop") {
      const result = await stopService(service);
      return Response.json({ ok: true, action, service, result });
    }
    if (action === "start") {
      const result = await startService(service);
      return Response.json({ ok: true, action, service, result });
    }
    if (action === "restart") {
      const result = await restartService(service);
      return Response.json({ ok: true, action, service, result });
    }

    return jsonError(new Error("Acțiune invalidă. Folosește stop | start | restart."), 400);
  } catch (error) {
    return jsonError(error, 500);
  }
}
