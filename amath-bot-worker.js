/* A-MATH — ให้บอทคิดในเบื้องหลัง หน้าจอจะได้ไม่ค้าง */
importScripts('amath-rules.js', 'amath-bot.js');
self.onmessage = function (e) {
  var d = e.data, res;
  try { res = self.AMATHBOT.think(d.game, d.uid, d.level); }
  catch (err) { res = { type: 'pass', error: String(err && err.message || err) }; }
  self.postMessage({ id: d.id, res: res });
};
