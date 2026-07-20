import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { query } from './db.js';

export const hashPassword = (password) => bcrypt.hash(password, 12);
export const verifyPassword = (password, hash) => bcrypt.compare(password, hash);
const tokenHash = (token) => crypto.createHash('sha256').update(token).digest('hex');

export async function issueSession(user) {
  const token = jwt.sign({ sub: user.id, role: user.role, email: user.email, tenant_id: user.tenant_id || null }, config.jwtSecret, { expiresIn: '8h', issuer: 'cwd-os' });
  const decoded = jwt.decode(token);
  await query('INSERT INTO sessions(user_id, token_hash, expires_at) VALUES($1,$2,to_timestamp($3))', [user.id, tokenHash(token), decoded.exp]);
  return token;
}

export async function authenticate(req, res, next) {
  try {
    const token = req.cookies?.cwd_session || req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Authentication required' });
    const payload = jwt.verify(token, config.jwtSecret, { issuer: 'cwd-os' });
    const session = await query('SELECT 1 FROM sessions WHERE token_hash=$1 AND revoked_at IS NULL AND expires_at > now()', [tokenHash(token)]);
    if (!session.rowCount) return res.status(401).json({ error: 'Session expired' });
    req.user = payload;
    req.token = token;
    next();
  } catch { return res.status(401).json({ error: 'Invalid session' }); }
}

export const allow = (...roles) => (req, res, next) => roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'Insufficient permission' });
export async function revokeSession(token) { await query('UPDATE sessions SET revoked_at=now() WHERE token_hash=$1', [tokenHash(token)]); }
