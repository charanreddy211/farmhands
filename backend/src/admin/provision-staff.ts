// Run explicitly with ts-node from backend. Passwords are read from stdin only.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config } from 'dotenv';
import { DataSource } from 'typeorm';
import { STAFF_ROLES, StaffRole } from './staff.entity';
import { hashPassword } from './staff-security';

async function main() {
  config({ path: resolve(process.cwd(), '.env') });
  const [command, rawEmail, role] = process.argv.slice(2);
  const email = rawEmail?.trim().toLowerCase();
  if (!['create', 'disable', 'role', 'password'].includes(command) || !email ||
      email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      (['create', 'role'].includes(command) && !STAFF_ROLES.includes(role as StaffRole))) {
    throw new Error('Usage: provision-staff.ts create EMAIL ROLE | disable EMAIL | role EMAIL ROLE | password EMAIL');
  }
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must be explicitly configured.');
  let passwordHash: string | undefined;
  if (command === 'create' || command === 'password') {
    if (process.stdin.isTTY) throw new Error('Provide the password through a secure stdin pipe.');
    passwordHash = await hashPassword(readFileSync(0, 'utf8').replace(/\r?\n$/, ''));
  }
  const db = await new DataSource({ type: 'postgres', url: process.env.DATABASE_URL, synchronize: false }).initialize();
  try {
    await db.transaction(async manager => {
      if (command === 'create') {
        await manager.query('INSERT INTO admin_staff (email, "passwordHash", role) VALUES ($1,$2,$3)', [email, passwordHash, role]);
        return;
      }
      const rows = await manager.query('SELECT id FROM admin_staff WHERE email = $1 FOR UPDATE', [email]);
      if (!rows.length) throw new Error('Staff account not found.');
      const id = rows[0].id;
      if (command === 'disable') await manager.query('UPDATE admin_staff SET enabled = false WHERE id = $1', [id]);
      if (command === 'role') await manager.query('UPDATE admin_staff SET role = $1 WHERE id = $2', [role, id]);
      if (command === 'password') await manager.query('UPDATE admin_staff SET "passwordHash" = $1 WHERE id = $2', [passwordHash, id]);
      await manager.query('DELETE FROM admin_sessions WHERE "staffId" = $1', [id]);
    });
    console.log('Staff account updated.');
  } finally { await db.destroy(); }
}

if (require.main === module) main().catch(() => {
  // Database errors may contain query parameters. Never print them.
  console.error('Staff provisioning failed. Check arguments, password policy, database access and account state.');
  process.exitCode = 1;
});
