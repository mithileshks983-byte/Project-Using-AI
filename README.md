# 365 FITNESS — AI-Powered Gym Management

> **365 Days of Dedication.**

The complete application lives in the [`gym management`](./gym%20management) folder: a Node.js + Express backend with PostgreSQL (Supabase) and a no-build vanilla HTML/CSS/JS frontend, deployed on Vercel.

## What's inside

- **Landing page** for 365 FITNESS, Bengaluru — animated background, hero, live stats, membership plans, the 365 Edge AI bento, location with map + QR code and footer.
- **Two login roles only:** **Owner** (email + password) and **Trainer** (Employee ID + password, no OTP). Clients do **not** log in — there is no customer portal.
- **Owner dashboard:** revenue/income/renewal/member/client stats, all-client CRUD across trainers, trainer add/approve/reject/delete, partner-owner management (add/remove owners with full access), filterable transaction history with CSV export.
- **Trainer dashboard:** own-client CRUD only, overview stats, searchable roster.
- **Client photos:** webcam capture or file upload, stored in Supabase Storage on Vercel (local disk in development) and previewed in tables.
- **AI tools (Owner + Trainer):** Workout Planner, Diet Planner (Indian + international meals, allergy-aware) and BMI & Progress Checker — offline rule-based engine with optional OpenAI-compatible LLM via `AI_API_KEY` and automatic fallback.
- **Membership expiry job:** Vercel Cron daily at 00:00 IST (or `node-cron` on long-running hosts); recalculates statuses and sends reminders 5 days before expiry and on expiry day (SMTP email + SMS/WhatsApp webhooks).
- **Forgot/reset password** for Owner and Trainer with one-time 6-digit codes.

## Quick start (PowerShell)

```powershell
cd "gym management"
npm install
Copy-Item .env.example .env
# edit .env with your PostgreSQL/Supabase DATABASE_URL
npm run db:init
npm run seed
npm start
```

Open http://localhost:3000.

> If PowerShell blocks `npm.ps1`, use `npm.cmd` (`npm.cmd install`, `npm.cmd run db:init`, `npm.cmd run seed`, `npm.cmd start`).

### Demo logins (seed data)

| Role | Login |
| --- | --- |
| Owner | `mithileshks983@gmail.com` / `MITHI` |
| Trainer | `EMP001` / `MITHI` |

`npm run seed` truncates all tables, resets identity sequences and loads the demo owner, trainer, client, 6 packages and 1 payment. Clients have **no** login access. Owners can add partner owners from **Owners → Add Owner** in the dashboard.

## Deployment

Deploy `gym management` to **Vercel** with a **Supabase** PostgreSQL database. `vercel.json` routes everything through `api/index.js`, bundles `public/**`, and registers the daily expiry cron (`30 18 * * *` UTC). See [`gym management/README.md`](./gym%20management/README.md) for environment variables, Supabase setup, API reference, cron setup, AI configuration and deployment details.
