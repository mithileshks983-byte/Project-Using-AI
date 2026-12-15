# 365 FITNESS — AI-Powered Gym Management

A complete gym management system for **365 FITNESS**, Bengaluru — built with Node.js, Express, MySQL 8 and a dependency-free HTML/CSS/JS frontend. Dark glassmorphism UI with neon lime, cyan and magenta accents, a public landing page and separate **Owner** and **Trainer** dashboards with built-in AI coaching tools.

> **365 Days of Dedication.**

---

## Features

### Public landing page
- Hero section, live gym stats, membership plans (loaded from the database), the 365 Edge / AI bento section, management preview, location with Google Maps link + QR code, and footer.
- No trainer profile cards or "Our Trainers" section by design.
- Clients do **not** log in and there is no customer portal. Membership plans are sold in person at the gym.

### Roles (only two)
| Role | Login | Access |
| --- | --- | --- |
| **Owner** | Email + password | Everything: all clients across all trainers, trainer management, transactions, AI tools |
| **Trainer** | Employee ID + password (direct login, **no OTP**) | Own clients only, own overview stats, AI tools |

- Only the Owner and approved Trainers can add, update or delete clients.
- Trainers can only see and manage clients assigned to them (enforced server-side).
- Owner can add trainers, approve/reject their access and delete trainers without clients or payment history.

### Owner dashboard
- Stats cards: Total Revenue, Monthly Income, Pending Renewals, Active Members, Total Clients.
- Revenue bar chart for the last 6 months, package mix breakdown, renewals needing attention, recent payments.
- All-client management with search and filters (status, package, trainer), photo thumbnails, color-coded status badges, trainer assignment.
- Trainers roster with client count, active clients, revenue, approve/reject/delete, last login.
- Transaction history with filters (search, date range, package, trainer, type) and CSV export.

### Trainer dashboard
- Overview with own client counts, active/expiring/expired, client revenue and follow-up list.
- Own-client roster with search/filter, photo thumbnails, status badges and quick renew/edit.

### Client management
- Membership auto-calculates `end_date = start_date + duration_days` and derives status automatically:
  - `Expired`: end date has passed
  - `Expiring Soon`: 0–5 days left (including expiry day)
  - `Active`: more than 5 days left
- Client photo capture live from webcam or upload from disk (JPG/PNG/WEBP/GIF, max 5 MB) stored in `public/uploads/customers/`.
- Payment ledger: creating a client records a `New` transaction; changing the amount paid records an adjustment transaction (`Other`) so revenue always matches the total collected; deleting a client cascades their payments.

### AI tools (Owner + Trainer)
- **AI Workout Planner** — goal, experience, days/week, equipment and injuries produce a 7-day plan with warm-ups, exercises, sets/reps, rest days, progression and safety notes.
- **AI Diet Planner** — goal, veg / non-veg / vegan / keto, calorie target and allergies produce a full day of meals (breakfast, lunch, dinner, snacks), each with an Indian and an international option, calories/macros and allergy-safe swaps.
- **AI BMI & Progress Checker** — BMI score, category, healthy weight range and practical advice, plus a local weekly weight log with an SVG trend chart and pace suggestions (stored in the browser per user).
- Plans can be downloaded as `.txt` from the result card.
- Works **offline** with the built-in rule-based engine. Optionally add an OpenAI-compatible API key and the server will try the LLM first, falling back to the local engine on any error or missing key.

### Membership expiry notifications
- In-process cron via `node-cron` runs daily at **00:00** in `APP_TIMEZONE` (default `Asia/Kolkata`).
- Recalculates every client's status, then sends reminders **5 days before expiry** and **on expiry day**.
- Channels: email via Nodemailer (SMTP) and generic SMS / WhatsApp webhooks. Each reminder attempt is flagged per client per day, so retries and restarts never duplicate messages.
- Renewing/updating the end date clears the flags so the new cycle gets fresh reminders.
- An external scheduler can also trigger `GET /api/cron/expiry?key=<CRON_SECRET>` (or header `x-cron-key`).

### Forgot / reset password (Owner + Trainer)
- One-time 6-digit code, valid for 15 minutes, stored as a bcrypt hash in `password_resets`.
- Delivered by email and/or configured webhooks. In non-production with no delivery channel configured, the API returns `dev_code` (and shows it in the reset dialog) for local testing.
- Forgot-password responses are generic so account existence is not leaked.

### Security
- bcrypt password hashing (10 rounds), JWT auth (`Authorization: Bearer <token>`), Helmet security headers with a strict CSP, CORS allow-list, rate limiting on login and password-reset routes, server-side validation, parameterized SQL queries and role/ownership checks on every route.

---

## Tech stack

- **Backend:** Node.js 18+, Express 4, mysql2, jsonwebtoken, bcryptjs, multer, helmet, cors, express-rate-limit, node-cron, nodemailer, dotenv
- **Database:** MySQL 8+
- **Frontend:** Plain HTML, CSS and vanilla JS — no build step, no framework
- **QR code:** Static PNG at `public/assets/location-qr.png`

---

## Project structure

```
gym management/
├── server.js                  # Express app, security, routes, static frontend, startup
├── schema.sql                 # Full database schema (database + 6 tables)
├── package.json
├── .env.example               # Copy to .env
├── scripts/
│   ├── initDb.js              # npm run db:init  — creates DB + tables
│   ├── seed.js                # npm run seed     — JS seed (truncates + resets IDs)
│   ├── seed.sql               # Raw SQL seed (same data)
│   ├── runSeedSql.js          # npm run seed:sql — runs seed.sql through mysql2
│   └── check.js               # npm run check    — preflight check
├── src/
│   ├── config/db.js           # MySQL connection pool
│   ├── middleware/            # JWT auth + rate limiters
│   ├── routes/                # auth, customers, owner, packages, ai
│   ├── services/              # notificationService, aiService
│   ├── jobs/expiryJob.js      # Daily 00:00 status + reminder job
│   └── utils/helpers.js       # dates, status, validation, timezone helpers
└── public/
    ├── index.html             # Landing + dashboards + auth modal + AI tools
    ├── assets/                # favicon.svg, location-qr.png
    ├── css/                   # base, landing, dashboard, ai, modals, responsive
    ├── js/                    # api, app, clients, ai, owner, trainer, auth
    └── uploads/customers/     # Client photos (created at runtime)
```

---

## Local setup (Windows PowerShell / macOS / Linux)

### 1. Requirements
- Node.js 18 or newer
- MySQL 8 server running locally (or any MySQL 8-compatible host)

### 2. Install dependencies
```powershell
cd "gym management"
npm install
```
> If PowerShell blocks `npm.ps1` with an execution-policy error, use `npm.cmd` instead (e.g. `npm.cmd install`, `npm.cmd run seed`).

### 3. Create the database
Create the `gym_management` database and tables with the helper script:
```powershell
Copy-Item .env.example .env
# Edit .env with your MySQL credentials (DB_USER, DB_PASSWORD, DB_PORT, ...)
npm run db:init
```
`npm run db:init` connects as configured and runs `schema.sql`, which starts with:
```sql
CREATE DATABASE IF NOT EXISTS gym_management;
USE gym_management;
```
It is safe to run more than once.

Alternatively, using the MySQL CLI:
```powershell
Get-Content schema.sql -Raw | mysql -u root -p
# or in cmd/bash: mysql -u root -p < schema.sql
```

### 4. Seed demo data
```powershell
npm run seed
```
The seed script **truncates every table first and resets AUTO_INCREMENT**, then inserts:

- **Owner:** `Mithilesh K S` — `mithileshks983@gmail.com` / `MITHI`
- **Trainer:** `EMP001` — `Mithilesh K S`, `mithileshks983@gmail.com`, `8088189471`, password `MITHI`, approved and verified
- **Client:** `Mithilesh K S` assigned to `EMP001`, age 25, Male, phone/email above, no photo, `Monthly` package, `2026-12-03` → `2027-01-02`, paid `₹1,800`, status `Active`, no login password
- **Packages:**
  | Package | Duration | Price |
  | --- | --- | --- |
  | Monthly | 30 days | ₹1,800 |
  | 3 Months | 90 days | ₹4,000 |
  | 6 Months | 180 days | ₹6,500 |
  | Yearly | 365 days | ₹9,500 |
  | Personal Training 1 Month | 30 days | ₹5,000 |
  | Personal Training 3 Months | 90 days | ₹15,000 |
- **Transaction:** one `New` payment of ₹1,800 for the seeded client.

(`npm run seed:sql` runs the equivalent `scripts/seed.sql` file.)

### 5. Start the server
```powershell
npm start
# development with auto-restart:
npm run dev
```
Open **http://localhost:3000**.

Preflight check anytime:
```powershell
npm run check
```

### Login
- **Owner:** `mithileshks983@gmail.com` / `MITHI`
- **Trainer:** Employee ID `EMP001` / `MITHI`
- Clients have no login. The landing page buttons open the login modal for Owner/Trainer only.

---

## Environment variables (`.env`)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port |
| `NODE_ENV` | `development` | `production` disables `dev_code` in forgot-password responses |
| `APP_TIMEZONE` | `Asia/Kolkata` | Timezone for "today", statuses, monthly stats and the 00:00 cron |
| `CORS_ORIGIN` | _(blank)_ | Comma-separated extra allowed browser origins |
| `DB_HOST` / `DB_PORT` | `localhost` / `3306` | MySQL host and port |
| `DB_USER` / `DB_PASSWORD` | `root` / _(blank)_ | MySQL credentials |
| `DB_NAME` | `gym_management` | Database name |
| `DB_SSL` / `DB_SSL_REJECT_UNAUTHORIZED` | `false` / `false` | TLS for hosted MySQL providers |
| `JWT_SECRET` | _(example)_ | **Must** be a long random string in production |
| `JWT_EXPIRES_IN` | `12h` | Session lifetime |
| `CRON_SECRET` | _(blank)_ | Enables `GET /api/cron/expiry?key=...` when set |
| `AI_API_KEY` | _(blank)_ | Optional OpenAI-compatible key; blank = offline engine |
| `AI_API_BASE_URL` | `https://api.openai.com/v1` | Chat completions base URL |
| `AI_MODEL` | `gpt-4o-mini` | Model name |
| `AI_TIMEOUT_MS` | `20000` | LLM request timeout before falling back to local engine |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` / `SMTP_USER` / `SMTP_PASS` / `MAIL_FROM` | _(blank / 587 / false)_ | Email for reset codes and expiry reminders |
| `SMS_WEBHOOK_URL` / `SMS_WEBHOOK_TOKEN` | _(blank)_ | Generic SMS webhook (`POST { to, message, type, customer, meta }`, optional Bearer token) |
| `WHATSAPP_WEBHOOK_URL` / `WHATSAPP_WEBHOOK_TOKEN` | _(blank)_ | Generic WhatsApp webhook (same payload) |
| `NOTIFY_TIMEOUT_MS` | `10000` | Webhook timeout |

No AI key or SMTP/webhook setup is required for local use. Without SMTP, reset codes and notification summaries are logged to the console; in development the reset dialog shows the code (`dev_code`).

---

## API reference

All API responses are JSON. Protected routes expect `Authorization: Bearer <token>`. Dates use `YYYY-MM-DD`.

### Public
| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health check + database status |
| `GET` | `/api/public/stats` | `{ members, trainers, days: 365 }` for the landing page |
| `GET` | `/api/packages` | Active membership packages |

### Auth (Owner + Trainer only)
| Method | Path | Description |
| --- | --- | --- |
| `POST` | `/api/auth/owner/login` | `{ email, password }` → `{ token, user }` |
| `POST` | `/api/auth/trainer/login` | `{ employee_id, password }` → `{ token, user }` (no OTP) |
| `POST` | `/api/auth/forgot-password` | `{ role, identifier }` — `identifier` is owner email or trainer Employee ID/email |
| `POST` | `/api/auth/reset-password` | `{ role, identifier, code, new_password }` |
| `GET` | `/api/auth/me` | Current session user |

There is intentionally **no** `/api/auth/customer/login` endpoint (returns 404).

### Clients (Owner: all; Trainer: own only)
| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/customers` | List scoped clients (`?search=&status=&package_id=&trainer_id=` for owner) |
| `GET` | `/api/customers/:id` | Client detail + payment history |
| `POST` | `/api/customers` | Create client (`multipart/form-data`; fields `full_name, age, gender, phone, email, package_id, start_date, amount_paid, trainer_id?, photo?`) |
| `PUT` / `PATCH` | `/api/customers/:id` | Update client (same fields + `remove_photo=true`) |
| `DELETE` | `/api/customers/:id` | Delete client and cascade their transactions |

### Owner
| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/owner/stats` | Dashboard stats, 6-month revenue, package breakdown, attention list, recent payments |
| `GET` | `/api/owner/customers` | All clients across trainers |
| `GET` | `/api/owner/transactions` | Transaction history (`?search=&from=&to=&package_id=&trainer_id=&type=`) + summary |
| `GET` | `/api/owner/trainers` | Trainer roster with client counts and revenue |
| `POST` | `/api/owner/trainers` | Add trainer `{ name, employee_id, email?, phone?, password, status }` |
| `PATCH` | `/api/owner/trainers/:id/status` | `{ status: 'pending' | 'approved' | 'rejected' }` |
| `DELETE` | `/api/owner/trainers/:id` | Delete trainer (blocked with 409 if they have clients/payments) |

### AI (Owner + Trainer)
| Method | Path | Body |
| --- | --- | --- |
| `POST` | `/api/ai/workout-plan` | `{ goal, experience, days_per_week, equipment, injuries? }` |
| `POST` | `/api/ai/diet-plan` | `{ goal, dietary_preference, calorie_target, allergies? }` |
| `POST` | `/api/ai/bmi-check` | `{ height_cm, weight_kg, history?: [{ date, weight_kg }] }` |

### Scheduler
| Method | Path | Description |
| --- | --- | --- |
| `GET` / `POST` | `/api/cron/expiry?key=<CRON_SECRET>` | Run status recalculation + reminders now (also accepts `x-cron-key` header) |

---

## Membership expiry cron

- Schedule: **00:00 daily** in `APP_TIMEZONE` (`node-cron`), started with the server.
- On startup the job also runs a catch-up check if today's check hasn't happened yet; reminder flags make it idempotent.
- Reminder windows:
  - **5 days before expiry** (`days_left = 5`) → "expires in 5 days" message
  - **On expiry day** (`days_left = 0`) → "expires today" message
- Status rules: `days_left < 0` → `Expired`, `days_left <= 5` → `Expiring Soon`, otherwise `Active`.
- External fallback: the included GitHub Actions workflow `.github/workflows/daily-expiry.yml` calls `/api/cron/expiry` on a schedule; set the `CRON_SECRET` repository secret and update the URL to your deployment. You can also use cron-job.org or any scheduler.

---

## Deployment notes

- **Render Blueprint:** `render.yaml` in the repo root provisions a Node web service from the `gym management` folder. Provision a MySQL 8 database (Aiven, TiDB Cloud, Railway, etc.), enter the `DB_*` values, and set `JWT_SECRET`/`CRON_SECRET`. After the first deploy, run `npm run db:init` and `npm run seed` once against the hosted database (from your machine with `.env` pointing at it, or via a one-off shell) to create tables and the demo data. Change the seeded passwords immediately in production.
- **Uploads:** client photos are stored on local disk under `public/uploads/customers/`. On ephemeral filesystems (e.g. Render free) use a persistent disk or object storage for production.
- **AI:** leave `AI_API_KEY` blank to use the offline engine; set it (and optionally `AI_API_BASE_URL`, `AI_MODEL`) to enable LLM-enhanced plans with automatic fallback.
- **Never commit `.env`, `node_modules/` or uploaded client photos** — all are listed in `.gitignore`.

---

## Brand & contact

**365 FITNESS**
Marsandra, Yelahanka–Doddaballapur Main Road, Near Arjun Hospital, Bengaluru, Karnataka
Phone: +91 80881 89471 · Email: mithileshks983@gmail.com
Google Maps: https://maps.app.goo.gl/cXsUwXMPrY3kzMSR8?g_st=ac

> "Your only bad workout is the one that didn't happen."
