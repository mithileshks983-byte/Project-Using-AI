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
- Owner and Trainer dashboards, client photo/webcam capture.

See [`gym management/README.md`](./gym%20management/README.md) for full setup instructions, including AI provider and WhatsApp/SMS credentials.
