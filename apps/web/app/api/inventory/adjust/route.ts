import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const packet = await callProcedure("sp_adjust_inventory", [
      Number(body.productId),
      Number(body.delta),
      String(body.reason ?? "ajustare manuală"),
    ]);
    return Response.json({ ok: true, inventory: firstResult(packet) });
  } catch (error) {
    return jsonError(error);
  }
}
