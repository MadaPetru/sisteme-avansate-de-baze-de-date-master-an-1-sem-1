export function mysqlMessage(error: unknown) {
  if (error && typeof error === "object" && "sqlMessage" in error) {
    return String((error as { sqlMessage: string }).sqlMessage);
  }
  if (error instanceof Error) return error.message;
  return "Eroare necunoscută";
}

export function jsonError(error: unknown, status = 400) {
  return Response.json({ ok: false, error: mysqlMessage(error) }, { status });
}
