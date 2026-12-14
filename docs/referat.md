# Replicare de date în timp real între SQL și NoSQL utilizând Apache Kafka

**Proiect:** Sisteme avansate de baze de date — tema 27  
**Aplicație:** Zilnic — magazin de proximitate click & collect  
**Tehnologii:** MySQL 8, Apache Kafka 3.7 (KRaft), Kafka Connect, Debezium, MongoDB 7, Next.js  
**Rulare:** local, infrastructură în Docker Compose, aplicația pe host

---

## 1. Descrierea temei

Tema 27 cere un **flux de replicare în timp real** între o bază de date relațională și una NoSQL, cu analiză de **performanță** și de **pierderi de mesaje**. Livrabilele sunt configurația Kafka, un dashboard și un raport tehnic.

În industrie, această problemă apare ori de câte ori un sistem de vânzare (OLTP) trebuie să alimenteze ecrane operaționale, căutare sau analize, fără a-și pierde garanțiile ACID. Pattern-ul se numește *Change Data Capture* (CDC): baza sursă emite un jurnal de schimbări; un bus de evenimente le transportă; un *sink* construiește un model de citire.

### 1.1 Scenariul Zilnic

Zilnic este un magazin de proximitate (lactate, panificație, fructe, carne, băuturi, conserve, igienă) care oferă **click & collect**: clientul plătește, magazinul pregătește punga, clientul ridică în intervalul anunțat.

Fără replicare, ecranul din spatele tejghelei ar interoga MySQL-ul casei la fiecare 1–2 secunde. Sub încărcare de seară (pâine, lapte, apă) apar lock-uri pe `inventory` și întârzieri la plată. Cu Kafka, casa scrie o singură dată; ecranul citește un document MongoDB deja denormalizat.

Fluxul util zilnic:

1. Operatorul deschide comanda (`sp_create_order`).
2. Adaugă produse cu verificare de stoc (`sp_add_order_item` + `fn_available_stock`).
3. Încasează. Procedura `sp_finalize_order` folosește un **cursor** pe linii, scade stocul atomic, aplică reducerea de fidelitate, scrie plata.
4. Binlog-ul MySQL în format ROW este citit de Debezium.
5. Topicurile `zilnic.zilnic.*` primesc evenimentele.
6. MongoDB Sink scrie colecțiile `orders`, `order_items`, `inventory_live` etc.
7. Ecranul de pregătire materializează `order_tickets` cu funcții JS stocate (`$function`).

### 1.2 Motivația tehnologiilor

**MySQL 8.** SGBD relațional cu limbaj procedural (stored procedures / functions), cursori, HANDLER-e, constrângeri CHECK și FK. Potrivit pentru plăți și stoc: o comandă fie se finalizează complet, fie se anulează. Binlog ROW este standardul Debezium.

**Apache Kafka (KRaft).** Jurnal durabil, partiționat, cu offset-uri explicite. Permite măsurarea lag-ului (high watermark minus offset consumer) și a mesajelor respinse (topic DLQ). KRaft elimină ZooKeeper, deci topologia locală are un singur nod broker+controller.

**Kafka Connect + Debezium.** Nu scriem un producer în aplicație: orice `CALL` care modifică datele este capturat din jurnal. Aplicația rămâne ignorantă față de replicare — important pentru regula de curs „fără SQL în apelant” și pentru a nu uita evenimente.

**MongoDB 7.** Model document pentru tichetul de picking (client + linii + SLA într-un singur răspuns). Validator `$jsonSchema` joacă rolul de tipuri definite de utilizator (`OrderTicket`, `InventorySnapshot`). `$function` și `mapReduce` acoperă cerința NoSQL (funcții + MapReduce).

**Next.js pe host.** Interfață grafică, API routes care fac exclusiv `CALL` / agregări Mongo / metrici Kafka. Nu este containerizată, conform cerinței de rulare locală a aplicației.

---

## 2. Descrierea bazei de date relaționale

### 2.1 Diagrama conceptuală

```
customers 1──N orders 1──N order_items N──1 products 1──1 inventory
                 │
                 1
                 │
              payments
```

`inventory` este 1–1 cu `products` ca să existe o singură linie blocată la `FOR UPDATE` în timpul plății.

### 2.2 Structura tabelelor

| Tabel | Rol | Cheie | Observații |
| --- | --- | --- | --- |
| `customers` | Clienți magazin | `id` | telefon și `loyalty_code` unice |
| `products` | Catalog | `id`, `sku` unic | categorie enumerată, TVA 0/5/9/19% |
| `inventory` | Stoc curent | `product_id` PK/FK | `quantity >= 0`, prag de reorder |
| `orders` | Antet comandă | `id` | statusuri: draft → paid → picking → ready → collected / cancelled |
| `order_items` | Linii | `id`, unic (order, product) | `quantity > 0` |
| `payments` | Plată 1–1 cu comanda | `id`, `order_id` unic | card / cash / voucher |

### 2.3 Constrângeri de integritate

- **FK** cu `ON DELETE RESTRICT`: nu se șterge un produs vândut.
- **CHECK** pe status, canal, TVA, cantități, sume.
- **UNIQUE** pe telefon, email, SKU, linie de comandă, plată.
- **Tranzacții** în proceduri: `START TRANSACTION` + `EXIT HANDLER FOR SQLEXCEPTION` + `ROLLBACK` + `RESIGNAL`.

### 2.4 Funcții (3)

| Funcție | Semantica |
| --- | --- |
| `fn_available_stock(product_id)` | Cantitatea din `inventory`, sau -1 la excepție |
| `fn_order_total(order_id)` | SUM(line_total) |
| `fn_customer_discount(customer_id)` | 0 / 5% / 10% după numărul de comenzi plătite |

Aplicația le invocă și indirect, din proceduri, și direct (`SELECT fn_...(?)`) printr-o listă albă.

### 2.5 Proceduri (inclusiv 2 cu cursor)

| Procedură | Cursor | Excepții | Rol |
| --- | --- | --- | --- |
| `sp_create_order` | nu | client inexistent | deschide draft |
| `sp_add_order_item` | nu | stoc, status, produs inactiv | adaugă linie |
| `sp_finalize_order` | **da** (linii) | stoc epuizat între timp | scade stoc, plată |
| `sp_cancel_order` | **da** (restituire) | status terminal | anulare + refund |
| `sp_adjust_inventory` | nu | stoc negativ | recepție / corecție |
| `sp_daily_sales_report` | **da** (vânzări zi) | handler | raport casă |
| `sp_list_*` / `sp_get_order_details` | nu | — | citiri fără SQL ad-hoc |
| `sp_mark_order_status` | nu | tranziție invalidă | picking/ready/collected |
| `sp_source_counts` | nu | — | cardinalități pentru dashboard |
| `sp_chaos_burst_orders` | nu | limite 1–50 | laborator încărcare |

`sp_finalize_order` este inima ACID: cursorul citește liniile, fiecare produs este `FOR UPDATE`, scăderea este condiționată. Dacă o linie eșuează, tot ticket-ul de plată dispare.

### 2.6 Conexiunea aplicației cu MySQL

Pool `mysql2` (`lib/mysql.ts`). Numele de procedură trece prin `Set` — nu se poate concatena SQL din UI. Parametrii sunt bind-uri `?`. Nu există `INSERT`/`UPDATE` în TypeScript.

---

## 3. Descrierea bazei NoSQL

### 3.1 Colecții

| Colecție | Origine | Rol |
| --- | --- | --- |
| `customers`, `products`, `orders`, `order_items`, `payments` | sink CDC | replica 1:1 a tabelelor |
| `inventory_live` | sink pe topic inventory | stoc pentru ecran, tip `InventorySnapshot` |
| `order_tickets` | materializare `$function` | tichet picking, tip `OrderTicket` |
| `stored_functions` | init | corpul celor 6 funcții JS |
| `replication_stats` | dashboard | istoric mismatch |

### 3.2 Tipuri definite de utilizator

MongoDB nu are `CREATE TYPE` ca SQL. Echivalentul academic, și cel folosit în producție, este **`$jsonSchema`**:

- **OrderTicket** — `orderId`, `status`, `customerName`, `lines[]`, `totalAmount`, `slaLabel`.
- **InventorySnapshot** — `id` (product_id), `quantity`, `alertLevel` opțional, câmpuri Debezium `__op`, `__source_ts_ms`.

Validare `moderate`: documentele vechi nu blochează migrarea, documentele noi sunt verificate.

### 3.3 Șase funcții JS

Stocate la init în `stored_functions` și `system.js`, invocate cu `$function`:

1. `fn_line_total` — cantitate × preț.
2. `fn_stock_alert` — epuizat / critic / scăzut / ok.
3. `fn_sla_minutes` — minute până la `pickup_slot`.
4. `fn_sla_label` — urgent / normal / relaxat / închis.
5. `fn_picking_progress` — procent linii.
6. `fn_replication_lag_ms` — `now - source.ts_ms`.

Mongod Community 7 are JavaScript activ implicit (`$function` și `mapReduce`).

### 3.4 MapReduce

Endpoint `/api/mongo/mapreduce` execută `mapReduce` pe `order_items`:

- **map:** `emit(product_id, { qty, lines })`
- **reduce:** sumă cantități și linii
- **post:** join cu `products.category` în aplicație, rezultat `byCategory`

Este motorul clasic MapReduce (nu `$group`), cerut de fișa disciplinei.

---

## 4. Descrierea aplicației

### 4.1 Structura (diagrama de „clase” / module)

| Modul | Responsabilitate |
| --- | --- |
| `lib/mysql.ts` | pool, listă albă proceduri, `CALL` |
| `lib/mongo.ts` | client, citire corp funcții |
| `lib/kafka.ts` | KafkaJS admin: high watermark, lag |
| `lib/connect.ts` | REST Kafka Connect pause/resume/status |
| `lib/picking.ts` | agregare `$function` + materializare `order_tickets` |
| `app/api/*` | HTTP subțire peste module |
| `app/casa` | operator casă |
| `app/picking` | magazin |
| `app/stoc` | comparație SQL/NoSQL |
| `app/replicare` | dashboard temă 27 |
| `app/laborator` | experimente pierderi |

Nu există ORM care să genereze SQL. UI-ul este React Client Components; datele vin din API.

### 4.2 Diagrama de stări a comenzii

```
draft → awaiting_payment → paid → picking → ready → collected
                ↘               ↘
                 cancelled        cancelled (cu restituire stoc)
```

Casa mută draft/awaiting_payment → paid/cancelled. Magazinul mută paid → picking → ready → collected, tot prin procedură, ca replicarea să rămână pe același canal CDC.

### 4.3 Workflow operator

1. Deschide `/casa`, alege client, `sp_create_order`.
2. Adaugă SKU-uri. Dacă stocul e insuficient, MySQL semnalează `45000` și UI-ul afișează mesajul.
3. Încasează. Cursorul scade stocul.
4. Trece pe `/picking` (sau așteaptă 1–3 s). Tichetul apare din Mongo, cu lag în milisecunde.
5. Marchează picking / gata / predat.
6. `/replicare` confirmă că `orders` MySQL = `orders` Mongo.

### 4.4 Interfață

Limbă română, texte explicative pe fiecare ecran (ce bază se citește, ce înseamnă un lag). Estetică „magazin”: crem, verde mușchi. Grafice Recharts pe dashboard.

Capturi recomandate pentru prezentare (de făcut după `npm run dev`):

- Casa cu o comandă deschisă
- Tichet picking cu SLA
- Stoc MySQL vs Mongo după o ajustare
- Dashboard cu bar chart mismatch
- Kafka UI cu topicurile `zilnic.zilnic.*`
- Laborator: jurnal burst + pause sink

---

## 5. Configurația Kafka și a replicării

### 5.1 Topologie Docker

Servicii: `mysql`, `mongodb`, `kafka` (KRaft), `kafka-connect` (imagine Debezium + jar Mongo Sink), `connect-init`, `kafka-ui`.

Listener-e Kafka:

- intern `kafka:9092` (Connect, UI)
- extern `localhost:9094` (aplicația de pe Windows)

### 5.2 Source Debezium

Fișier: `infra/connect/mysql-source.json`

- `snapshot.mode=initial` — copiază datele existente (seed-ul) la primul start
- `ExtractNewRecordState` — în topic rămâne rândul, nu plicul Debezium brut
- `add.fields=op,table,source.ts_ms` — pentru lag
- `errors.deadletterqueue.topic.name=zilnic.dlq`

User `debezium` are `REPLICATION SLAVE`, `REPLICATION CLIENT`, `SELECT`, `RELOAD`, `LOCK TABLES`. Binlog: ROW, `FULL` image, GTID ON.

### 5.3 Sink MongoDB

Fișier: `infra/connect/mongo-sink.json`

- `PartialValueStrategy` pe câmpul `id` — upsert după cheia de business
- mapare `inventory` → colecția `inventory_live`
- DLQ comun pentru analiza respingerilor

### 5.4 Metrici de performanță și pierderi

Dashboard-ul calculează, la 5 secunde:

- cardinalitate MySQL (`sp_source_counts`) vs `countDocuments` Mongo
- `missingInMongo` = max(0, mysql − mongo) — **pierdere sau întârziere**
- high watermark pe topicuri CDC și pe DLQ
- lag consumer grup sink pe `zilnic.zilnic.orders`
- starea task-urilor Connect (RUNNING / FAILED / PAUSED)

Interpretare:

| Simptom | Cauză probabilă |
| --- | --- |
| missing > 0, sink PAUSED | mesaje în Kafka, nedeservite |
| missing > 0, sink RUNNING, lag mare | backpressure Mongo |
| DLQ high watermark crește | eveniment invalid (schemă, cheie) |
| missing = 0 după resume | recuperare at-least-once |

Kafka este at-least-once pe acest lanț: un restart poate rescrie același document (idempotent prin `_id = {id}`).

---

## 6. Plan de experimente (capitol de teste)

Protocolul este implementat în `/laborator`.

**Experiment A — linie de bază.** Conectori RUNNING. Burst 10 comenzi. Se notează timpul până `lostMessagesEstimate = 0`. Valoare așteptată local: 1–5 s (snapshot deja făcut, un singur broker).

**Experiment B — pierdere temporară (sink oprit).** Pause `zilnic-mongo-sink`. Burst 10. MySQL crește, Mongo stă. `missingInMongo` ≈ 10 pe `orders` plus liniile asociate. Resume. Contoarele trebuie să se alinieze. Concluzie: „pierderea” era **întârziere**, jurnalul Kafka a ținut mesajele.

**Experiment C — source oprit.** Pause Debezium. O vânzare la casă. Mongo nu se mișcă. Resume. Debezium continuă din binlog/GTID. Verifică că nu s-a pierdut comanda.

**Experiment D — MapReduce.** După câteva vânzări, job-ul pe categorii trebuie să reflecte `order_items` replicate.

Rezultatele (tabel timp, mismatch, DLQ) se copiază aici înainte de predarea PDF:

| Exp | Setup | t aliniere | max missing | DLQ |
| --- | --- | --- | --- | --- |
| A | RUNNING | _de completat_ | | |
| B | sink pause | _de completat_ | | |
| C | source pause | _de completat_ | | |

---

## 7. Securitate și limite ale prototipului

Parolele sunt didactice (`zilnic_app` / `zilnic_root`) și stau în compose — **nu** pentru producție. Un singur broker Kafka, RF=1: dacă volumul dispare, jurnalul dispare. Sink-ul nu face join: denormalizarea picking este la citire. `$function` este convenabil academic, dar în producție se preferă aggregation fără JS.

---

## 8. Concluzii și recomandări

Replicarea CDC MySQL → Kafka → MongoDB desparte **scrierea corectă** de **citirea rapidă**. Pentru un magazin de proximitate, asta înseamnă casă care nu se blochează după ecranul de pregătire, și un ecran care arată explicit dacă datele sunt rămase în urmă.

Tema 27 este acoperită astfel:

- flux real-time demonstrabil din UI
- configurație Connect versionată în git local
- dashboard de lag, mismatch, DLQ
- laborator care produce date pentru capitolul de performanță

Recomandări de continuare: un al doilea magazin (multi-tenant), Schema Registry, teste de încărcare cu k6, alertă când `missingInMongo > 0` mai mult de 15 s.

---

## 9. Bibliografie

1. Debezium Documentation — MySQL Connector, ExtractNewRecordState.  
2. Apache Kafka Documentation — KRaft, consumer offsets, dead letter queues.  
3. MongoDB Kafka Connector — sink strategies, idempotent upserts.  
4. MongoDB Manual — `$jsonSchema`, `$function`, `mapReduce`.  
5. MySQL 8 Reference — stored programs, cursors, SIGNAL/RESIGNAL, binary log.  
6. Kleppmann, M. *Designing Data-Intensive Applications*. O’Reilly. Capitolele despre log-uri și replicare.  
7. Fișa disciplinei SABD — cerințe proiect (proceduri, funcții, MapReduce, referat 10–20 pagini).

---

## Anexa A. Pornire locală

Vezi `README.md` din rădăcina proiectului.

## Anexa B. Mapare cerințe fișă ↔ implementare

| Cerință | Unde |
| --- | --- |
| ≥ 5 tabele relaționale | 6 tabele MySQL |
| constrângeri | FK, UNIQUE, CHECK |
| ≥ 3 funcții SQL | `fn_*` |
| ≥ 5 proceduri, 2 cu cursor, excepții | `03_procedures.sql` |
| fără SQL în apelant | `lib/mysql.ts` whitelist CALL |
| GUI | Next.js, limba română |
| NoSQL ≥ 2 colecții, 6 funcții, 2 tipuri | Mongo init + `$function` |
| MapReduce | `/api/mongo/mapreduce` |
| Kafka + dashboard + raport | compose, `/replicare`, acest fișier |
