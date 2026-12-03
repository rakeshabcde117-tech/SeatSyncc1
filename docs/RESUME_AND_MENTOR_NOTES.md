# Resume entry + mentor notes

## Final resume entry (each bullet fits on one line, ≤ 99 characters)

**SeatSync – Real-Time Ticket Booking** | Node.js, Express, MongoDB, Redis, Socket.IO, React, Docker

- Developed a full-stack movie booking app with JWT auth, live seat maps, history and cancellations.
- Built all-or-nothing Redis Lua seat locks with TTL auto-release to block partial and double holds.
- Kept data consistent with MongoDB transactions, a unique-seat index and idempotent payment APIs.
- Load-tested with k6 at 100 concurrent users: 0 double bookings, <500 ms p95; Dockerized end to end.

Optional 5th bullet, if you have the space:

- Synced live seat updates across API replicas with Socket.IO, Redis Pub/Sub and keyspace events.

> ⚠️ Only keep the numbers in bullet 4 once you've run `k6 run k6/booking-rush.js` and `npm run verify` yourself. Put **your measured** p95 there (it's usually well under 500 ms locally). If an interviewer asks, show them the k6 summary screenshot.

---

## What I changed, as your mentor, and why

### 1. "Atomic SET NX with TTL" became a Lua script
Your original idea locks each seat with its own `SET NX`. That breaks for multi-seat bookings. Suppose a user wants A1, A2 and A3, gets A1 and A2, and loses A3 to someone else. You now hold partial locks and have to roll them back, and another race can happen during that rollback. One Lua script checks **all** the seats and sets **all** of them atomically, or sets none. Interviewers love this point.

### 2. Lock ownership
The lock value is `userId:holdToken`, not just `"1"`. Release and extend scripts compare the owner first. Without this, a slow request whose lock already expired could delete **someone else's** newer lock. This is the classic distributed-lock bug.

### 3. Three layers of defence, not one
Redis can be flushed or fail over. So a sale is final only when MongoDB says so:
- a conditional update, `bookedSeats: { $nin: seats }`
- inside a **transaction** with the booking status change
- backed by a **unique partial multikey index**, so the database itself refuses a second confirmed booking of the same seat.

### 4. Idempotency done properly
Each key is claimed with `SET NX` and the response is stored for 24 hours. A replay returns the identical body. A different body sent with the same key gets a 422. A request still in flight gets a 409. A 5xx frees the key so the client can retry. On top of that, a **per-booking pay mutex** stops a double charge even when the client sends two *different* keys.

### 5. Features added to stand out
- Live seat map that works across **2 API replicas** (Redis Pub/Sub)
- Instant seat release when a hold expires (Redis keyspace notifications)
- Auto-refund when a payment loses the commit race
- "Best available seats" algorithm
- An in-app **Concurrency lab** that shows idempotency working, which makes a great live demo
- Admin control room with conflict, replay and expiry counters
- `race-test` and `verify-integrity` scripts as proof, plus a CI pipeline

### 6. Engineering hygiene
zod-validated env and request bodies, a central error format with stable error codes, a Redis-backed rate limiter (fails open), graceful shutdown, health checks, structured JSON logs, non-root Docker images and an Nginx reverse proxy.

---

## Honest advice
You told me you haven't built this before. That's fine, but **own it before you put it on your resume**:
1. Run it locally (Docker option) and click through every flow.
2. Run `npm run race`, then k6, then `npm run verify`. Screenshot the results.
3. Read `server/src/services/booking.service.js` and `server/src/lib/seatLock.js` line by line until you can explain them without notes.
4. Push it to your own GitHub with real commits, and ideally deploy it (Railway, Render, a VPS with Docker).
5. Go through `docs/INTERVIEW_PREP.md` out loud.

A project you can defend for 20 minutes beats three you can't.
