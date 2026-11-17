import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { User } from './models/index.js';

/** Creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD on first start (admins cannot self-register). */
export async function ensureAdmin() {
  if (!config.adminEmail || !config.adminPassword) return;
  if (await User.exists({ email: config.adminEmail })) return;
  await User.create({ name: 'Administrator', email: config.adminEmail, role: 'admin', password: await bcrypt.hash(config.adminPassword, 10) });
  console.log('Admin account created:', config.adminEmail);
}
