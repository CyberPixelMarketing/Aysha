/* Shared storage helpers: articles live in the Vercel Blob store as files.
   Each save writes a new versioned JSON file (so no stale CDN copy is ever
   served) and old versions are cleaned up. */
const { put, list, del } = require('@vercel/blob');
const PREFIX = 'articles/data-';

async function latest() {
  const { blobs } = await list({ prefix: PREFIX, limit: 1000 });
  blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  return blobs;
}
async function readList() {
  const blobs = await latest();
  if (!blobs.length) return [];
  const r = await fetch(blobs[0].url + '?t=' + Date.now(), { cache: 'no-store' });
  if (!r.ok) throw new Error('Could not read saved articles (' + r.status + ')');
  const j = await r.json();
  return Array.isArray(j) ? j : [];
}
async function writeList(arr) {
  await put(PREFIX + Date.now() + '.json', JSON.stringify(arr, null, 2), {
    access: 'public', contentType: 'application/json; charset=utf-8', addRandomSuffix: true, cacheControlMaxAge: 31536000
  });
  const blobs = await latest();
  const old = blobs.slice(5).map(b => b.url); /* keep the 5 newest versions */
  if (old.length) await del(old);
}
async function saveImage(name, bytes, type) {
  const b = await put('articles/images/' + name, bytes, { access: 'public', contentType: type, addRandomSuffix: true });
  return b.url;
}
async function removeImage(url) {
  if (url && /\.blob\.vercel-storage\.com\//.test(url)) { try { await del(url); } catch (e) {} }
}
module.exports = { readList, writeList, saveImage, removeImage };
