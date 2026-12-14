import { jsonError } from "@/lib/errors";
import { materializePickingTickets } from "@/lib/picking";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const data = await materializePickingTickets();
    return Response.json({ ok: true, ...data, source: "mongodb" });
  } catch (error) {
    return jsonError(error, 500);
  }
}
