/* GET /api/articles — the articles added from admin.html, for articles.html.
   يُرجع المقالات المضافة من لوحة التحكم لصفحة المقالات. */
const store = require('./_store');
module.exports = async (req, res) => {
  let articles = [];
  try { articles = await store.readList(); } catch (e) {}
  res.statusCode = 200;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(articles));
};
