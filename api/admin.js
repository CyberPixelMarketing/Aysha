/* ============================================================================
   /api/admin  —  backend for admin.html (add / delete articles)
   ----------------------------------------------------------------------------
   No database: articles and their images are kept as files in the Vercel
   Blob store "aysha-articles", connected to this Vercel project (it provides
   BLOB_READ_WRITE_TOKEN automatically). Changes show on the site right away.
   The login is fixed below; ADMIN_USER / ADMIN_PASSWORD in Vercel override it.

   تُحفظ المقالات وصورها كملفات في مساحة التخزين Vercel Blob المرتبطة بالمشروع،
   وتظهر على الموقع مباشرة. بيانات الدخول ثابتة أدناه.
============================================================================ */
const crypto = require('crypto');

/* Fixed admin login (can be overridden by ADMIN_USER / ADMIN_PASSWORD in Vercel) */
const ADMIN_USER = process.env.ADMIN_USER || 'adminuser';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin@1144';

const store = require('./_store');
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
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return send(res, 500, { ok: false, error: 'Storage is not connected to this Vercel project.' });
  }

  try {
    if (b.action === 'login' || b.action === 'list') {
      const list = await store.readList();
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
        img = await store.saveImage(id + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]), bytes, 'image/' + m[1]);
      }

      const list = await store.readList();
      const article = { id, date, title, excerpt: clean(a.excerpt, 600), url, img };
      list.unshift(article);
      await store.writeList(list);
      return send(res, 200, { ok: true, article, articles: list });
    }

    if (b.action === 'delete') {
      const list = await store.readList();
      const gone = list.find(x => x.id === b.id);
      if (!gone) return send(res, 404, { ok: false, error: 'Article not found' });
      const next = list.filter(x => x.id !== b.id);
      await store.writeList(next);
      await store.removeImage(gone.img);
      return send(res, 200, { ok: true, articles: next });
    }

    return send(res, 400, { ok: false, error: 'Unknown action' });
  } catch (e) {
    return send(res, 500, { ok: false, error: String(e && e.message || e) });
  }
};
