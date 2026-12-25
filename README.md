# Event Management System — Backend API

A practical, intermediate-level backend API built with **Node.js**, **Express.js**, **MySQL**, **Prisma ORM**, and **JWT** authentication. It demonstrates relational modeling, role-based authorization, a two-stage event approval workflow, transaction-safe concurrency handling, real MySQL automated testing, and measurable database query optimization.

## Technology Stack

- **Runtime:** Node.js (JavaScript ES6+)
- **Framework:** Express.js
- **Database:** MySQL (InnoDB)
- **ORM & Migrations:** Prisma ORM / Prisma Migrate
- **Authentication:** JWT (`jsonwebtoken`) + `bcrypt`
- **Testing:** Jest + Supertest (against a separate MySQL test database)
- **Benchmarking:** Prisma Client + `mysql2/promise` (`EXPLAIN` + `Bytes_sent`)
- **Manual Testing:** Postman (`postman_collection.json`)

## Key Features

- Secure user registration and login with `bcrypt` hashing and JWT authentication.
- Role-based access control (`USER`, `ADMIN`) with zero public privilege escalation.
- Full CRUD for events with strict ownership validation.
- Two-stage approval workflow (`PENDING` → `APPROVED`); pending events stay hidden from public listings and reject registrations.
- Public event filtering by date, date range, location, combined filters, and pagination.
- Transaction-safe registration & cancellation using MySQL atomic conditional updates and a composite unique constraint on `(userId, eventId)`.
- Automated Jest + Supertest suite including real MySQL concurrency tests.
- Reproducible 12,000-row MySQL benchmark comparing unoptimized vs optimized listing queries.

## Database Schema

Three primary models (`prisma/schema.prisma`):

- **User (`users`)**: `id`, `name`, `email` (unique), `password`, `role` (`USER` | `ADMIN`), `createdAt`
- **Event (`events`)**: `id`, `title`, `description` (`TEXT`), `dateTime`, `location`, `capacity`, `bookedSeats`, `status` (`PENDING` | `APPROVED`), `createdBy`, `createdAt`, `updatedAt`
  - Indexes: `idx_events_status_datetime`, `idx_events_status_location_datetime`, `idx_events_created_by`
- **Registration (`registrations`)**: `id`, `userId`, `eventId`, `registeredAt`
  - Composite unique constraint: `uq_registrations_user_event (userId, eventId)`
  - Indexes: `idx_registrations_user_id`, `idx_registrations_event_id`

## Project Structure

```text
event-management-system/
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed-admin.js
├── src/
│   ├── config/          # Environment validation & Prisma client
│   ├── controllers/     # HTTP request/response handlers
│   ├── middleware/      # JWT auth, RBAC, centralized error handler
│   ├── routes/          # Express route definitions
│   ├── services/        # Business logic & MySQL transactions
│   ├── utils/           # AppError, asyncHandler, formatters
│   ├── validators/      # Input & query validation
│   └── app.js
├── tests/               # Jest + Supertest suite (incl. real MySQL concurrency)
├── benchmarks/          # Baseline vs optimized MySQL query benchmarks
├── postman_collection.json
├── server.js
└── package.json
```

## Setup Instructions

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Create MySQL databases** (one for development/benchmarking, one separate database for automated tests):
   ```sql
   CREATE DATABASE event_management_system;
   CREATE DATABASE event_management_system_test;
   ```

3. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your MySQL credentials and a strong `JWT_SECRET`.

4. **Generate Prisma client and apply migrations:**
   ```bash
   npm run prisma:generate
   npm run prisma:migrate
   ```
   Apply the same schema to the test database:
   ```powershell
   $env:DATABASE_URL="mysql://root:YOUR_PASSWORD@127.0.0.1:3306/event_management_system_test"
   npx prisma migrate deploy
   ```

5. **Seed the initial administrator account:**
   ```bash
   npm run seed:admin
   ```

6. **Start the server:**
   ```bash
   npm run dev   # development with --watch
   npm start     # production
   ```

## API Endpoints

### Authentication
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | Public | Register a new `USER` account |
| POST | `/api/auth/login` | Public | Authenticate and receive a JWT |

### Events
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/events` | User | Create a new event (`PENDING`) |
| GET | `/api/events` | Public | List `APPROVED` events (supports `date`, `startDate`, `endDate`, `location`, `page`, `limit`) |
| GET | `/api/events/:id` | Public (owner/admin for pending) | View a single event |
| PATCH | `/api/events/:id` | Owner | Update own event (cannot change `status` or reduce `capacity < bookedSeats`) |
| DELETE | `/api/events/:id` | Owner | Delete own event |
| GET | `/api/users/my-events` | User | List events created by the logged-in user |

### Registrations
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | `/api/events/:id/register` | User | Register atomically for an approved future event |
| DELETE | `/api/events/:id/register` | User | Cancel registration atomically and free the seat |
| GET | `/api/users/my-registrations` | User | List logged-in user's registrations |

### Administrator
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/admin/events/pending` | Admin | List events awaiting approval |
| PATCH | `/api/admin/events/:id/approve` | Admin | Approve a pending event |
| GET | `/api/admin/events` | Admin | List all events (optional `status` filter) |

### Health
| Method | Endpoint | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | Public | Service health check |

Use `Authorization: Bearer <token>` for protected endpoints. Import `postman_collection.json` into Postman for ready-made requests.

## Transaction Safety & Concurrency Handling

Registration executes inside a Prisma interactive transaction (`prisma.$transaction`) against MySQL InnoDB:

1. Verifies the event exists, has `status = 'APPROVED'`, and has `dateTime > now`.
2. Executes an **atomic conditional update** on the event row:
   ```sql
   UPDATE events
   SET bookedSeats = bookedSeats + 1, updatedAt = ?
   WHERE id = ?
     AND status = 'APPROVED'
     AND dateTime > ?
     AND bookedSeats < capacity
   ```
   InnoDB takes a row lock on the target event row, so concurrent requests cannot push `bookedSeats` above `capacity`.
3. Inserts the `registrations` row in the same transaction. The composite unique constraint `UNIQUE(userId, eventId)` prevents duplicates; if a duplicate slips in concurrently, Prisma throws `P2002` and the **entire transaction rolls back** so `bookedSeats` stays exact.

Cancellation deletes the registration via `deleteMany({ where: { userId, eventId } })` inside a transaction and only decrements `bookedSeats` (with `AND bookedSeats > 0`) when `deleted.count === 1`, preventing double-decrement races and negative seat counts.

## Running Automated Tests

All tests run against `TEST_DATABASE_URL` (a separate MySQL database) via `tests/setupEnv.js`:

```bash
npm test
npm run test:concurrency
```

## Running the Query Optimization Benchmark

```bash
npm run seed:benchmark
npm run benchmark
```

Results and `EXPLAIN` plans are saved to [`benchmarks/results.json`](benchmarks/results.json). See [`benchmarks/README.md`](benchmarks/README.md) for the exact measurement methodology.

### Verified Benchmark Summary (MySQL 9.7.4, 12,000 events)

Both the upgraded production-style baseline and the optimized query apply identical database-level filtering (`status = 'APPROVED'`, `location`, `dateTime`), sorting, `skip`/`take` pagination, and concurrent `COUNT(*)`. The **only** difference is Prisma `select` projection (omitting `createdBy`, `createdAt`, `updatedAt`).

| Metric | Production-Style Baseline | Optimized | Change |
|---|---:|---:|---:|
| Database result-set data volume (bytes) | 14,280 | 12,440 | **−12.89%** |
| MySQL `Bytes_sent` delta (bytes) | 13,001.2 | 11,764.2 | **−9.51%** |
| Rows examined (`EXPLAIN` estimate) | 1,500 (750 + 750) | 1,500 (750 + 750) | Identical |
| Rows returned by MySQL | 21 | 21 | Identical |
| HTTP response payload (bytes) | 12,978 | 12,978 | Identical |
| Average execution time (ms) | 3.569 | 2.535 | −28.97% |

**Previous unoptimized baseline (no DB pagination, no `select`):** `533,723 → 12,440 bytes` (**−97.67%**).  
**Upgraded baseline result:** **−12.89%** (below the 25–35% target range because `description` dominates row size and is required by both responses; the 3 omitted columns save 1,840 bytes per 20-row page). See [`benchmarks/README.md`](benchmarks/README.md) for full details.
