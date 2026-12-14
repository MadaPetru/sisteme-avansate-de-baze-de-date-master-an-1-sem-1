"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const links = [
  { href: "/", label: "Acasă" },
  { href: "/casa", label: "Scriere MySQL" },
  { href: "/picking", label: "Citire Mongo" },
  { href: "/teste", label: "Teste Kafka" },
  { href: "/replicare", label: "Metrici" },
];

export function Nav() {
  const path = usePathname();
  return (
    <header className="border-b border-ink/10 bg-white">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs text-ink/60">MySQL → Kafka → MongoDB</p>
          <h1 className="mt-0.5 text-xl font-semibold tracking-tight">Zilnic</h1>
        </div>
        <nav className="flex flex-wrap gap-1">
          {links.map((link) => {
            const active = path === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`rounded px-3 py-1.5 text-sm ${
                  active ? "bg-ink text-white" : "text-ink/80 hover:bg-ink/5"
                }`}
              >
                {link.label}
              </Link>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
