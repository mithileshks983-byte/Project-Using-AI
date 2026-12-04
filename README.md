# 365 FITNESS - Gym Management System

The complete application is in the [`gym management`](./gym%20management) folder.

## Quick start

```powershell
cd "gym management"
npm install
Copy-Item .env.example .env
# edit .env with your MySQL credentials
mysql -u root -p < schema.sql
npm run seed
npm start
```

Open http://localhost:3000.

## Login roles

- **Owner:** `mithileshks983@gmail.com` / `MITHI`
- **Trainer:** `EMP001` / `MITHI`

Customers/clients do not have login access.

## Highlights

- AI help chat at the bottom-right of the site, powered by Gemini or ChatGPT when a key is configured.
- Workout planner, diet planner, and BMI checker built into the AI chat.
- WhatsApp/SMS/email membership expiry reminders, 5 days before expiry and on expiry day.
- WhatsApp template messages for renewal reminders and payment receipts.
- Client progress tracking with measurements, notes, and progress photos.
- Owner-side CSV exports and full JSON backups.
- Owner and Trainer dashboards, client photo/webcam capture, owner trainer add/delete.

See [`gym management/README.md`](./gym%20management/README.md) for full setup instructions, including AI provider and WhatsApp/SMS credentials.

## Deploy on Render (free)

The repo includes a `render.yaml` Blueprint. Render's free web service needs an external MySQL database (for example Aiven's free MySQL plan).

1. Create a free MySQL database and copy its host, port, user, password, and database name.
2. In Render choose **New → Blueprint**, connect this repo, and enter the database values when prompted.
3. `JWT_SECRET` and `CRON_SECRET` are generated automatically. `SEED_OWNER_*` creates the first owner only when the database has no owners.
4. The app creates its tables and default packages on first boot. No shell or SQL client is required.
5. Optional: schedule `https://<service>.onrender.com/api/cron/expiry?key=<CRON_SECRET>` once a day with cron-job.org so reminders still run while the free instance is asleep.

Full details, including free-tier limits and photo-storage caveats, are in [`gym management/README.md`](./gym%20management/README.md#hosting-for-a-permanent-public-url).

