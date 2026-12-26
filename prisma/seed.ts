// LOCAL DEVELOPMENT SEED — creates one shop and two sign-in accounts for trying the app (example products and bills: npm run db:demo).
// Not for production: production gets its first Admin through the setup step (Phase 6).
// Run: npm run db:seed   (passwords come from SEED_ADMIN_PASSWORD / SEED_STAFF_PASSWORD in .env)
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { hashPassword } from '../src/server/auth/password.ts';

const url = process.env.DATABASE_URL;
const adminPw = process.env.SEED_ADMIN_PASSWORD, staffPw = process.env.SEED_STAFF_PASSWORD;
if (!url || !adminPw || !staffPw) throw new Error('Set DATABASE_URL, SEED_ADMIN_PASSWORD and SEED_STAFF_PASSWORD in .env');
// L1: never on a live database — this resets the admin/staff passwords. Local hosts only.
const host = new URL(url).hostname.replace(/^\[|\]$/g, '');
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  console.error(`Refusing to seed: DATABASE_URL points at "${host}", not this computer. The seed is for local development only.`);
  process.exit(1);
}

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

let business = await db.business.findFirst({ orderBy: { createdAt: 'asc' } }); // the first shop: browser tests add their own ones
business ??= await db.business.create({
  data: { name: 'Yaana Creations', stateCode: '24', address: 'Anand, Gujarat', gstRegistered: false },
});

for (const u of [
  { username: 'admin', name: 'Admin', role: 'ADMIN' as const, pw: adminPw },
  { username: 'staff', name: 'Staff', role: 'STAFF' as const, pw: staffPw },
]) {
  const passwordHash = await hashPassword(u.pw);
  await db.user.upsert({
    where: { username: u.username },
    update: { passwordHash, active: true, role: u.role },
    create: { businessId: business.id, username: u.username, name: u.name, role: u.role, passwordHash },
  });
}
console.log(`Seeded "${business.name}" with users admin (Admin) and staff (Billing Staff). Passwords are in .env.`);
await db.$disconnect();
