import type { ReactNode } from "react";

export function Explain({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="panel p-5 text-sm leading-relaxed text-ink/80">
      <p className="mb-2 text-xs uppercase tracking-[0.2em] text-moss">{title}</p>
      <div className="space-y-2">{children}</div>
    </aside>
  );
}
