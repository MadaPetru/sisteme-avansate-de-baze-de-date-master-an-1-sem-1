import { callProcedure, firstResult, nthResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const packet = await callProcedure("sp_get_order_details", [Number(id)]);
    return Response.json({
      ok: true,
      order: firstResult(packet)[0] ?? null,
      items: nthResult(packet, 1),
      payments: nthResult(packet, 2),
    });
  } catch (error) {
    return jsonError(error, 500);
  }
}
