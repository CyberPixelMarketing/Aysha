/* ============================================================================
   /api/admin  —  backend for admin.html (add / delete articles)
   ----------------------------------------------------------------------------
   No database: new articles are saved to articles.json (and their images to
   the uploads/ folder) in the GitHub repository. Vercel then republishes the
   site automatically, so a new article is live in about a minute.

   Settings (Vercel → Project "aysha" → Settings → Environment Variables):
     ADMIN_USER      optional, overrides the fixed username below
     ADMIN_PASSWORD  optional, overrides the fixed password below
     GITHUB_TOKEN    a GitHub fine-grained token with "Contents: Read and write"
                     on CyberPixelMarketing/Aysha only
     GITHUB_REPO     optional, default "CyberPixelMarketing/Aysha"
     GITHUB_BRANCH   optional, default "main"

   لا توجد قاعدة بيانات: تُحفظ المقالات في الملف articles.json داخل مستودع
   GitHub، ثم يعيد Vercel نشر الموقع تلقائياً خلال دقيقة تقريباً.
============================================================================ */
const crypto = require('crypto');

/* Fixed admin login (can be overridden by ADMIN_USER / ADMIN_PASSWORD in Vercel) */
const ADMIN_USER = process.env.ADMIN_USER || 'adminuser';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin@1144';

const REPO = process.env.GITHUB_REPO || 'CyberPixelMarketing/Aysha';
const BRANCH = process.env.GITHUB_BRANCH || 'main';
const FILE = 'articles.json';
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

function same(a, b) {
  const x = crypto.createHash('sha256').update(String(a || '')).digest();
  const y = crypto.createHash('sha256').update(String(b || '')).digest();
  return crypto.timingSafeEqual(x, y);
}
function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(obj));
}
async function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}
async function gh(path, opts = {}) {
  const r = await fetch('https://api.github.com/repos/' + REPO + path, {
    ...opts,
    headers: {
      authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'aysha-articles-admin',
      ...(opts.body ? { 'content-type': 'application/json' } : {})
    }
  });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch (e) {}
  return { status: r.status, json };
}
async function readList() {
  const r = await gh('/contents/' + FILE + '?ref=' + encodeURIComponent(BRANCH));
  if (r.status === 404) return { list: [], sha: null };
  if (r.status !== 200) throw new Error('GitHub read failed (' + r.status + ')');
  const list = JSON.parse(Buffer.from(r.json.content, 'base64').toString('utf8'));
  return { list: Array.isArray(list) ? list : (list.articles || []), sha: r.json.sha };
}
async function writeList(list, sha, message) {
  const content = Buffer.from(JSON.stringify(list, null, 2) + '\n', 'utf8').toString('base64');
  const r = await gh('/contents/' + FILE, { method: 'PUT', body: JSON.stringify({ message, content, branch: BRANCH, ...(sha ? { sha } : {}) }) });
  if (r.status === 409) throw new Error('Someone else just saved a change. Please try again.');
  if (r.status !== 200 && r.status !== 201) throw new Error('GitHub save failed (' + r.status + ')');
}
function clean(s, max) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max); }

module.exports = async (req, res) => {
  if (req.method !== 'POST') return send(res, 405, { ok: false, error: 'POST only' });
  let b;
  try { b = await body(req); } catch (e) { return send(res, 400, { ok: false, error: 'Bad request' }); }

  const okUser = same(b.user, ADMIN_USER);
  const okPass = same(b.password, ADMIN_PASSWORD);
  if (!(okUser && okPass)) {
    await new Promise(r => setTimeout(r, 1200)); /* slow down password guessing */
    return send(res, 401, { ok: false, error: 'Wrong username or password' });
  }
  if (!process.env.GITHUB_TOKEN) {
    return send(res, 500, { ok: false, error: 'Saving is not set up yet: add GITHUB_TOKEN in Vercel (see api/admin.js).' });
  }

  try {
    if (b.action === 'login' || b.action === 'list') {
      const { list } = await readList();
      return send(res, 200, { ok: true, articles: list });
    }

    if (b.action === 'add') {
      const a = b.article || {};
      const title = clean(a.title, 200);
      const url = clean(a.url, 1000);
      if (!title) return send(res, 400, { ok: false, error: 'Title is required' });
      if (url && !/^https:\/\//i.test(url)) return send(res, 400, { ok: false, error: 'The link must start with https://' });
      const date = /^\d{4}-\d{2}-\d{2}$/.test(a.date || '') ? a.date : new Date().toISOString().slice(0, 10);
      const id = date + '-' + crypto.randomBytes(3).toString('hex');

      let img = clean(a.imgUrl, 1000);
      if (img && !/^https:\/\//i.test(img)) img = '';
      if (a.image && a.image.data) {
        const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(a.image.data);
        if (!m) return send(res, 400, { ok: false, error: 'Image must be JPG, PNG or WebP' });
        const bytes = Buffer.from(m[2], 'base64');
        if (bytes.length > MAX_IMAGE_BYTES) return send(res, 400, { ok: false, error: 'Image is too large' });
        const path = 'uploads/' + id + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]);
        const up = await gh('/contents/' + path, { method: 'PUT', body: JSON.stringify({ message: 'Add image for article: ' + title, content: m[2], branch: BRANCH }) });
        if (up.status !== 201 && up.status !== 200) throw new Error('Image upload failed (' + up.status + ')');
        img = path;
      }

      const { list, sha } = await readList();
      const article = { id, date, title, excerpt: clean(a.excerpt, 600), url, img };
      list.unshift(article);
      await writeList(list, sha, 'Add article: ' + title);
      return send(res, 200, { ok: true, article, articles: list });
    }

    if (b.action === 'delete') {
      const { list, sha } = await readList();
      const gone = list.find(x => x.id === b.id);
      if (!gone) return send(res, 404, { ok: false, error: 'Article not found' });
      const next = list.filter(x => x.id !== b.id);
      await writeList(next, sha, 'Remove article: ' + gone.title);
      return send(res, 200, { ok: true, articles: next });
    }

    return send(res, 400, { ok: false, error: 'Unknown action' });
  } catch (e) {
    return send(res, 500, { ok: false, error: String(e && e.message || e) });
  }
};
