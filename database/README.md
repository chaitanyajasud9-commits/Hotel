# SQL Server setup

1. Install SQL Server 2019+ and ensure the service accepts TCP connections.
2. Run `RestaurantSaaS.sql` using SQL Server Management Studio or `sqlcmd` with an account allowed to create databases. The script creates the shared `RestaurantSaaS` database, disables `AUTO_CLOSE` so SQL Server does not repeatedly take the database offline between app requests, and creates or upgrades the schema, constraints, indexes, seed roles/plans, views, and procedures. Storefront themes are saved in `RestaurantSettings` per `TenantId` and `DataSpace`; available presets are Thyme, Aurora, Glossy, Ocean, Sunset, and Midnight, with a custom color option.
3. Copy the root `.env.example` to `.env`; configure `DB_SERVER`, `DB_PORT` (or `DB_INSTANCE` for a named instance), `DB_USER`, and `DB_PASSWORD`. For SQL Server Express, set `DB_INSTANCE=SQLEXPRESS` or configure a fixed TCP port and use it as `DB_PORT`. Use a least-privilege application login after initial provisioning. Set `DB_ENCRYPT=true` when connecting to a server with a trusted TLS certificate.
4. To provision a platform administrator, set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` before starting the API. Startup hashes the password and upserts only the configured SuperAdmin account; the variables can be cleared after initial setup.
5. For an empty single-branch setup, optionally run `SeedDemoTables.sql` to add three sample tables. It stops unless exactly one branch is active and leaves any branch with existing tables unchanged.

The application uses one shared database. Business rows carry `TenantId` and `DataSpace`; composite foreign keys enforce branch isolation in addition to API authorization. Never expose a SQL Server instance directly to the public internet.
