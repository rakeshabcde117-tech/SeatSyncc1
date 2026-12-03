# SeatSync interview prep

Practice answering these out loud in about 60 seconds each.

### 1. Walk me through what happens when two users click the same seat.
Both requests reach `POST /shows/:id/holds`. Each one runs a Lua script on Redis. Redis is single-threaded and runs a whole script atomically, so one script finishes before the other starts. The first finds the key empty and sets it to `userA:token` with a 5-minute TTL. The second finds it owned by someone else and gets back a conflict list, so the API returns 409 and the client marks the seat as held. The winner sees a PENDING booking with a countdown.

### 2. Why Lua and not `SET NX`?
`SET NX` is atomic for **one** key. A booking spans many keys. With one `SET NX` per seat you can end up with partial locks and a rollback that races too. A Lua script makes the whole check-then-set over N keys atomic.

### 3. What if the user never pays?
The Redis key expires, so the seat is free immediately. Redis also publishes a keyspace `expired` event, which the API turns into a `released` socket event, so the seat turns green on every screen. A sweeper job marks the booking EXPIRED in MongoDB within 15 seconds.

### 4. What if the lock expires *while* payment is processing?
Before charging, `verifyAndExtend` confirms we still own every seat and guarantees at least 60 seconds more of TTL. MongoDB's `expiresAt` is also pushed back, so the sweeper won't expire it mid-payment. If the hold had already lapsed, we return 410 and don't charge.

### 5. Redis says you hold the seat. Why do you also need MongoDB checks?
Redis isn't the source of truth. It can be flushed, fail over and lose recent writes, or a lock can expire at the worst moment. The final commit is a conditional update (`bookedSeats: { $nin: seats }`) inside a transaction, and a unique partial index on `{show, seats}` for CONFIRMED bookings makes a duplicate impossible at the storage level.

### 6. Why a transaction?
Two writes must agree: the seat inventory (`Show.bookedSeats`) and the booking status. Without a transaction, a crash between them leaves seats sold with no confirmed booking, or the reverse. `session.withTransaction` also retries automatically on transient write conflicts, for example two bookings for the same show committing at once. This needs a replica set, which is why docker-compose runs Mongo with `--replSet`.

### 7. How does idempotency work?
The client generates an `Idempotency-Key` for each payment attempt. The server runs `SET idem:pay:user:key processing NX EX 60`.
- Claimed: process the request and store `{status, body}` for 24 hours.
- Already done: replay the stored response, with the header `Idempotent-Replayed: true`.
- Still processing: 409.
- Same key with a different body: 422.
- 5xx: delete the key so a retry is allowed.
Separately, a `paylock:<bookingId>` mutex stops two charges even with different keys, and a confirmed booking simply returns itself.

### 8. What happens if payment succeeds but the seat is gone at commit?
The transaction throws (the conditional update fails, or E11000 from the unique index). We refund the charge, mark the booking FAILED, release our locks and return 409 with "your payment has been refunded". The `double_bookings_prevented` counter goes up.

### 9. How do real-time updates work with multiple servers?
A socket connected to replica A won't get events emitted on replica B. So every replica PUBLISHes seat events to one Redis channel and SUBSCRIBEs to it. Each replica emits to its own sockets in room `show:<id>`. The client uses websocket-only transport, so Nginx needs no sticky sessions.

### 10. Why the `{showId}` in the Redis key?
It's a Redis Cluster hash tag. Only the part inside braces is hashed, so all seats of a show land in the same slot. Multi-key Lua scripts must touch one slot, so this keeps the design cluster-ready.

### 11. How did you load test it, and what did you measure?
k6 ran 100 constant VUs for 60 seconds. Each VU asks for the *best* seats (so everyone fights over the same ones), holds them, pays, then retries the payment with the same key to check idempotency. Thresholds: p95 under 500 ms, under 1% errors (409s count as expected). Afterwards `npm run verify` audits MongoDB: no seat in two confirmed bookings, and inventory equals the sum of confirmed bookings. *(Quote your real numbers here.)*

### 12. What would you change for production?
- A real payment gateway with webhooks, plus a reconciliation job for REFUND_PENDING.
- Refresh tokens in httpOnly cookies.
- Redis Sentinel or Cluster.
- Prometheus metrics and tracing.
- The outbox pattern for events.
- A per-user hold cap across shows to stop seat hoarding.

### 13. What's the bottleneck at 10× traffic?
Hot shows: every commit writes the same Show document, so transactions on it serialise and retry. Options include splitting seats into per-row or per-section documents, or a `seats` collection with one document per seat and a unique index.

### 14. Time complexity of "best available"?
O(rows × cols × count) in the worst case. It scans each aisle-bounded block with a sliding check. At 140 seats that's trivial, and it's pure and unit-tested.
