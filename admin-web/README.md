# Farmhands Admin

Standalone React, TypeScript and Vite staff console. Tailwind CSS and custom styles use the Farmhands blue palette with inline Lucide icons. No Figma exports or image assets are included. The mobile app does not import this project.

## Local development

1. Start the Farmhands backend and its PostgreSQL database.
2. Install and start the console from this directory.

```powershell
npm install
$env:VITE_API_URL = 'http://localhost:3000/api'
npm run dev
```

Open the address printed by Vite, normally http://localhost:5173. The development API allows ports 5173 and 5174. Configure `CORS_ORIGINS` for other origins. For deployment, set `VITE_API_URL` to the HTTPS API base URL before building and allow the console origin on the backend.

## Staff access

Use **Create first admin account** on the sign-in screen when setup is available. The link disappears after the first staff account is created. For deployed setup, configure the private backend `ADMIN_SETUP_KEY` first. See `backend/src/admin/README.md` for details and the CLI alternative. Mobile accounts cannot sign in to the staff console. Sessions are held in memory and expire after eight hours; refreshing the page requires signing in again. Do not use a shared staff account.

## Capabilities

- Overview and analytics show real database counts and daily registration and booking activity. Summary cards are all-time totals. Chart dates use UTC.
- Users and bookings support search, filtering and pagination.
- Support and report decisions require a reason and are recorded in the audit log.
- Notifications show delivery metadata. Administrators can create accounts with **Add staff** in Staff access, or change another staff member’s role or enabled status with a reason. Access changes revoke existing sessions. New accounts can also be provisioned through the backend command.

## Checks

```powershell
npm test
npm run build
```

Apply the backend migrations before connecting to a deployed database. The console has no demo-data fallback when the API is unavailable.

For isolated UI checks only, run `npm run preview:qa` and open the loopback address printed by the server. This synthetic server uses `admin@preview.test`, `support@preview.test`, `verifier@preview.test` or `analyst@preview.test` with password `preview-only`. It does not connect to the database and is never included in the production bundle.
