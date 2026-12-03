# 365 FITNESS — Gym Management System

A complete gym management system built with **Node.js + Express + MySQL + plain HTML/CSS/JS**.

## Roles

Only two login roles exist:

| Role | Login | Access |
|---|---|---|
| Owner | Email + Password | Full access: all clients, all trainers, transactions, stats, AI tools |
| Trainer | Employee ID + Password | Own assigned clients only, AI tools |

**Customers/clients do not have login access.** They are created and managed by Owner or Trainer.

## Features

- 365 FITNESS branding with a dark, responsive neon UI.
- Owner dashboard: revenue, monthly income, pending renewals, active members, all-client management, transaction filters.
- Owner can add, approve/reject, and delete trainer accounts.
- Trainer dashboard: assigned clients, add/edit/delete, search, status badges, photo thumbnails.
- Client photo upload via multer + live webcam capture fallback.
- **Client progress tracking**: weight, body fat, chest/waist/hips/arms/thighs measurements, notes, and progress photos.
- **Data export and backup**: CSV downloads for clients, transactions, trainers, progress, and packages, plus a full JSON backup.
- AI Workout Planner, AI Diet Planner, and AI BMI Checker built into the chat widget.
- **365 FITNESS AI help chat** available on every page from the bottom-right button. It uses Gemini or OpenAI when a key is configured, with a built-in local gym assistant as fallback.
- **WhatsApp and SMS expiry reminders** sent exactly 5 days before expiry and again on expiry day (plus email when SMTP is configured).
- **WhatsApp template messages** for renewal reminders and payment receipts (Meta Cloud API or Twilio Content API).
- Daily cron at 00:00 to update statuses and dispatch reminders, with an owner-side "Run check now" button.
- JWT authentication with Owner/Trainer role enforcement.
- Password reset codes for Owner/Trainer only.

## Project Structure

```text
gym management/
  server.js
  schema.sql
  package.json
  .env.example
  scripts/
    seed.js
    seed.sql
    migrate.js
  public/
    index.html
    css/styles.css
    js/
      api.js
      app.js
      auth.js
      trainer.js
      owner.js
      help.js
    uploads/
      customers/
      progress/
  src/
    config/db.js
    config/ensureSchema.js
    middleware/auth.js
    routes/
      auth.js
      customers.js
      owner.js
      packages.js
      ai.js
    jobs/expiryJob.js
    services/
      notificationService.js
      aiService.js
    utils/helpers.js
```

## Setup on Windows

### 1. Install prerequisites

- Node.js 18+
- MySQL 8+

### 2. Install dependencies

```powershell
cd "gym management"
npm install
```

### 3. Configure environment

```powershell
Copy-Item .env.example .env
```

Set at minimum:

```env
PORT=3000
JWT_SECRET=change_this_to_a_long_random_secret
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=gym_management
```

Optional: `AI_API_KEY`, SMTP settings, SMS/WhatsApp credentials.

### Setting up the real AI chat (Gemini or ChatGPT)

The bottom-right **Ask 365 AI** button calls `POST /api/ai/help`. To use a real model, add **one** of these to `.env` and restart the server:

```env
# Option 1 - Google Gemini
AI_PROVIDER=gemini
GEMINI_API_KEY=your_gemini_api_key
AI_CHAT_MODEL=gemini-2.0-flash

# Option 2 - OpenAI / ChatGPT
AI_PROVIDER=openai
OPENAI_API_KEY=your_openai_api_key
AI_CHAT_MODEL=gpt-4o-mini
```

`AI_API_KEY` also works as a shared key. Without a key, the chat still answers using the built-in local gym assistant and shows "Local assistant" in the panel.

Get keys from:
- Gemini: https://aistudio.google.com/app/apikey
- OpenAI: https://platform.openai.com/api-keys

### Setting up WhatsApp / SMS expiry reminders

Reminders are sent **5 days before expiry** and **on expiry day**. Enable the channels and configure one provider:

```env
ENABLE_WHATSAPP_NOTIFICATIONS=true
ENABLE_SMS_NOTIFICATIONS=true
ENABLE_EMAIL_NOTIFICATIONS=true
NOTIFY_CHANNELS=whatsapp,sms,email
DEFAULT_COUNTRY_CODE=91
```

**Twilio** (WhatsApp and/or SMS):

```env
TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxx
TWILIO_AUTH_TOKEN=xxxxxxxxxxxxxxxx
TWILIO_SMS_FROM=+14155550100
TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
```

**Meta WhatsApp Cloud API** (WhatsApp only):

```env
WHATSAPP_PHONE_NUMBER_ID=123456789012345
WHATSAPP_ACCESS_TOKEN=EAAG...
WHATSAPP_API_VERSION=v23.0
```

**Custom gateway** (MSG91, Gupshup, Interakt, etc.):

```env
SMS_WEBHOOK_URL=https://your-gateway/sms
WHATSAPP_WEBHOOK_URL=https://your-gateway/whatsapp
```

Webhooks receive `{ "channel": "sms", "to": "+9199...", "text": "..." }`.
Without credentials, messages are logged to the server console as a dry run instead of being sent.

### WhatsApp template messages for renewals

WhatsApp does not allow free-form business-initiated messages outside the 24-hour customer window, so renewal reminders must use an approved template. Create the template in **Meta WhatsApp Manager** (or a Twilio Content template) and add its name/SID to `.env`:

```env
WHATSAPP_TEMPLATE_LANG=en

# Meta Cloud API template names
WHATSAPP_TEMPLATE_EXPIRY_SOON=membership_expiry_soon
WHATSAPP_TEMPLATE_EXPIRY_TODAY=membership_expiry_today
WHATSAPP_TEMPLATE_PAYMENT=payment_received

# Twilio Content API template SIDs (if using Twilio)
TWILIO_CONTENT_SID_EXPIRY_SOON=HXxxxxxxxxxxxxxxxx
TWILIO_CONTENT_SID_EXPIRY_TODAY=HXxxxxxxxxxxxxxxxx
TWILIO_CONTENT_SID_PAYMENT=HXxxxxxxxxxxxxxxxx
```

Supported body variables, in order:

| Template | Variables |
|---|---|
| `expiry_soon` | `{{1}}` full name, `{{2}}` package, `{{3}}` end date, `{{4}}` days left |
| `expiry_today` | `{{1}}` full name, `{{2}}` package, `{{3}}` end date |
| `payment_recorded` | `{{1}}` full name, `{{2}}` package, `{{3}}` amount, `{{4}}` start date, `{{5}}` end date |

If a template is not configured, the app falls back to plain text. If no provider is configured, messages are logged to the console as a dry run. The Owner dashboard shows which channels and templates are active and has a **Run check now** button.

### 4. Create database and tables

```powershell
mysql -u root -p < schema.sql
```

For an existing database that was created before progress tracking was added, run:

```powershell
npm run migrate
```

The server also runs this safe schema check on every startup.

### 5. Seed required data

```powershell
npm run seed
```

Or with the MySQL CLI:

```powershell
mysql -u root -p gym_management < scripts/seed.sql
```

The seed truncates application tables and inserts only the required records:

- **Owner:** `mithileshks983@gmail.com` / `MITHI`
- **Trainer:** `EMP001` / `MITHI`
- **Client:** Mithilesh K S, Monthly package, 2026-12-03 → 2027-01-02, ₹1800, Active
- **Packages:** Monthly ₹1800, 3 Months ₹4000, 6 Months ₹6500, Yearly ₹9500, PT 1 Month ₹5000, PT 3 Months ₹15000
- **Transaction:** one initial ₹1800 payment, type `New`

### Client progress photos and measurements

Open the Owner or Trainer dashboard and click **Progress** on a client row. Each entry can store:

- Weight and body fat
- Chest, waist, hips, arms, and thighs measurements
- Notes
- A progress photo

Trainers can only see and update progress for their own assigned clients. Owners can access every client. Progress photos are stored in `public/uploads/progress/`.

### Data export and backup

The Owner dashboard has a **Data Export & Backup** panel:

- CSV exports for clients, transactions, trainers, progress, and packages
- Full JSON backup of all application tables (password hashes are excluded)

CSV exports open in Excel/Google Sheets. The JSON backup can be used for safe offline copies and migrations.

### 6. Start the server

```powershell
npm start
```

Open `http://localhost:3000`.

## Same Wi-Fi access

```powershell
ipconfig
```

Allow port 3000 in Windows Firewall (Admin PowerShell):

```powershell
New-NetFirewallRule -DisplayName "365 FITNESS" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
```

Then open `http://<PC-IP>:3000` from another device on the same Wi-Fi.

## API

- `POST /api/auth/owner/login`
- `POST /api/auth/trainer/login`
- `POST /api/auth/forgot-password`
- `POST /api/auth/reset-password`
- `GET /api/auth/me`
- `GET/POST/PUT/DELETE /api/customers` (Owner/Trainer only; multipart photo upload)
- `GET/POST /api/customers/:id/progress` (measurements + progress photo)
- `DELETE /api/customers/:id/progress/:entryId`
- `GET /api/owner/stats`
- `GET /api/owner/transactions`
- `GET/POST /api/owner/trainers`
- `PATCH /api/owner/trainers/:id/status`
- `DELETE /api/owner/trainers/:id` (blocked when clients or transactions are linked)
- `GET /api/owner/customers`
- `GET /api/owner/export/:type` (`clients`, `transactions`, `trainers`, `progress`, `packages`)
- `GET /api/owner/backup` (full JSON backup)
- `GET /api/owner/notifications/status`
- `POST /api/owner/notifications/run-expiry`
- `GET /api/packages`
- `POST /api/ai/workout-plan` (public, rate-limited, used by chat)
- `POST /api/ai/diet-plan` (public, rate-limited, used by chat)
- `POST /api/ai/bmi-check` (public, rate-limited, used by chat)
- `POST /api/ai/help` (public AI help chat, rate-limited)
- `POST /api/ai/secure/workout-plan`, `/secure/diet-plan`, `/secure/bmi-check` (Owner/Trainer only)

There is intentionally **no customer login or customer portal endpoint**.

## Hosting for a permanent public URL

Joining the app from outside the gym network requires a public URL. Two zero-cost approaches:

### Cloudflare Tunnel (fastest, PC must stay on)

The public URL is permanent, but the app only works while the PC and tunnel are running.

1. Install `cloudflared` from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
2. Start the app: `npm start`
3. Run: `cloudflared tunnel --url http://localhost:3000`
4. Use the generated `https://...trycloudflare.com` URL, or create a named tunnel on a free Cloudflare account for a stable URL.

This gives HTTPS automatically, which is required for webcam access.

### Render free tier + free MySQL

Render can host the Node app for free, but the free web service sleeps after inactivity and needs an external MySQL database (for example Aiven or TiDB Cloud free tier).

1. Push the project to GitHub.
2. Create a Render **Web Service** from the repo, root directory `gym management`.
3. Build command: `npm install`; start command: `npm start`.
4. Add environment variables (`JWT_SECRET`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, AI/WhatsApp keys).
5. Run `schema.sql` and `npm run seed` once against the hosted MySQL, then deploy.

For a gym that uses this every day, a paid always-on host or a small VPS is more reliable than the free Render tier.
