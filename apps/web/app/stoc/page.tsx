import { redirect } from "next/navigation";

/** Pagină simplificată: stocul e vizibil din Scriere MySQL + Metrici / Teste. */
export default function StocRedirect() {
  redirect("/teste");
}
