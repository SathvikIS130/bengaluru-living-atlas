import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const DB_PATH = path.join(DATA_DIR, 'heritage.sqlite');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const ADMIN_KEY = process.env.ATLAS_ADMIN_KEY || '';

fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS stories (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    place TEXT NOT NULL,
    area TEXT NOT NULL,
    lat REAL NOT NULL,
    lng REAL NOT NULL,
    period TEXT NOT NULL,
    photo TEXT NOT NULL,
    photo_alt TEXT NOT NULL,
    photo_page TEXT NOT NULL,
    photo_credit TEXT NOT NULL,
    visit TEXT NOT NULL,
    summary TEXT NOT NULL,
    detail TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS contributions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL,
    title TEXT NOT NULL,
    place TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL,
    consent INTEGER NOT NULL CHECK(consent IN (0, 1)),
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX IF NOT EXISTS contributions_status_created ON contributions(status, created_at DESC);
`);

const seed = JSON.parse(fs.readFileSync(path.join(ROOT, 'stories.json'), 'utf8'));
const upsertStory = db.prepare(`
  INSERT INTO stories (id,title,category,place,area,lat,lng,period,photo,photo_alt,photo_page,photo_credit,visit,summary,detail)
  VALUES (@id,@title,@category,@place,@area,@lat,@lng,@period,@photo,@photo_alt,@photo_page,@photo_credit,@visit,@summary,@detail)
  ON CONFLICT(id) DO UPDATE SET title=excluded.title, category=excluded.category, place=excluded.place,
    area=excluded.area, lat=excluded.lat, lng=excluded.lng, period=excluded.period, photo=excluded.photo,
    photo_alt=excluded.photo_alt, photo_page=excluded.photo_page, photo_credit=excluded.photo_credit,
    visit=excluded.visit, summary=excluded.summary, detail=excluded.detail
`);
for (const story of seed) {
  upsertStory.run({
    id: story.id,
    title: story.title,
    category: story.category,
    place: story.place,
    area: story.area,
    lat: story.lat,
    lng: story.lng,
    period: story.period,
    photo: story.photo,
    photo_alt: story.photoAlt,
    photo_page: story.photoPage,
    photo_credit: story.photoCredit,
    visit: story.visit,
    summary: story.summary,
    detail: story.detail
  });
}

const storyColumns = `id,title,category,place,area,lat,lng,period,photo,
  photo_alt AS photoAlt,photo_page AS photoPage,photo_credit AS photoCredit,visit,summary,detail`;
const getStories = db.prepare(`SELECT ${storyColumns} FROM stories ORDER BY CASE category WHEN 'Places' THEN 0 WHEN 'Traditions' THEN 1 ELSE 2 END, title`);
const addContribution = db.prepare(`INSERT INTO contributions (name,category,title,place,details,consent) VALUES (?,?,?,?,?,?)`);
const getContributions = db.prepare(`SELECT id,name,category,title,place,details,status,created_at AS createdAt FROM contributions ORDER BY created_at DESC`);
const updateContribution = db.prepare(`UPDATE contributions SET status=? WHERE id=?`);
const deleteContribution = db.prepare(`DELETE FROM contributions WHERE id=?`);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff'
  });
  response.end(JSON.stringify(value));
}

async function readJson(request, limit = 18_000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request is too large.'), { statusCode: 413 });
    chunks.push(chunk);
  }
  let body = null;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { /* handled below */ }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('Please send a valid JSON request.'), { statusCode: 400 });
  return body;
}

function clean(value, maxLength) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, maxLength);
}

function hasAdminAccess(request) {
  const supplied = Buffer.from(String(request.headers['x-atlas-admin-key'] || ''));
  const expected = Buffer.from(ADMIN_KEY);
  return Boolean(ADMIN_KEY && supplied.length === expected.length && timingSafeEqual(supplied, expected));
}

// Allow 5 suggestions per address every 10 minutes (kept in memory).
const recent = new Map();
function isRateLimited(request) {
  const forwarded = process.env.TRUST_PROXY === '1' ? String(request.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  const address = forwarded || request.socket.remoteAddress;
  const now = Date.now();
  for (const [key, times] of recent) {
    if (now - times.at(-1) > 600_000) recent.delete(key);
  }
  const times = (recent.get(address) || []).filter(time => now - time < 600_000);
  if (times.length >= 5) return true;
  recent.set(address, [...times, now]);
  return false;
}

async function route(request, response) {
  const requestUrl = new URL(request.url || '/', `http://${HOST}:${PORT}`);
  let pathname;
  try { pathname = decodeURIComponent(requestUrl.pathname); }
  catch { return sendJson(response, 400, { error: 'Malformed URL.' }); }

  if (request.method === 'GET' && pathname === '/api/health') {
    return sendJson(response, 200, { ok: true, stories: Number(db.prepare('SELECT COUNT(*) AS count FROM stories').get().count) });
  }

  if (request.method === 'GET' && pathname === '/api/stories') {
    let stories = getStories.all();
    const category = clean(requestUrl.searchParams.get('category'), 40);
    const query = clean(requestUrl.searchParams.get('q'), 160).toLowerCase();
    const area = clean(requestUrl.searchParams.get('area'), 120).toLowerCase();
    if (category && category !== 'all') stories = stories.filter(story => story.category === category);
    if (area) stories = stories.filter(story => `${story.area} ${story.place}`.toLowerCase().includes(area));
    if (query) stories = stories.filter(story => `${story.title} ${story.category} ${story.area} ${story.place} ${story.summary} ${story.period}`.toLowerCase().includes(query));
    return sendJson(response, 200, stories);
  }

  if (request.method === 'POST' && pathname === '/api/contributions') {
    let body;
    try { body = await readJson(request); }
    catch (error) { return sendJson(response, error.statusCode || 400, { error: error.message }); }
    const contribution = {
      name: clean(body.name, 90),
      category: clean(body.category, 70),
      title: clean(body.title, 120),
      place: clean(body.place, 120),
      details: clean(body.details, 1600),
      consent: body.consent === true
    };
    if (!contribution.category || !contribution.title || !contribution.details) return sendJson(response, 400, { error: 'Add a story type, title and a few details.' });
    if (!contribution.consent) return sendJson(response, 400, { error: 'Please confirm you have permission to share these details.' });
    if (isRateLimited(request)) return sendJson(response, 429, { error: 'Too many suggestions. Please try again in a few minutes.' });
    const result = addContribution.run(contribution.name, contribution.category, contribution.title, contribution.place, contribution.details, 1);
    return sendJson(response, 201, { ok: true, id: Number(result.lastInsertRowid), status: 'pending' });
  }

  if (request.method === 'GET' && pathname === '/api/contributions') {
    if (!hasAdminAccess(request)) return sendJson(response, 401, { error: 'Curator access required.' });
    return sendJson(response, 200, getContributions.all());
  }

  const reviewMatch = pathname.match(/^\/api\/contributions\/(\d+)$/);
  if (request.method === 'PATCH' && reviewMatch) {
    if (!hasAdminAccess(request)) return sendJson(response, 401, { error: 'Curator access required.' });
    let body;
    try { body = await readJson(request, 1000); }
    catch (error) { return sendJson(response, error.statusCode || 400, { error: error.message }); }
    if (!['reviewed', 'pending'].includes(body.status)) return sendJson(response, 400, { error: 'Status must be reviewed or pending.' });
    const result = updateContribution.run(body.status, Number(reviewMatch[1]));
    return sendJson(response, result.changes ? 200 : 404, result.changes ? { ok: true } : { error: 'Suggestion not found.' });
  }

  if (request.method === 'DELETE' && reviewMatch) {
    if (!hasAdminAccess(request)) return sendJson(response, 401, { error: 'Curator access required.' });
    const result = deleteContribution.run(Number(reviewMatch[1]));
    return sendJson(response, result.changes ? 200 : 404, result.changes ? { ok: true } : { error: 'Suggestion not found.' });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (!filePath.startsWith(`${PUBLIC_DIR}${path.sep}`) && filePath !== path.join(PUBLIC_DIR, 'index.html')) {
    return sendJson(response, 403, { error: 'Forbidden.' });
  }
  let stat;
  try { stat = fs.statSync(filePath); }
  catch { response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); response.end('Not found.'); return; }
  if (!stat.isFile()) { response.writeHead(404); response.end('Not found.'); return; }
  const extension = path.extname(filePath).toLowerCase();
  response.writeHead(200, {
    'Content-Type': mimeTypes[extension] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': extension === '.html' ? 'no-cache' : 'public, max-age=300'
  });
  if (request.method === 'HEAD') return response.end();
  fs.createReadStream(filePath).pipe(response);
}

const server = http.createServer((request, response) => {
  route(request, response).catch(error => {
    console.error('Request failed:', error);
    if (!response.headersSent) sendJson(response, 500, { error: 'The server could not complete that request.' });
    else response.destroy();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Bengaluru Heritage Atlas running at http://${HOST}:${PORT}`);
  console.log(`SQLite data file: ${DB_PATH}`);
  if (!ADMIN_KEY) console.log('Curator API is locked. Set ATLAS_ADMIN_KEY before starting to enable the review queue.');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { db.close(); server.close(() => process.exit(0)); });
}
