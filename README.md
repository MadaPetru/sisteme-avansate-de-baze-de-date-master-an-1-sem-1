# Zilnic — replicare MySQL → Kafka → MongoDB

Proiect academic **tema 27 SABD**: flux de replicare în timp real între o bază relațională (casa magazinului) și o bază NoSQL (ecranul de pregătire click & collect). Totul rulează **local**. Serviciile de date sunt în Docker; aplicația Next.js pornește pe host.

## Scenariu

**Zilnic** este un magazin de proximitate. Clientul comandă din aplicație sau de la casă, magazinul pregătește punga, clientul ridică. MySQL garantează stocul și plata. Kafka mută fiecare schimbare. MongoDB alimentează ecranul din spatele tejghelei, fără să interogheze casa.

## Pornire

Cerințe: Docker Desktop, Node.js 20+.

```bash
docker compose up -d --build
```

Așteaptă până `zilnic-connect-init` a ieșit cu succes (conectorii Debezium + Mongo Sink). Verificări:

- Kafka UI: http://127.0.0.1:8080
- Kafka Connect: http://127.0.0.1:8083/connectors
- MySQL: `127.0.0.1:3306` user `zilnic_app` / `zilnic_app`
- MongoDB: `127.0.0.1:27017` user `zilnic_app` / `zilnic_app` (authSource `zilnic`)

```bash
cd apps/web
copy .env.example .env.local
npm install
npm run dev
```

Deschide http://127.0.0.1:3000

## Ce face fiecare ecran

| Rută | Rol |
| --- | --- |
| `/` | Prezentare temă 27 + flux MySQL → Kafka → Mongo |
| `/casa` | Scriere MySQL (doar `CALL` proceduri) |
| `/picking` | Citire Mongo (read-model după replicare) |
| `/teste` | **Scenarii Kafka**: sink/source down, Kafka down, catch-up mii mesaje, restart |
| `/replicare` | Metrici: mismatch, lag, DLQ, conectori |

## Livrabile temă 27

- Configurație Kafka / Connect: `infra/connect/`
- Dashboard: `/replicare` și Kafka UI
- Referat: `docs/referat.md`

## Resetare date

```bash
docker compose down -v
docker compose up -d --build
```
