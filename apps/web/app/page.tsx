import Link from "next/link";

export default function HomePage() {
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <section className="panel p-6">
        <h2 className="text-2xl font-semibold">Zilnic</h2>
        <p className="mt-2 text-sm leading-6 text-ink/80">
          Magazin click &amp; collect. Casa scrie în MySQL, Kafka replică, Mongo e ecranul din magazin.
        </p>
        <p className="mt-2 font-mono text-xs text-ink/60">MySQL → Kafka → MongoDB</p>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <Link href="/teste" className="panel block p-5 hover:border-moss/40">
          <h3 className="font-semibold">Teste Kafka</h3>
          <p className="mt-1 text-sm text-ink/65">+10 / +100 / +1000 comenzi, sink down, Kafka down, recovery.</p>
        </Link>
        <Link href="/replicare" className="panel block p-5 hover:border-moss/40">
          <h3 className="font-semibold">Metrici</h3>
          <p className="mt-1 text-sm text-ink/65">MySQL vs Mongo, lag, DLQ.</p>
        </Link>
        <Link href="/casa" className="panel block p-5 hover:border-moss/40">
          <h3 className="font-semibold">Scriere MySQL</h3>
          <p className="mt-1 text-sm text-ink/65">O comandă pe rând, manual.</p>
        </Link>
        <Link href="/picking" className="panel block p-5 hover:border-moss/40">
          <h3 className="font-semibold">Citire Mongo</h3>
          <p className="mt-1 text-sm text-ink/65">Ce a ajuns după replicare.</p>
        </Link>
      </div>
    </div>
  );
}
