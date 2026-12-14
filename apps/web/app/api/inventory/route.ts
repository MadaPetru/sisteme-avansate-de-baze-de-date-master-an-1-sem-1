import { callProcedure, firstResult } from "@/lib/mysql";
import { jsonError } from "@/lib/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const packet = await callProcedure("sp_list_inventory");
    return Response.json({ ok: true, inventory: firstResult(packet) });
  } catch (error) {
    return jsonError(error, 500);
  }
}
