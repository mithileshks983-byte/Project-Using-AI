# 365 FITNESS — AI-Powered Gym Management

A complete gym management system for **365 FITNESS**, Bengaluru — built with Node.js, Express, PostgreSQL (Supabase) and a dependency-free HTML/CSS/JS frontend. Dark glassmorphism UI with animated neon lime, cyan and magenta accents, a public landing page and separate **Owner** and **Trainer** dashboards with built-in AI coaching tools.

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
| **Owner** | Email + password | Everything: all clients across all trainers, trainers, partner owners, transactions, AI tools |
| **Trainer** | Employee ID + password (direct login, **no OTP**) | Own clients only, own overview stats, AI tools |

- Only the Owner (including partner Owners) and approved Trainers can add, update or delete clients.
- Trainers can only see and manage clients assigned to them (enforced server-side).
- Owner can add trainers, approve/reject their access and delete trainers without clients or payment history.
- **Partner Owners:** an Owner can add additional Owners (name, email, password) from the **Owners** tab. Every Owner has full owner capabilities — managing clients, trainers, transactions, partner owners, CSV export and AI tools. You cannot delete your own account, and at least one Owner account always remains.

### Owner dashboard
- Stats cards: Total Revenue, Monthly Income, Pending Renewals, Active Members, Total Clients.
- Revenue bar chart for the last 6 months, package mix breakdown, renewals needing attention, recent payments.
- All-client management with search and filters (status, package, trainer), photo thumbnails, color-coded status badges, trainer assignment.
- Trainers roster with client count, active clients, revenue, approve/reject/delete, last login.
- Owners roster: list all owners, add a partner owner, remove partner owners (self-delete blocked).
- Transaction history with filters (search, date range, package, trainer, type) and CSV export.

### Trainer dashboard
- Overview with own client counts, active/expiring/expired, client revenue and follow-up list.
- Own-client roster with search/filter, photo thumbnails, status badges and quick renew/edit.

### Client management
- Membership auto-calculates `end_date = start_date + duration_days` and derives status automatically:
  - `Expired`: end date has passed
  - `Expiring Soon`: 0–5 days left (including expiry day)
  - `Active`: more than 5 days left
- Client photo capture live from webcam or upload from disk (JPG/PNG/WEBP/GIF, max 5 MB):
  - With `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` set → stored in the Supabase Storage bucket `customer-photos` (auto-created, public read).
  - Otherwise → stored locally in `public/uploads/customers/`.
- Payment ledger: creating a client records a `New` transaction; changing the amount paid records an adjustment transaction (`Other`) so revenue always matches the total collected; deleting a client cascades their payments.

### AI tools (Owner + Trainer)
- **AI Workout Planner** — goal, experience, days/week, equipment and injuries produce a 7-day plan with warm-ups, exercises, sets/reps, rest days, progression and safety notes.
- **AI Diet Planner** — goal, veg / non-veg / vegan / keto, calorie target and allergies produce a full day of meals (breakfast, lunch, dinner, snacks), each with an Indian and an international option, calories/macros and allergy-safe swaps.
- **AI BMI & Progress Checker** — BMI score, category, healthy weight range and practical advice, plus a local weekly weight log with an SVG trend chart and pace suggestions (stored in the browser per user).
- Plans can be downloaded as `.txt` from the result card.
- Works **offline** with the built-in rule-based engine. Optionally add an OpenAI-compatible API key and the server will try the LLM first, falling back to the local engine on any error or missing key.

### Membership expiry notifications
- On Vercel: **Vercel Cron** calls `GET /api/cron/expiry` daily at `30 18 * * *` UTC (= **00:00 IST**). Vercel sends `Authorization: Bearer <CRON_SECRET>`.
- On long-running hosts: in-process `node-cron` runs at **00:00** in `APP_TIMEZONE` (default `Asia/Kolkata`).
- Recalculates every client's status, then sends reminders **5 days before expiry** and **on expiry day**.
- Channels: email via Nodemailer (SMTP) and generic SMS / WhatsApp webhooks. Each reminder attempt is flagged per client per day, so retries and restarts never duplicate messages.
- Renewing/updating the end date clears the flags so the new cycle gets fresh reminders.
- External schedulers can call `GET`/`POST /api/cron/expiry` with `Authorization: Bearer <CRON_SECRET>`, `x-cron-key: <CRON_SECRET>`, or `?key=<CRON_SECRET>`.

### Forgot / reset password (Owner + Trainer)
- One-time 6-digit code, valid for 15 minutes, stored as a bcrypt hash in `password_resets`.
- Delivered by email and/or configured webhooks. In non-production with no delivery channel configured, the API returns `dev_code` (and shows it in the reset dialog) for local testing.
- Forgot-password responses are generic so account existence is not leaked.

### Security
- bcrypt password hashing (10 rounds), JWT auth (`Authorization: Bearer <token>`), Helmet security headers with a strict CSP, CORS allow-list, rate limiting on login and password-reset routes, server-side validation, parameterized SQL queries and role/ownership checks on every route.

---

## Tech stack

- **Backend:** Node.js 18+, Express 4, `pg` (PostgreSQL), jsonwebtoken, bcryptjs, multer, helmet, cors, express-rate-limit, node-cron, nodemailer, dotenv
- **Database:** PostgreSQL — hosted on **Supabase**
- **Photo storage:** Supabase Storage (`customer-photos` bucket) on Vercel, local disk for development
- **Hosting:** **Vercel** (Express serverless function at `api/index.js` + Vercel Cron)
- **Frontend:** Plain HTML, CSS and vanilla JS — no build step, no framework
- **QR code:** Static PNG at `public/assets/location-qr.png`

---

## Project structure

```
gym management/
├── server.js                  # Express app, security, routes, static frontend, startup
├── api/index.js               # Vercel serverless entry (exports the Express app)
├── vercel.json                # Vercel rewrites, includeFiles and daily cron
├── schema.sql                 # PostgreSQL/Supabase schema (6 tables + triggers/indexes)
├── package.json
├── .env.example               # Copy to .env
├── scripts/
│   ├── initDb.js              # npm run db:init  — creates tables from schema.sql
│   ├── seed.js                # npm run seed     — JS seed (truncates + resets IDs)
│   ├── seed.sql               # Raw SQL seed (same data)
│   ├── runSeedSql.js          # npm run seed:sql — runs seed.sql through pg
│   └── check.js               # npm run check    — preflight check
├── src/
│   ├── config/db.js           # PostgreSQL pool (DATABASE_URL / SUPABASE_DB_URL / DB_*)
│   ├── middleware/            # JWT auth + rate limiters
│   ├── routes/                # auth, customers, owner, packages, ai
│   ├── services/              # notificationService, aiService, photoStorage
│   ├── jobs/expiryJob.js      # Daily 00:00 status + reminder job
│   └── utils/helpers.js       # dates, status, validation, timezone helpers
└── public/
    ├── index.html             # Landing + dashboards + auth modal + AI tools
    ├── assets/                # favicon.svg, location-qr.png
    ├── css/                   # base, landing, dashboard, ai, modals, responsive
    ├── js/                    # api, app, clients, ai, owner, trainer, auth
    └── uploads/customers/     # Local client photos (dev only; .gitignored)
```

---

## Local setup (Windows PowerShell / macOS / Linux)

### 1. Requirements
- Node.js 18 or newer
- A PostgreSQL 13+ database (Supabase project or local PostgreSQL)

### 2. Install dependencies
```powershell
cd "gym management"
npm install
```
> If PowerShell blocks `npm.ps1` with an execution-policy error, use `npm.cmd` instead (e.g. `npm.cmd install`, `npm.cmd run seed`).

### 3. Configure the database
Copy `.env.example` to `.env` and set `DATABASE_URL` from **Supabase → Project Settings → Database → Connection string → URI**. Then create the tables:

```powershell
Copy-Item .env.example .env
# Edit .env with your DATABASE_URL (and SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY for photo storage)
npm run db:init
```

`npm run db:init` runs `schema.sql`, which is idempotent (`CREATE TABLE IF NOT EXISTS`, indexes, `set_updated_at()` trigger). You can also paste `schema.sql` into the Supabase SQL Editor.

### 4. Seed demo data
```powershell
npm run seed
```
The seed script **truncates every table first and resets identity sequences**, then inserts:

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
- Logged-in Owners can open **Owners → Add Owner** to create partner owner logins.

---

## Environment variables (`.env` / Vercel Project Settings)

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port (local only) |
| `NODE_ENV` | `development` | `production` disables `dev_code` in forgot-password responses |
| `APP_TIMEZONE` | `Asia/Kolkata` | Timezone for "today", statuses, monthly stats and the 00:00 cron |
| `CORS_ORIGIN` | _(blank)_ | Comma-separated extra allowed browser origins |
| `DATABASE_URL` | _(blank)_ | PostgreSQL connection string (also accepts `POSTGRES_URL` / `SUPABASE_DB_URL`) |
| `DB_HOST` / `DB_PORT` / `DB_USER` / `DB_PASSWORD` / `DB_NAME` | `localhost` / `5432` / `postgres` / _(blank)_ / `postgres` | Alternative to `DATABASE_URL` |
| `DB_SSL` / `DB_SSL_REJECT_UNAUTHORIZED` | auto / `false` | TLS for hosted PostgreSQL (auto-enabled for remote URLs; `sslmode=disable` respected) |
| `DB_POOL_SIZE` | `1` on Vercel, `5` locally | PostgreSQL pool size |
| `JWT_SECRET` | _(example)_ | **Must** be a long random string in production |
| `JWT_EXPIRES_IN` | `12h` | Session lifetime |
| `CRON_SECRET` | _(blank)_ | Protects `/api/cron/expiry`; Vercel Cron sends it as a Bearer token |
| `SUPABASE_URL` | _(blank)_ | Supabase project URL (enables Supabase Storage for photos) |
| `SUPABASE_SERVICE_ROLE_KEY` | _(blank)_ | Supabase service-role key (server-only secret) |
| `SUPABASE_STORAGE_BUCKET` | `customer-photos` | Public bucket used for client photos (auto-created) |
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
| `GET` | `/api/owner/owners` | List all owner accounts (`is_self` flags the caller) |
| `POST` | `/api/owner/owners` | Add a partner owner `{ name, email, password }` (full owner access) |
| `DELETE` | `/api/owner/owners/:id` | Remove a partner owner (self-delete and last-owner delete blocked) |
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
| `GET` / `POST` | `/api/cron/expiry` | Run status recalculation + reminders now. Accepts `Authorization: Bearer <CRON_SECRET>`, `x-cron-key`, or `?key=<CRON_SECRET>` |

---

## Membership expiry cron

- **On Vercel:** `vercel.json` registers a daily Cron at `30 18 * * *` UTC = **00:00 Asia/Kolkata**, calling `/api/cron/expiry`. Set `CRON_SECRET` in Vercel env vars; Vercel automatically sends `Authorization: Bearer <CRON_SECRET>`. (Requires a Vercel plan that allows crons; daily crons work on Hobby.)
- **On long-running hosts:** in-process `node-cron` runs at 00:00 `APP_TIMEZONE`; a startup catch-up check is idempotent thanks to reminder flags.
- Reminder windows:
  - **5 days before expiry** (`days_left = 5`) → "expires in 5 days" message
  - **On expiry day** (`days_left = 0`) → "expires today" message
- Status rules: `days_left < 0` → `Expired`, `days_left <= 5` → `Expiring Soon`, otherwise `Active`.
- Fallback: the included GitHub Actions workflow `.github/workflows/daily-expiry.yml` can trigger the endpoint on a schedule; set the `CRON_SECRET` repository secret and the `APP_URL` repository variable to your deployment URL.

---

## Deployment (Vercel + Supabase)

### 1. Supabase
1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run the contents of `schema.sql` (or run `npm run db:init` locally with `DATABASE_URL` set).
3. Seed the first owner with `npm run seed` locally against the Supabase `DATABASE_URL` (or change the password after first login).
4. Copy from **Project Settings**:
   - **Database → Connection string → URI** → `DATABASE_URL` (use the session pooler URI on port `5432`; add `?sslmode=require` if needed)
   - **API → Project URL** → `SUPABASE_URL`
   - **API → service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (server-only secret; used for Storage photo uploads)
   - The `customer-photos` bucket is created automatically on first upload as a public bucket.

### 2. Vercel
```powershell
cd "gym management"
npx vercel login
npx vercel link
npx vercel env add DATABASE_URL production
npx vercel env add JWT_SECRET production
npx vercel env add CRON_SECRET production
npx vercel env add SUPABASE_URL production
npx vercel env add SUPABASE_SERVICE_ROLE_KEY production
npx vercel env add APP_TIMEZONE production   # Asia/Kolkata
npx vercel env add NODE_ENV production       # production
npx vercel --prod
```
Or import the GitHub repo in the Vercel dashboard and set **Root Directory** to `gym management`. `vercel.json` routes all requests to `api/index.js` (Express app), bundles `public/**`, and registers the daily expiry cron.

After deploying:
- Verify `https://<your-domain>/api/health` returns `{ "ok": true, ... }`.
- Log in as the seeded Owner and create partner owner accounts from the **Owners** tab.
- Change the seeded Owner/Trainer passwords in production.

### Notes
- **Uploads:** on Vercel, set `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` so client photos are saved to Supabase Storage; without them photo upload returns an error on Vercel. Locally photos go to `public/uploads/customers/`.
- **AI:** leave `AI_API_KEY` blank for the offline engine; set it (and optionally `AI_API_BASE_URL`, `AI_MODEL`) to enable LLM-enhanced plans with automatic fallback.
- **Never commit `.env`, `node_modules/` or uploaded client photos** — all are listed in `.gitignore`.

---

## Brand & contact

**365 FITNESS**
Marsandra, Yelahanka–Doddaballapur Main Road, Near Arjun Hospital, Bengaluru, Karnataka
Phone: +91 80881 89471 · Email: mithileshks983@gmail.com
Google Maps: https://maps.app.goo.gl/cXsUwXMPrY3kzMSR8?g_st=ac
