import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const body = await request.json().catch(() => ({ method: "card" }));
    const packet = await callProcedure("sp_finalize_order", [
      Number(id),
      String(body.method ?? "card"),
    ]);
    return Response.json({ ok: true, order: firstResult(packet)[0] });
  } catch (error) {
    return jsonError(error);
  }
}
