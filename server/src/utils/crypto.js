import crypto from 'node:crypto';
import { config } from '../config.js';

/**
 * Field-level encryption for location-sensitive data (customer delivery address + coordinates).
 * AES-256-GCM with a random 96-bit IV per value; the auth tag detects tampering.
 * Format: v1.<iv>.<tag>.<ciphertext> (base64url)
 */
let key;
const getKey = () => (key ||= crypto.scryptSync(config.dataKey || config.jwtSecret, 'vyaparsetu-location-v1', 32));

export function encryptJSON(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
}

export function decryptJSON(blob) {
  if (!blob) return null;
  try {
    const [v, iv, tag, enc] = String(blob).split('.');
    if (v !== 'v1') return null;
    const d = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8'));
  } catch {
    return null;
  }
}
