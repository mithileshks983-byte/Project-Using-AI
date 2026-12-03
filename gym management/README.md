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
- Owner dashboard: revenue, monthly income, pending renewals, active members, all-client management, trainer management, transaction filters.
- Trainer dashboard: assigned clients, add/edit/delete, search, status badges, photo thumbnails.
- Client photo upload via multer + live webcam capture fallback.
- AI Workout Planner, AI Diet Planner, and AI BMI/Progress Checker.
- Daily cron at 00:00 to update statuses and send expiry notifications 5 days before and on expiry day.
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
  public/
    index.html
    css/styles.css
    js/
      api.js
      app.js
      auth.js
      trainer.js
      owner.js
      ai.js
    uploads/customers/
  src/
    config/db.js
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

Optional: `AI_API_KEY`, SMTP settings, SMS/WhatsApp webhook URLs.

### 4. Create database and tables

```powershell
mysql -u root -p < schema.sql
```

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
- `GET /api/owner/stats`
- `GET /api/owner/transactions`
- `GET/POST /api/owner/trainers`
- `PATCH /api/owner/trainers/:id/status`
- `GET /api/owner/customers`
- `GET /api/packages`
- `POST /api/ai/workout-plan`
- `POST /api/ai/diet-plan`
- `POST /api/ai/bmi-check`

There is intentionally **no customer login or customer portal endpoint**.
