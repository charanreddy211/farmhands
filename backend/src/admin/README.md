# Admin API

All paths below have the `/api` prefix. Staff accounts are separate from mobile users. No mobile token or profile role grants staff access.

## Authentication

- `POST /admin/login` with `{email,password}` returns `{token,staff:{id,email,role}}`.
- `POST /admin/auth/login` accepts the same body and returns `{accessToken,expiresIn:28800,staff:{id,email,role}}`.
- `GET /admin/me` and `GET /admin/auth/me` return `{id,email,role}`.
- `POST /admin/logout` and `POST /admin/auth/logout` revoke the supplied session and return `{loggedOut:true}`.

Send `Authorization: Bearer <token>` for protected routes. Tokens are random 256-bit opaque values, stored only as SHA-256 hashes, and expire after eight hours. Roles and enabled state are checked on every request. Invalid sessions return 401; insufficient roles return 403. Use HTTPS in deployed environments and keep tokens out of URLs and logs. Login is limited to ten attempts per IP per 15 minutes per process; configure a shared rate limit at the deployment edge for multiple instances and configure trusted proxy handling there.

## Data

- `GET /admin/metrics?days=30` returns `{totals:{users,bookings,openTickets,reports},series:[{date,bookings,registrations:{total,farmer,labour}}]}`.
- `GET /admin/overview?days=30` returns `{metrics:{farmers,workers,drivers,bookings},series:[{date,registrations,bookings}],breakdown:{byStatus,byService},queues:{support,reports}}`. The breakdown maps booking statuses and service types to counts within the selected period.
- `days` is 1–90, default 30. Series are UTC calendar days, oldest first, including zero days. Booking counts use `confirmedAt`, including subsequently cancelled bookings. Registration role counts use current roles, and users can count in both roles. Drivers have a nonnull tractor service mode. Support queue counts open and in-progress tickets; report queue counts pending and reviewing reports. Verification counts pending flags, not distinct users.
- `GET /admin/users`: user name, roles, tractor mode and onboarding status fields. `GET /admin/users/:id` returns one item.
- `GET /admin/bookings`: `{requestId,workerId,farmerId,title,serviceType,status,tractorProgress,peopleCount,confirmedAt,startDate,endDate}` items. `GET /admin/bookings/:requestId/:workerId` returns one item.
- `GET /admin/support`: `{id,requesterId,subject,message,status,createdAt}` items.
- `GET /admin/reports`: `{id,reporterId,reportedUserId,action,reason,details,createdAt,status}` items. Review status is stored separately from the original report.

Lists return `items` and `total`. Common query parameters are `limit` 1–100 (default 25), `offset` 0–10000000 (default 0), and `q` up to 100 characters. Search is case insensitive and literal. Additional filters include users `role=farmer|labour`, bookings `status=confirmed|cancelled|completed`, support `status=open|in_progress|resolved`, and reports `action=report|block`. Unknown parameters are rejected by the global validation pipe. Counts reflect filters.

Permissions: `admin` all; `support` metrics, overview, users, bookings, support, reports, notifications; `verifier` metrics, overview and users for existing staff accounts; `analyst` metrics, overview, bookings. The legacy verifier role remains compatible with existing staff accounts.

## Operations

- `GET /admin/notifications` for admin and support, and `GET /admin/staff` and `GET /admin/audit` for admin only, return normalized record lists. They accept `limit`, `offset` and `q`. Notifications and staff also accept a status filter.
- `POST /admin/staff` creates a staff account for an authenticated admin. The body contains `email`, `password` (14–128 characters) and `role` (`admin`, `support` or `analyst`). Creation is audited and duplicate emails are rejected. Share the initial password securely.
- `PATCH /admin/support/:id` and `PATCH /admin/reports/:id` require admin or support access and a body containing `status` and `reason` (1–500 characters).
- `PATCH /admin/staff/:id` requires admin access and accepts `role`, `enabled` and a required `reason`. It prevents self-changes, preserves an enabled administrator, revokes the target's sessions and records an audit entry. New accounts are provisioned from the backend command.
- Support transitions are open to in-progress or resolved, then in-progress to resolved. Report transitions are pending to reviewing or dismissed, then reviewing to resolved or dismissed. Decisions and audit records commit together. Report review does not change a user account.
- Migration `1800000700000-CreateAdminOperations` creates the review and audit tables. Local disposable databases use TypeORM synchronization. Deployed databases use the migration runner.

## Provisioning

The admin console offers **Create first admin account** while the staff table is empty. In local development with `USE_LOCAL_SERVICES=true`, the setup endpoint accepts loopback requests from the console on ports 5173 or 5174. For deployed environments, set `ADMIN_SETUP_KEY` to a private random value of at least 32 characters on the backend. Enter it in the setup form. Setup is closed after any staff account exists. Remove the key from the deployment after setup. Never put the key in a frontend environment variable. If setup is unavailable, check that the backend is running and the staff tables have been created by synchronization or migrations.

To generate a private key locally, run `node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))"` and store the result in the backend's secret environment settings.

The migration `1800000600000-CreateAdminStaff` creates empty staff and session tables. Deploy through the existing TypeORM migration runner; it runs at startup when `USE_LOCAL_SERVICES=false`. Local disposable databases can use the existing synchronization mode. No account is seeded. Set `DATABASE_URL` explicitly for the provisioning command, even in development. Run from `backend` with an authorized database identity:

```text
npx ts-node src/admin/provision-staff.ts create staff@example.com admin
npx ts-node src/admin/provision-staff.ts role staff@example.com support
npx ts-node src/admin/provision-staff.ts password staff@example.com
npx ts-node src/admin/provision-staff.ts disable staff@example.com
```

For `create` and `password`, pipe the password from a trusted secret manager to stdin; interactive terminals are rejected. Passwords must be 14–128 characters and are salted and hashed with scrypt. Never pass passwords as arguments or commit them. Role changes, password changes and disabling revoke all existing sessions. Creation fails if the email already exists. The command never prints credentials. Re-enabling requires an authorized database operation; revoke existing sessions when changing accounts directly.

Development CORS includes localhost and 127.0.0.1 ports 5173 and 5174 even when `CORS_ORIGINS` is set. Production requires an explicit origin allowlist.

Focused unit tests: `node --test src/admin/admin.test.cjs src/admin-operations/admin-operations.test.cjs` from `backend`. They use mocks. Exercise the migrations and API against a disposable PostgreSQL database before deployment.
