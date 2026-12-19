'use strict';

const crypto = require('node:crypto');
const { get, put, head, issueSignedToken, presignUrl, BlobPreconditionFailedError } = require('@vercel/blob');
const defaultAnnouncement = require('../announcement');

const MAX_AUDIO_BYTES = 100 * 1024 * 1024;
const defaultContent = () => ({ announcement: defaultAnnouncement, recordings: [] });
const emptyStats = () => ({ visitors: {}, days: {}, views: 0 });
const contentPath = 'masjid/content.json';
const audioPrefix = 'masjid/audio/';
// The Blob SDK obtains the OIDC token from Vercel's request context at runtime.
const configured = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);

function error(message, status = 400) { return Object.assign(new Error(message), { status }); }
function json(res, status, value) {
  res.setHeader('Cache-Control', 'no-store');
  return res.status(status).json(value);
}
function cookie(req, name) {
  return (req.headers.cookie || '').split(';').map(item => item.trim()).find(item => item.startsWith(`${name}=`))?.slice(name.length + 1);
}
function setCookie(res, name, value, maxAge) {
  res.setHeader('Set-Cookie', `${name}=${value}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${maxAge}`);
}
function sign(value) {
  return crypto.createHmac('sha256', process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD).update(value).digest('hex');
}
function authenticated(req) {
  if (!process.env.ADMIN_PASSWORD) return false;
  const [expiry, nonce, signature] = (cookie(req, 'masjid_admin') || '').split('.');
  if (!/^\d+$/.test(expiry) || Number(expiry) < Date.now() || !/^[a-f0-9]{32}$/.test(nonce || '') || !/^[a-f0-9]{64}$/.test(signature || '')) return false;
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(sign(`${expiry}.${nonce}`)));
}
function requireAdmin(req) { if (!authenticated(req)) throw error('Please sign in.', 401); }
function passwordMatches(password) {
  if (typeof password !== 'string' || !process.env.ADMIN_PASSWORD) return false;
  const digest = value => crypto.createHash('sha256').update(value).digest();
  return crypto.timingSafeEqual(digest(password), digest(process.env.ADMIN_PASSWORD));
}
function body(req) {
  if (typeof req.body === 'object' && req.body !== null) return req.body;
  try { return JSON.parse(req.body || '{}'); } catch { throw error('Invalid request.'); }
}
function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function requiredText(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 150) throw error(`Enter a valid ${label}.`);
  return value.trim();
}
function validTime(time) { return typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time); }
function announcementFrom(input) {
  if (!validDate(input.date) || !validTime(input.khutbahTime) || !validTime(input.jamaatTime)) throw error('Choose a valid date and both times.');
  return { date: input.date, speaker: requiredText(input.speaker, 'English speaker name'), speakerUrdu: requiredText(input.speakerUrdu, 'Urdu speaker name'), khutbahTime: input.khutbahTime, jamaatTime: input.jamaatTime };
}
function recordingFrom(input) {
  if (!validDate(input.date)) throw error('Choose a valid recording date.');
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  const duration = typeof input.duration === 'string' ? input.duration.trim() : '';
  if (title.length > 100 || (duration && !/^\d{1,3}:[0-5]\d$/.test(duration))) throw error('Check the title and duration.');
  return { date: input.date, speaker: requiredText(input.speaker, 'speaker'), title, duration };
}
async function readState(path, defaults) {
  const result = await get(path, { access: 'private', useCache: false });
  if (!result) return { value: defaults(), etag: null };
  return { value: await new Response(result.stream).json(), etag: result.blob.etag };
}
async function mutateState(path, defaults, update) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const { value, etag } = await readState(path, defaults);
    const next = update(value);
    try {
      await put(path, JSON.stringify(next), { access: 'private', contentType: 'application/json', ...(etag ? { allowOverwrite: true, ifMatch: etag } : {}) });
      return next;
    } catch (cause) {
      if (!(cause instanceof BlobPreconditionFailedError) && (etag || !(await readState(path, defaults)).etag)) throw cause;
      await new Promise(resolve => setTimeout(resolve, 30 * 2 ** attempt + Math.random() * 25));
    }
  }
  throw error('Please try again. The website is busy.', 503);
}
function localDay(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function daysOfWeek() {
  return Array.from({ length: 7 }, (_, i) => localDay(new Date(Date.now() - (6 - i) * 86400000)));
}
function statsFrom(value) {
  const days = daysOfWeek();
  const weekly = new Set(days.flatMap(day => Object.keys(value.days[day] || {})));
  return { today: Object.keys(value.days[days[6]] || {}).length, week: weekly.size, total: Object.keys(value.visitors).length, views: value.views, daily: days.map(day => ({ day, visitors: Object.keys(value.days[day] || {}).length })) };
}
async function trackVisit(req, res) {
  const existing = cookie(req, 'masjid_visitor');
  const id = /^[a-f0-9-]{36}$/.test(existing || '') ? existing : crypto.randomUUID();
  if (existing !== id) setCookie(res, 'masjid_visitor', id, 365 * 86400);
  const key = crypto.createHash('sha256').update(id).digest('hex');
  const days = daysOfWeek();
  await mutateState('masjid/visitors.json', emptyStats, value => {
    value.visitors[key] = true;
    value.views++;
    value.days[days[6]] ||= {};
    value.days[days[6]][key] = true;
    for (const day of Object.keys(value.days)) if (day < days[0]) delete value.days[day];
    return value;
  });
  return json(res, 200, { ok: true });
}
async function login(req, res) {
  if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12) throw error('Admin password has not been configured.', 503);
  const ip = String(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown');
  const key = crypto.createHash('sha256').update(ip).digest('hex');
  const path = `masjid/login/${key}.json`;
  const defaults = () => ({ count: 0, until: 0 });
  const now = Date.now();
  const { value: attempts } = await readState(path, defaults);
  if (attempts.until > now && attempts.count >= 10) throw error('Too many attempts. Try again in 15 minutes.', 429);
  if (!passwordMatches(body(req).password)) {
    await mutateState(path, defaults, value => value.until > now ? { count: value.count + 1, until: value.until } : { count: 1, until: now + 15 * 60000 });
    throw error('Incorrect password.', 401);
  }
  const expiry = now + 12 * 3600000;
  const token = `${expiry}.${crypto.randomBytes(16).toString('hex')}`;
  setCookie(res, 'masjid_admin', `${token}.${sign(token)}`, 12 * 3600);
  return json(res, 200, { ok: true });
}
async function signAudio(pathname, operation) {
  const validUntil = Date.now() + (operation === 'put' ? 45 * 60000 : 12 * 3600000);
  const constraints = operation === 'put' ? { allowedContentTypes: ['audio/mpeg'], maximumSizeInBytes: MAX_AUDIO_BYTES } : {};
  const token = await issueSignedToken({ pathname, operations: [operation], validUntil, ...constraints });
  const { presignedUrl } = await presignUrl(token, { pathname, operation, access: 'private', validUntil, ...constraints });
  return presignedUrl;
}
function audioIdValid(id) { return typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id); }
async function prepareUpload(req, res) {
  recordingFrom(body(req));
  const id = crypto.randomUUID();
  const url = await signAudio(`${audioPrefix}${id}.mp3`, 'put');
  return json(res, 200, { id, url });
}
async function publishRecording(req, res) {
  const input = body(req);
  const recording = recordingFrom(input);
  if (!audioIdValid(input.id)) throw error('Invalid audio file.');
  const pathname = `${audioPrefix}${input.id}.mp3`;
  const blob = await head(pathname);
  if (blob.size < 4 || blob.size > MAX_AUDIO_BYTES || blob.contentType !== 'audio/mpeg') throw error('Choose a valid MP3 file.');
  const audio = await get(pathname, { access: 'private' });
  if (!audio) throw error('Upload not found.');
  const reader = audio.stream.getReader();
  let header = Buffer.alloc(0);
  try {
    while (header.length < 4) {
      const { done, value } = await reader.read();
      if (done) break;
      header = Buffer.concat([header, Buffer.from(value).subarray(0, 4 - header.length)]);
    }
  } finally { await reader.cancel(); }
  if (header.length < 4 || !(header.subarray(0, 3).toString() === 'ID3' || (header[0] === 255 && (header[1] & 224) === 224))) throw error('This does not appear to be an MP3 file.');
  recording.file = `/api/audio?id=${input.id}`;
  await mutateState(contentPath, defaultContent, value => {
    if (!value.recordings.some(item => item.file === recording.file)) value.recordings.unshift(recording);
    return value;
  });
  return json(res, 201, { recording });
}

module.exports = async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  try {
    const route = req.query.action;
    const method = req.method;
    if (route === 'content' && method === 'GET') {
      const value = configured() ? (await readState(contentPath, defaultContent)).value : defaultContent();
      return json(res, 200, value);
    }
    if (method === 'POST' && req.headers['x-masjid-request'] !== '1') throw error('Invalid request.', 403);
    if (!configured()) throw error('The dashboard storage has not been configured.', 503);
    if (route === 'visit' && method === 'POST') return await trackVisit(req, res);
    if (route === 'login' && method === 'POST') return await login(req, res);
    if (route === 'logout' && method === 'POST') {
      setCookie(res, 'masjid_admin', '', 0);
      return json(res, 200, { ok: true });
    }
    if (route === 'audio' && method === 'GET') {
      const id = req.query.id;
      const { value } = await readState(contentPath, defaultContent);
      if (!audioIdValid(id) || !value.recordings.some(item => item.file === `/api/audio?id=${id}`)) throw error('Recording not found.', 404);
      const url = await signAudio(`${audioPrefix}${id}.mp3`, 'get');
      res.setHeader('Cache-Control', 'no-store');
      return res.redirect(302, url);
    }
    requireAdmin(req);
    if (route === 'dashboard' && method === 'GET') {
      const [content, stats] = await Promise.all([readState(contentPath, defaultContent), readState('masjid/visitors.json', emptyStats)]);
      return json(res, 200, { ...content.value, stats: statsFrom(stats.value), uploadMode: 'blob' });
    }
    if (route === 'announcement' && method === 'POST') {
      const announcement = announcementFrom(body(req));
      await mutateState(contentPath, defaultContent, value => ({ ...value, announcement }));
      return json(res, 200, { announcement });
    }
    if (route === 'upload-url' && method === 'POST') return await prepareUpload(req, res);
    if (route === 'recordings' && method === 'POST') return await publishRecording(req, res);
    throw error('Not found.', 404);
  } catch (cause) {
    if (!cause.status) console.error(cause.name, cause.message);
    return json(res, cause.status || 500, { error: cause.status ? cause.message : 'Something went wrong. Please try again.' });
  }
};
