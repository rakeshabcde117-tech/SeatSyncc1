# SeatSync 🎟️ — every seat, exactly once

A real-time movie ticket booking platform designed around one hard problem: **many people clicking the same seat at the same millisecond**, with no double booking and no double charge.

**Stack:** Node.js · Express · MongoDB (transactions) · Redis (Lua, Pub/Sub, keyspace events) · Socket.IO · React (Vite) · JWT · Docker · Nginx · k6

---

## What makes it different

| Feature | Why it matters |
|---|---|
| **All-or-nothing seat locks (Redis Lua)** | Booking 3 seats either locks all 3 or none. Separate `SET NX` calls can leave partial holds behind. |
| **3-layer double-booking defence** | Redis lock → conditional MongoDB write → **unique multikey index**. Even if a layer has a bug, the database rejects the duplicate. |
| **MongoDB transactions** | The seat inventory and the booking status change commit together, or not at all. |
| **Stripe-style idempotency keys** | Retries and double clicks replay the first result. A per-booking pay mutex blocks two charges even with different keys. |
| **Live seat map across replicas** | Socket.IO + Redis Pub/Sub. Two API replicas run behind Nginx and every screen updates. |
| **Instant release on timeout** | Redis keyspace notifications free an expired hold on every screen right away. A sweeper keeps MongoDB in step. |
| **Auto-refund on a lost race** | If a seat sells between payment and commit, the payment is refunded and the booking is marked `FAILED`. |
| **"Best available" seat picker** | Finds N adjacent seats that don't cross an aisle, scored by viewing angle. |
| **Concurrency lab in the UI** | One button fires duplicate payments with the same key and shows that only one charge went through. Useful for demos. |
| **Admin control room** | Revenue, occupancy, and live counters for conflicts blocked, replays served and holds expired. |
| **Proof scripts** | `race-test` (100 users, 1 seat), `k6` load test and `verify` (a database integrity audit). |

---

## Architecture

```mermaid
flowchart LR
  B[React client] -- HTTP /api --> N[Nginx]
  B -- WebSocket --> N
  N --> A1[API replica 1]
  N --> A2[API replica 2]
  A1 & A2 -- Lua locks / idempotency / rate limit --> R[(Redis)]
  A1 & A2 -- transactions --> M[(MongoDB replica set)]
  R -- Pub/Sub + expiry events --> A1 & A2
```

### Booking flow

```mermaid
sequenceDiagram
  participant U as User
  participant API
  participant R as Redis
  participant M as MongoDB
  U->>API: POST /shows/:id/holds {seats}
  API->>R: EVAL lock.lua (all seats or none, TTL 5 min)
  R-->>API: ok / conflicting seats
  API->>M: re-check sold seats, create PENDING booking
  API-->>U: 201 booking + expiresAt (countdown starts)
  Note over R: TTL lapses → keyspace event → seats freed live
  U->>API: POST /bookings/:id/pay (Idempotency-Key)
  API->>R: SET NX idem key + pay mutex, verify & extend lock
  API->>API: charge (mock gateway)
  API->>M: TRANSACTION: Show.bookedSeats $nin → $push · Booking PENDING→CONFIRMED
  API->>R: release locks, PUBLISH "booked"
  API-->>U: 200 confirmed + ticket code
```

### The three layers against double booking

1. **Redis Lua lock** (`src/lib/seatLock.js`): checks and sets every seat in one atomic script. The lock value is `userId:holdToken`, so only the owner can release or extend it. The `{showId}` hash tag keeps it Redis Cluster-safe.
2. **Conditional write** (`booking.service.js → commitBooking`): `Show.updateOne({ bookedSeats: { $nin: seats } }, { $push: … })` succeeds only if none of the seats are sold.
3. **Unique index** (`models/Booking.js`): `{ show, seats }` is unique with `partialFilterExpression: { status: 'CONFIRMED' }`. MongoDB itself rejects two confirmed bookings that share a seat.

---

## Quick start

### Option A: everything in Docker (recommended)

```bash
docker compose up --build -d
docker compose run --rm api npm run seed     # demo data
open http://localhost:8080
```

Demo logins: `demo@seatsync.dev / Demo@1234` · `admin@seatsync.dev / Admin@1234`

> Open the same show in two browser windows, logged in as different users, and watch seats lock live.

### Option B: local dev with hot reload

```bash
docker compose up -d mongo redis             # infra only

cd server && cp .env.example .env && npm install
npm run seed && npm run dev                  # API on :4000

cd ../client && npm install && npm run dev   # UI on :5173 (proxies /api + websockets)
```

---

## Proving it works

```bash
# 1. Unit + Lua tests (Lua tests need Redis on localhost:6379)
cd server && npm test

# 2. Race test: 100 users grab ONE seat at the same instant -> exactly 1 winner,
#    then 5 parallel payments with one key -> charged once.
RATE_LIMIT_ENABLED=false npm run dev        # in another terminal
npm run race

# 3. Load test with k6: 100 VUs fighting over the best seats of 3 shows
RATE_LIMIT_ENABLED=false docker compose up -d --build
k6 run k6/booking-rush.js

# 4. Audit the database after the load: no seat sold twice, inventory consistent
cd server && npm run verify     # in Docker: docker compose run --rm api npm run verify
```

The k6 thresholds fail the run if p95 latency is ≥ 500 ms or if more than 1% of requests error. 409 conflicts are expected outcomes and are not counted as errors.

> 📌 Record **your own** numbers from the k6 summary (p95, bookings, conflicts) and quote those.

---

## API

| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/api/auth/register` | – | rate limited |
| POST | `/api/auth/login` | – | rate limited |
| GET | `/api/auth/me` | user | |
| GET | `/api/movies` | – | movies with upcoming shows and seats left |
| GET | `/api/movies/:id` | – | |
| POST | `/api/movies` | admin | |
| POST | `/api/shows` | admin | layout validated: every row in exactly one tier |
| GET | `/api/shows/:id/seats` | optional | booked / held / held by me / your active hold |
| GET | `/api/shows/:id/best-seats?count=N` | – | adjacent-seat suggestion |
| POST | `/api/shows/:id/holds` | user | `{ seats: ["F8","F9"] }` → PENDING booking |
| GET | `/api/bookings?status=&page=` | user | history, paginated |
| GET | `/api/bookings/:id` | user | |
| POST | `/api/bookings/:id/pay` | user | **requires `Idempotency-Key`**; `{ simulate: "fail" }` for demos |
| POST | `/api/bookings/:id/cancel` | user | releases a hold, or refunds a confirmed booking (before cutoff) |
| GET | `/api/admin/stats` | admin | revenue, occupancy, concurrency counters |
| GET | `/health` | – | Mongo + Redis status |

Errors always look like `{ "error": { "code": "SEATS_UNAVAILABLE", "message": "...", "details": {...} } }`.

Socket.IO: emit `show:join <showId>` and listen for `seats:update { type: held|released|booked, seats, reason }`.

---

## Project structure

```
server/
  src/
    config/        env (zod-validated), MongoDB, Redis
    lib/           seatLock (Lua), events (Pub/Sub bridge), seats (pure helpers), metrics, logger
    middleware/    auth (JWT), idempotency, rateLimit, validate (zod), error
    models/        User, Movie, Show, Booking (+ unique seat index)
    services/      booking (hold/pay/cancel/expire), show, payment (mock gateway)
    routes/        auth, movies, shows, bookings, admin
    jobs/          expirySweeper
  scripts/         seed, race-test, verify-integrity
  test/            node:test unit + Lua tests
client/            React + Vite: live seat map, checkout with countdown, tickets, admin
k6/                load test
docker-compose.yml Mongo replica set, Redis, 2× API, Nginx + static client
```

## Design decisions and trade-offs

- **Redis for holds, MongoDB for truth.** Holds are short-lived and very contended, which suits Redis. Sales are permanent, so they go in MongoDB with transactions and constraints. If Redis is lost, holds disappear, but no sold seat is ever lost.
- **TTL-based holds** need no cleanup job for the locks themselves. The sweeper only fixes up booking statuses.
- **Websocket-only transport** means the load balancer needs no sticky sessions.
- **The mock payment gateway** is isolated in `payment.service.js` behind `charge()` and `refund()`, so you can swap in Razorpay or Stripe.
- **JWT in localStorage** keeps the demo simple. In production, use httpOnly refresh-token cookies.

## Possible extensions

Razorpay/Stripe webhooks · refresh-token rotation · waitlist that auto-offers released seats · QR e-tickets · Prometheus `/metrics` + Grafana · OpenTelemetry tracing · Redis Cluster / Sentinel.
