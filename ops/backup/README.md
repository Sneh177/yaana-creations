# Yaana Creations backups (private)

Every night the shop's database is saved here, restored into a throw-away database and counted. GitHub sends an email when a run fails.
**Keep this repository private: the files hold customer names, numbers and sales.**

- **Get a backup:** Actions → Backup → choose a day → download `shop-backup`. Files stay 180 days.
  This needs Settings → Actions → General → Artifact and log retention = 180.
- **Back up now:** Actions → Backup → Run workflow.
- **The one secret:** Settings → Secrets and variables → Actions → `BACKUP_URL`. It belongs to a database user that can only read.

## Bring the shop back
1. Make a new, empty PostgreSQL 18 database, for example in a new Neon project (Singapore). Never restore over a database in use.
2. Unpack the file and load it with the owner's direct address:
   `psql "<owner's address>" -v ON_ERROR_STOP=1 -1 -f yaana-....sql`
3. In the app's project: `npm run db:production -- --update` with the same address. Every line must say OK. It makes a new user for the site and prints its `DATABASE_URL`.
4. Put that `DATABASE_URL` in Render → Environment. Then `npm run db:production -- --backup-user` and put the new `BACKUP_URL` here.
