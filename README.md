# 365 FITNESS — Gym Management System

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
