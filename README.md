# Payments Take-Home

This repo contains a take-home interview task. Read [TASK.md](./TASK.md) for the full brief.

## Run locally

### 1. Install stub providers

```bash
cd stubs && npm install
```

### 2. Install the payments service

From the repo root:

```bash
npm install
```

### 3. Start ProviderAlpha (webhook) and ProviderBeta (polling)

Terminal A (webhook must hit your app; path below matches the default in this service):

```bash
cd stubs
WEBHOOK_URL=http://127.0.0.1:3000/webhooks/provider-alpha node provider-alpha.js
```

Terminal B:

```bash
cd stubs
node provider-beta.js
```

### 4. Start the payments service

Terminal C:

```bash
npm start
```

By default the API listens on **port 3000** and stores SQLite data in `./data/payments.db`.

### 5. Try the API

Initiate (example — ProviderAlpha):

```bash
curl -s -X POST http://127.0.0.1:3000/charges \
  -H 'Content-Type: application/json' \
  -d '{"amount":100,"phoneNumber":"+254711000000","currency":"KES","provider":"PROVIDER_ALPHA","requestId":"req-1"}'
```

Check status (use `id` from the response):

```bash
curl -s http://127.0.0.1:3000/charges/<id>
```

ProviderBeta example: same `POST`, but `"provider":"PROVIDER_BETA"`.

**Forced failure (stubs):** use phone `"phoneNumber":"+00000000000"` to get a failed outcome.

### Environment variables

| Variable                | Default                 | Purpose                               |
| ----------------------- | ----------------------- | ------------------------------------- |
| `PORT`                  | `3000`                  | HTTP port                             |
| `DB_PATH`               | `./data/payments.db`    | SQLite file                           |
| `PROVIDER_ALPHA_URL`    | `http://127.0.0.1:4001` | Alpha base URL                        |
| `PROVIDER_BETA_URL`     | `http://127.0.0.1:4002` | Beta base URL                         |
| `WORKER_INTERVAL_MS`    | `200`                   | Background tick interval              |
| `BETA_POLL_BASE_MS`     | `250`                   | Initial backoff base                  |
| `BETA_POLL_MAX_MS`      | `8000`                  | Backoff cap                           |
| `BETA_POLL_DEADLINE_MS` | `90000`                 | Max time polling Beta before `failed` |

### Tests

```bash
npm test
```

Includes an idempotency test: two identical `requestId` submissions must only call the provider `POST /charge` once.

---

## Design decisions

### Async / sub-300ms initiate response

`POST /charges` only **inserts** a `pending` row in SQLite and returns **immediately** (no `await` on provider HTTP). A small background worker calls each provider’s `POST /charge` and, for Beta, polls `GET /status/:providerRef` with **exponential backoff** and a **hard deadline** so polling never runs forever.

### Persistence

**SQLite** (via `better-sqlite3`): file-backed, ACID, survives process restarts without extra infrastructure. WAL mode is enabled for safer concurrent reads/writes.

### Idempotency

`request_id` has a **UNIQUE** constraint. The first insert wins; a duplicate `requestId` hits the constraint, loads the existing charge, and returns **200** with the same resource (first create returns **201**). The worker only initiates provider calls for rows that still have `provider_ref IS NULL`, so a replayed request never schedules a second provider charge.

### Extensibility (third provider)

HTTP routes and the worker loop stay generic. To add `PROVIDER_GAMMA`: implement the same initiation (and polling/webhook handling pattern), extend validation in `src/app.js`, and add a branch in `src/worker.js` / `src/providerRegistry.js`. No change to the core “enqueue pending row → worker drains” model.

---

## With more time

- Structured logging, metrics, and request tracing.
- Webhook authenticity (signatures, replay protection).
- Migrate to Postgres + explicit job queue (SQS/BullMQ) for horizontal scale.
