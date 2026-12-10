import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import Database from 'better-sqlite3';

const root = path.dirname(fileURLToPath(import.meta.url));
const dataDir = process.env.DATA_DIR || path.join(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new Database(path.join(dataDir, 'redroot.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_salt TEXT NOT NULL, password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS subscribers (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, email TEXT, phone TEXT, access_type TEXT NOT NULL CHECK(access_type IN ('PPPoE','Hotspot')),
    status TEXT NOT NULL DEFAULT 'Active', plan TEXT NOT NULL DEFAULT 'Unassigned',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS subscribers_user_idx ON subscribers(user_id, created_at DESC);
`);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
const COOKIE = 'redroot_session';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const hashToken = token => crypto.createHash('sha256').update(token).digest('hex');
const hashPassword = (password, salt) => crypto.pbkdf2Sync(password, salt, 310000, 32, 'sha256').toString('hex');
const secureCookie = process.env.NODE_ENV === 'production';
function setSession(res, userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)')
    .run(hashToken(token), userId, Date.now() + SESSION_MS);
  res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secureCookie ? '; Secure' : ''}`);
}
function readCookie(req, name) {
  const pair = (req.headers.cookie || '').split(';').map(s => s.trim()).find(s => s.startsWith(`${name}=`));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : '';
}
function auth(req, res, next) {
  const token = readCookie(req, COOKIE);
  if (!token) return res.status(401).json({ error: 'Sign in required' });
  const session = db.prepare(`SELECT users.id,users.name,users.email FROM sessions
    JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?`)
    .get(hashToken(token), Date.now());
  if (!session) return res.status(401).json({ error: 'Session expired' });
  req.user = session;
  next();
}
const emailValid = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

app.get('/api/health', (_req, res) => res.json({ ok: true, product: 'Red Root' }));
app.post('/api/auth/signup', (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (name.length < 2 || name.length > 100) return res.status(400).json({ error: 'Enter a name between 2 and 100 characters.' });
  if (!emailValid(email) || email.length > 254) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (password.length < 10 || password.length > 200) return res.status(400).json({ error: 'Password must be at least 10 characters.' });
  const salt = crypto.randomBytes(16).toString('hex');
  const user = { id: crypto.randomUUID(), name, email };
  try {
    db.prepare('INSERT INTO users(id,name,email,password_salt,password_hash) VALUES(?,?,?,?,?)')
      .run(user.id, name, email, salt, hashPassword(password, salt));
  } catch (err) {
    if (String(err.code).startsWith('SQLITE_CONSTRAINT')) return res.status(409).json({ error: 'An account with that email already exists.' });
    throw err;
  }
  setSession(res, user.id);
  res.status(201).json({ user });
});
app.post('/api/auth/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const record = db.prepare('SELECT id,name,email,password_salt,password_hash FROM users WHERE email=?').get(email);
  const candidate = record ? Buffer.from(hashPassword(password, record.password_salt), 'hex') : Buffer.alloc(32);
  const expected = record ? Buffer.from(record.password_hash, 'hex') : Buffer.alloc(32);
  const valid = crypto.timingSafeEqual(candidate, expected);
  if (!record || !valid) return res.status(401).json({ error: 'Email or password is incorrect.' });
  setSession(res, record.id);
  res.json({ user: { id: record.id, name: record.name, email: record.email } });
});
app.post('/api/auth/logout', (req, res) => {
  const token = readCookie(req, COOKIE);
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(hashToken(token));
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureCookie ? '; Secure' : ''}`);
  res.json({ ok: true });
});
app.get('/api/auth/me', auth, (req, res) => res.json({ user: req.user }));
app.get('/api/subscribers', auth, (req, res) => {
  const rows = db.prepare(`SELECT id,name,email,phone,access_type AS accessType,status,plan,created_at AS createdAt
    FROM subscribers WHERE user_id=? ORDER BY created_at DESC`).all(req.user.id);
  res.json({ subscribers: rows });
});
app.post('/api/subscribers', auth, (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const phone = String(req.body?.phone || '').trim();
  const accessType = req.body?.accessType;
  const plan = String(req.body?.plan || 'Unassigned').trim().slice(0, 100);
  if (name.length < 2 || name.length > 100) return res.status(400).json({ error: 'Subscriber name is required.' });
  if (email && !emailValid(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (!['PPPoE', 'Hotspot'].includes(accessType)) return res.status(400).json({ error: 'Choose PPPoE or Hotspot access.' });
  const id = crypto.randomUUID();
  db.prepare('INSERT INTO subscribers(id,user_id,name,email,phone,access_type,plan) VALUES(?,?,?,?,?,?,?)')
    .run(id, req.user.id, name, email || null, phone || null, accessType, plan || 'Unassigned');
  res.status(201).json({ subscriber: db.prepare(`SELECT id,name,email,phone,access_type AS accessType,status,plan,created_at AS createdAt FROM subscribers WHERE id=?`).get(id) });
});

app.use('/api', (_req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
app.use((err, _req, res, next) => {
  if (res.headersSent) return next(err);
  console.error('Red Root API request failed:', err?.message || 'unknown error');
  const status = Number.isInteger(err?.status) && err.status >= 400 && err.status < 500 ? err.status : 500;
  res.status(status).json({ error: status === 400 ? 'Request body is invalid.' : 'The server could not complete this request.' });
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(root, '..', 'dist');
  app.use(express.static(dist, { index: false }));
  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api/')) return res.sendFile(path.join(dist, 'index.html'));
    next();
  });
}

const port = Number(process.env.PORT || 5191);
app.listen(port, '127.0.0.1', () => console.log(`Red Root API listening at http://127.0.0.1:${port}`));
