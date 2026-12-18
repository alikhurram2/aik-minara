'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const defaultAnnouncement = require('./announcement');

const password = process.env.ADMIN_PASSWORD;
if (!password || password.length < 12) {
  throw new Error('Set ADMIN_PASSWORD to a password of at least 12 characters.');
}
const passwordDigest = crypto.createHash('sha256').update(password).digest();
const sessionSecret = crypto.randomBytes(32);
const dataDir = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const uploadDir = path.join(dataDir, 'audio');
fs.mkdirSync(uploadDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'masjid.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS recordings (id TEXT PRIMARY KEY, metadata TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS visitors (id TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS visits (day TEXT NOT NULL, visitor TEXT NOT NULL, views INTEGER NOT NULL,
    PRIMARY KEY (day, visitor));
`);
db.prepare('INSERT OR IGNORE INTO settings VALUES (?, ?)').run('announcement', JSON.stringify(defaultAnnouncement));

const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const isSecure = process.env.NODE_ENV === 'production';
const staticFiles = new Map([
  ['/', 'index.html'], ['/index.html', 'index.html'], ['/styles.css', 'styles.css'],
  ...['config', 'app', 'daily-wisdom', 'khutbah', 'khutbah-ui', 'tabs', 'announcement', 'site-content'].map(name => [`/${name}.js`, `${name}.js`]),
  ['/admin', 'admin/index.html'], ['/admin/', 'admin/index.html'],
  ['/admin/styles.css', 'admin/styles.css'], ['/admin/app.js', 'admin/app.js']
]);
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mp3': 'audio/mpeg' };
const failedLogins = new Map();

function json(res, status, value) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(value));
}

function cookie(req, name) {
  return (req.headers.cookie || '').split(';').map(item => item.trim()).find(item => item.startsWith(`${name}=`))?.slice(name.length + 1);
}
function setCookie(res, name, value, maxAge) {
  res.setHeader('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${isSecure ? '; Secure' : ''}`);
}
function sign(value) {
  return crypto.createHmac('sha256', sessionSecret).update(value).digest('hex');
}
function authenticated(req) {
  const [expiry, signature] = (cookie(req, 'masjid_admin') || '').split('.');
  if (!/^\d+$/.test(expiry) || Number(expiry) < Date.now() || !/^[a-f0-9]{64}$/.test(signature || '')) return false;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(sign(expiry)));
}
function requireAdmin(req, res) {
  if (authenticated(req)) return true;
  json(res, 401, { error: 'Please sign in.' });
  return false;
}
function requestError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}
async function readJson(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (Buffer.byteLength(body) > 16384) throw requestError('Request is too large.', 413);
  }
  try { return JSON.parse(body); } catch { throw requestError('Invalid request.'); }
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function requiredText(value, label, limit = 150) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > limit) throw requestError(`Enter a valid ${label}.`);
  return value.trim();
}
function validTime(time) {
  return typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time);
}
function content() {
  return {
    announcement: JSON.parse(db.prepare('SELECT value FROM settings WHERE name = ?').get('announcement').value),
    recordings: db.prepare('SELECT metadata FROM recordings').all().map(row => JSON.parse(row.metadata)).sort((a, b) => b.date.localeCompare(a.date))
  };
}
function localDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function visitorStats() {
  const today = localDay();
  const start = localDay(new Date(Date.now() - 6 * 86400000));
  const daily = db.prepare('SELECT day, COUNT(*) as visitors, SUM(views) as views FROM visits WHERE day >= ? GROUP BY day ORDER BY day').all(start);
  return {
    today: daily.find(row => row.day === today)?.visitors || 0,
    week: db.prepare('SELECT COUNT(DISTINCT visitor) AS count FROM visits WHERE day >= ?').get(start).count,
    total: db.prepare('SELECT COUNT(*) AS count FROM visitors').get().count,
    views: db.prepare('SELECT COALESCE(SUM(views), 0) AS count FROM visits').get().count,
    daily: Array.from({length: 7}, (_, i) => {
      const day = localDay(new Date(Date.now() - (6 - i) * 86400000));
      return { day, visitors: daily.find(row => row.day === day)?.visitors || 0 };
    })
  };
}
async function upload(req, url) {
  const date = url.searchParams.get('date');
  if (!validDate(date)) throw requestError('Choose a valid recording date.');
  const speaker = requiredText(url.searchParams.get('speaker'), 'speaker');
  const title = url.searchParams.get('title')?.trim() || '';
  const duration = url.searchParams.get('duration')?.trim() || '';
  if (title.length > 100 || (duration && !/^\d{1,3}:[0-5]\d$/.test(duration))) throw requestError('Check the title and duration.');
  if (req.headers['content-type'] !== 'audio/mpeg') throw requestError('Choose an MP3 audio file.');
  if (Number(req.headers['content-length']) > MAX_AUDIO_BYTES) throw requestError('MP3 files must be at most 100 MB.', 413);
  const id = crypto.randomUUID();
  const target = path.join(uploadDir, `${id}.mp3`);
  let bytes = 0;
  let header = Buffer.alloc(0);
  const limit = new Transform({ transform(chunk, encoding, callback) {
    bytes += chunk.length;
    if (header.length < 4) header = Buffer.concat([header, chunk.subarray(0, 4 - header.length)]);
    if (bytes > MAX_AUDIO_BYTES) return callback(requestError('MP3 files must be at most 100 MB.', 413));
    callback(null, chunk);
  }});
  try {
    await pipeline(req, limit, fs.createWriteStream(target, { flags: 'wx' }));
    if (bytes < 4 || !(header.subarray(0, 3).toString() === 'ID3' || (header[0] === 255 && (header[1] & 224) === 224))) throw requestError('This does not appear to be an MP3 file.');
    const recording = { date, speaker, title, duration, file: `/audio/${id}.mp3` };
    db.prepare('INSERT INTO recordings VALUES (?, ?)').run(id, JSON.stringify(recording));
    return recording;
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw error;
  }
}
function serveFile(req, res, file) {
  let stat;
  try { stat = fs.statSync(file); } catch { return json(res, 404, { error: 'Not found.' }); }
  const headers = { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' };
  let start = 0, end = stat.size - 1, status = 200;
  if (req.headers.range && file.endsWith('.mp3')) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
    if (match && (match[1] || match[2])) {
      start = match[1] ? Number(match[1]) : Math.max(0, stat.size - Number(match[2]));
      end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end;
      status = 206;
    }
    if (!match || status !== 206 || start > end || start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
      return res.end();
    }
    headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    const url = new URL(req.url, 'http://localhost');
    const route = url.pathname;
    const method = req.method;
    if (method === 'GET' && route === '/api/content') return json(res, 200, content());
    if (method === 'POST' && route.startsWith('/api/') && req.headers['x-masjid-request'] !== '1') return json(res, 403, { error: 'Invalid request.' });
    if (method === 'POST' && route === '/api/visit') {
      const existing = cookie(req, 'masjid_visitor');
      const id = /^[a-f0-9-]{36}$/.test(existing || '') ? existing : crypto.randomUUID();
      if (!existing || existing !== id) setCookie(res, 'masjid_visitor', id, 365 * 86400);
      db.exec('BEGIN');
      try {
        db.prepare('INSERT OR IGNORE INTO visitors VALUES (?)').run(id);
        db.prepare('INSERT INTO visits VALUES (?, ?, 1) ON CONFLICT(day, visitor) DO UPDATE SET views = views + 1').run(localDay(), id);
        db.exec('COMMIT');
      } catch (error) { db.exec('ROLLBACK'); throw error; }
      return json(res, 200, { ok: true });
    }
    if (method === 'POST' && route === '/api/login') {
      const now = Date.now();
      const ip = req.socket.remoteAddress;
      for (const [key, record] of failedLogins) if (record.until < now) failedLogins.delete(key);
      const attempts = failedLogins.get(ip) || { count: 0, until: now + 15 * 60000 };
      if (attempts.count >= 10) return json(res, 429, { error: 'Too many attempts. Try again in 15 minutes.' });
      const body = await readJson(req);
      if (typeof body?.password !== 'string' || !crypto.timingSafeEqual(crypto.createHash('sha256').update(body.password).digest(), passwordDigest)) {
        attempts.count++;
        failedLogins.set(ip, attempts);
        return json(res, 401, { error: 'Incorrect password.' });
      }
      failedLogins.delete(ip);
      const expiry = String(now + 12 * 3600000);
      setCookie(res, 'masjid_admin', `${expiry}.${sign(expiry)}`, 12 * 3600);
      return json(res, 200, { ok: true });
    }
    if (method === 'POST' && route === '/api/logout') {
      setCookie(res, 'masjid_admin', '', 0);
      return json(res, 200, { ok: true });
    }
    if (route.startsWith('/api/admin/')) {
      if (!requireAdmin(req, res)) return;
      if (method === 'GET' && route === '/api/admin/dashboard') return json(res, 200, { ...content(), stats: visitorStats() });
      if (method === 'POST' && route === '/api/admin/announcement') {
        const body = await readJson(req);
        if (!validDate(body?.date) || !validTime(body.khutbahTime) || !validTime(body.jamaatTime)) throw requestError('Choose a valid date and both times.');
        const announcement = { date: body.date, speakerUrdu: requiredText(body.speakerUrdu, 'Urdu speaker name'), speaker: requiredText(body.speaker, 'English speaker name'), khutbahTime: body.khutbahTime, jamaatTime: body.jamaatTime };
        db.prepare('UPDATE settings SET value = ? WHERE name = ?').run(JSON.stringify(announcement), 'announcement');
        return json(res, 200, { announcement });
      }
      if (method === 'POST' && route === '/api/admin/recordings') return json(res, 201, { recording: await upload(req, url) });
    }
    if (method === 'GET' || method === 'HEAD') {
      if (staticFiles.has(route)) return serveFile(req, res, path.join(__dirname, staticFiles.get(route)));
      if (/^\/khutbah\/[\w-]+\.mp3$/.test(route)) return serveFile(req, res, path.join(__dirname, route));
      if (/^\/audio\/[a-f0-9-]{36}\.mp3$/.test(route)) return serveFile(req, res, path.join(uploadDir, path.basename(route)));
    }
    return json(res, 404, { error: 'Not found.' });
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent && !res.destroyed) json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong. Please try again.' });
  }
});
server.requestTimeout = 15 * 60 * 1000;
server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log(`Aik Minara website running on port ${server.address().port}`));
