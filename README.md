# thyme. Restaurant OS

A multi-tenant restaurant operations app built with React, TypeScript, Express, Socket.IO, and Microsoft SQL Server. Each restaurant belongs to a tenant; branch-scoped records carry both `TenantId` and `DataSpace`, and the API resolves branch access from the authenticated user's current database permissions.

## Run locally

1. Install Node.js 20+ and Microsoft SQL Server 2019+.
2. Execute [`database/RestaurantSaaS.sql`](database/RestaurantSaaS.sql) using SQL Server Management Studio or `sqlcmd`.
3. Copy `.env.example` to `.env` and set SQL Server connection details plus a random `JWT_ACCESS_SECRET` of at least 32 characters. Use `DB_AUTH_MODE=windows` for Windows integrated authentication (requires the Microsoft SQL Server ODBC Driver 17), or `DB_AUTH_MODE=sql` with a SQL login and password.
4. Optionally set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` (12+ characters) to provision the platform administrator at startup.
5. From this directory run `npm install`, then `npm run dev` to start the API and Vite client together. The API binds to `.env` `PORT`; Vite binds to `CLIENT_PORT`; and API requests, uploads, and Socket.IO proxy to `API_BASE_URL`. Keep the `API_BASE_URL` port equal to `PORT`. With the example configuration, the client is at `http://localhost:5173` and the API docs are at `http://localhost:4000/api/docs`.

In PowerShell, use `Copy-Item .env.example .env`. The SQL schema is provisioned separately; the API does not silently create or migrate database objects. For production, run `npm run build` and `npm start`; the API serves the built client and API from the same origin. Set `CLIENT_ORIGIN` to the public application URL for CORS and generated links, including table QR codes. Configure HTTPS, secure cookies, a least-privilege SQL login, SMTP, upload persistence, and backups before deployment.

## Implemented workflows

- Owner registration creates a tenant, owner, first branch, settings, Starter subscription/trial, and initial session atomically where applicable.
- Login, HttpOnly access/refresh cookies, rotating/revocable refresh tokens, CSRF token validation, password reset/change, role-aware route protection, and account activation controls.
- Tenant/branch-scoped menu categories and items, table management/QR codes, guest customer ordering without account creation, kitchen status updates, bill/payment recording, PDF bills, and inventory.
- Dashboard recent orders open complete order details. Guest order pages also show itemized details and accept one 1–5-star rating with optional feedback after an order is served or completed.
- Table QR codes include the selected branch `DataSpace` and table ID; public menu and order endpoints validate both so scans stay isolated to that restaurant. Guest order tracking displays elapsed time, and the staff Orders page keeps a completed/cancelled history with date, items, creator, and assigned waiter.
- Branch-authorized Socket.IO order events notify staff in the app’s bell menu when a guest places an order; SuperAdmins can create restaurants with an initial owner account and manage tenant status.
- SuperAdmins can invite restaurant admins, who receive access to that tenant’s active workspaces. Restaurant owners and admins can invite branch-scoped Waiter and Cook accounts; waiters can create orders and update their status, while cooks can update order status. Table orders are assigned to a free branch waiter when possible; the assignment stays with that table’s active orders and frees automatically when all are completed or cancelled.

Branch context is supplied by the UI only as a selection hint (`X-Branch-Id`); each protected API request validates it against current server-side membership. SQL composite foreign keys additionally prevent cross-branch order, menu, table, and billing relationships.

## Localization

The client supports English (`en`) and Marathi (`mr`) with page bundles under `locales/default/{locale}/{page}.json`. Run `npm run locales:generate` after changing page copy to refresh those source-controlled bundles. Owners, restaurant admins, managers, and SuperAdmins can edit labels from **Settings → Page labels & languages**; SuperAdmins can select any active store from the workspace selector or open a restaurant directly from the Platform page. Changes are stored only for the selected branch at `locales/branches/{TenantId}/{DataSpace}/{locale}/{page}.json`. The API derives both IDs from the authenticated branch context; it does not accept tenant or branch IDs in the update body. Send a label value as `null` to restore that label to its default.

Restaurant owners, restaurant admins, managers, and SuperAdmins can also choose a per-store storefront theme in Settings: Thyme, Aurora, Glossy, Ocean, Sunset, Midnight, Sunrise (orange/yellow/pink gradient), or Custom colors. The selected workspace theme is loaded in the app before its pages appear and is used by the store’s public ordering page. SuperAdmins can independently choose a local platform appearance (Classic or Sunrise orange/yellow/pink gradient) from the Platform page; this never changes a restaurant storefront.

The branch override directory is runtime data and is excluded from Git. File-based overrides are suitable for a single API instance with persistent disk; multi-instance deployments need shared storage or a database-backed localization store. Public customer-page labels are read through `/api/customer/public/{DataSpace}/localization/{locale}/{page}` after the API verifies that the branch is active.

## Contributing

Create each contribution from the latest `main` on a separate branch. Do not commit directly to `main`.

Branch names must follow `<contributor-name>-<short-message>`, using lowercase letters, numbers, and hyphens only. Replace spaces with hyphens; do not include spaces. For example, `jane-doe-fix-order-status`. The pull request policy workflow checks branch names for pull requests targeting `main`.

```powershell
git switch main
git pull --ff-only origin main
git switch -c jane-doe-fix-order-status
```

Open a pull request from the contribution branch to `main`. Include a summary and test results. A pull request must pass the **Validate branch name** check and receive at least one approval from someone other than its author before it is merged. Resolve review conversations before merging.

The repository-wide `.github/CODEOWNERS` file requests review from the listed code owners. Enable **Require review from Code Owners** in the `main` branch protection rule to make a code-owner approval mandatory.

To enforce review and merge requirements, configure a branch protection rule for `main` in **Settings → Branches**:

- Require a pull request before merging and at least one approval.
- Dismiss stale approvals when new commits are pushed.
- Require the **Validate branch name** status check.
- Require conversations to be resolved before merging.
- Prevent bypassing the rule, force pushes, and branch deletion.

## Configuration

See `.env.example` and [`database/README.md`](database/README.md). In production, set `COOKIE_SECURE=true`, use a long random JWT key, configure SMTP for password reset delivery, and use TLS for SQL Server.
