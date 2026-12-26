// Maison de Tetra のランキングサーバー（Cloudflare Workers + D1）。作りは Chain Poker の server/ と同じ
//   GET  /api/ranking?mode=6&season=2   その盤の順位表（名前ごとにいちばん良いスコア1つ、100位まで）
//   POST /api/score  { name, mode, score, floor, season }   自己ベストを送る。同じ名前なら良いほうだけ残す（記録は良くなるだけ）
// 盤は 6（3×3×4）と 4（4×4×4）で、ランキングは別々。
// 名前の持ち主は確かめない（Chain Poker と同じ方針）。スコアは端末の自己ベストを送るので、中身は確かめられない（上限と回数だけ見る）。

// シーズン（2026-12-26）：1 は無限に点を増やせた頃の記録、2 はそれをふさいだあと。表を分ける。
// season が送られてこないのは前の版のゲームなので 1 に入れる
const TABLES = { '1': 'scores', '2': 'scores_s2' };
const FLOOR_MAX_SCORE = 17;       // シーズン2：1つの階で取れるのはザコ7体＋ボス10点まで。これを超える点は受け付けない
const MODES = { '6': 1, '4': 1 };
const TOP = 100;
const MAX_SCORE = 1000000;        // これより大きいスコアは受け付けない（明らかな偽物よけ）
const SCORE_PER_HOUR = 60;        // 同じ接続元から1時間にこの回数まで
const NAME_MAX = 8;               // 名前は見た目の文字で8文字まで（どの言語でも）

const json = (obj, status, headers) => new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
const now = () => Date.now();

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allow = (env.ALLOW_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return allow.includes(origin) ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' } : { 'Vary': 'Origin' };
}
async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

// ----- 名前：どの言語でもよい。見た目の文字で1〜8文字 -----
const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
function cleanName(s) { return String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, ' ').trim(); }
// 使えない文字：制御文字・見えない文字（ゼロ幅など）・< >
const BAD_CHARS = new RegExp('[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\ufffd<>]');   // \ufffd：文字化けした名前
/* 使えない名前（下品・悪意のある言葉）。完全ではなく「なるべく」。サーバーとゲーム（index.html）で同じものを使う
   比べる前に：NFKC・小文字・カタカナ→ひらがな・数字や記号の置きかえ（0→o など）・空白と記号を消す */
const BAD_PART=['fuck','fuk','fck','shit','cunt','dick','cock','puss','slut','whor','bitc','nigg','nigr','nazi','hitl','porn','rape','twat','wank','jizz','kike','spic','chink','retard','faggot','dildo','penis','vagin','anus','anal','boob','tits','cum',
  'ちんこ','ちんぽ','ちんちん','まんこ','うんこ','うんち','せっくす','おっぱい','ころす','ころせ','しね','きちがい','きちが','がいじ','ちょん','しなじん','れいぷ','ふぁっく','やりまん','やりちん','ちくび','いんぽ','死ね','氏ね','殺す','殺せ','糞','屑','犯す','強姦','売春','支那','池沼','基地外','害児','肉便器','淫','痴漢',
  '씨발','시발','ㅅㅂ','ㅆㅂ','병신','ㅂㅅ','좆','존나','개새','새끼','지랄','애미','니미','보지','자지','섹스','꺼져','닥쳐','엠창','느금','쪽발','쪽바리','한남충','김치녀','창녀','걸레',
  '傻逼','操你','妈的','他妈','屌','日你','婊子','鸡巴'];
const BAD_EXACT=['ass','fag','sex','kkk','tit','dik','wtf','stfu','gay','hoe','ho','die','kill','jap','うざい','かす','ばか','あほ','ごみ','くず','ぶす','でぶ','はげ','미친','바보','멍청'];
function badKey(t){
  let s=String(t||'').normalize('NFKC').toLowerCase();
  s=s.replace(/[ァ-ヶ]/g,c=>String.fromCharCode(c.charCodeAt(0)-0x60));   // カタカナ→ひらがな
  s=s.replace(/[0134578@$!|]/g,c=>({'0':'o','1':'i','3':'e','4':'a','5':'s','7':'t','8':'b','@':'a','$':'s','!':'i','|':'i'})[c]);
  return s.replace(/[\s\-_.・ー〜~*+=#^'"`,:;()\[\]{}<>\/\\?]/g,'');
}
function badName(t){const k=badKey(t);if(!k)return false;return BAD_EXACT.includes(k)||BAD_PART.some(w=>k.includes(w))}

function nameError(name) {
  if (!name) return 'empty';
  if (BAD_CHARS.test(name)) return 'bad-char';
  if ([...seg.segment(name)].length > NAME_MAX) return 'too-long';
  if (badName(name)) return 'bad-word';
  return null;
}
const nameKey = name => name.normalize('NFKC').toLowerCase();   // 大文字小文字・全角半角の違いは同じ名前とみなす

async function rateLimit(env, key, limit, windowSec) {
  const t = now();
  const row = await env.DB.prepare('SELECT n, reset_at FROM ratelimit WHERE k=?1').bind(key).first();
  if (!row || row.reset_at < t) {
    await env.DB.prepare('INSERT OR REPLACE INTO ratelimit (k, n, reset_at) VALUES (?1, 1, ?2)').bind(key, t + windowSec * 1000).run();
    return true;
  }
  if (row.n >= limit) return false;
  await env.DB.prepare('UPDATE ratelimit SET n = n + 1 WHERE k=?1').bind(key).run();
  return true;
}
const ipKey = async (request, kind) => kind + ':' + await sha256(request.headers.get('CF-Connecting-IP') || 'unknown');

// 順位表：名前ごとに1つ。同点は先にその点を出した人が上
async function ranking(env, table, mode) {
  const { results } = await env.DB.prepare(`SELECT name, score, floor FROM ${table} WHERE mode=?1 ORDER BY score DESC, updated_at ASC LIMIT ?2`).bind(mode, TOP).all();
  return results.map(r => ({ name: r.name, score: r.score, floor: r.floor }));
}
async function rankOf(env, table, mode, key) {
  const me = await env.DB.prepare(`SELECT score, updated_at FROM ${table} WHERE mode=?1 AND name_key=?2`).bind(mode, key).first();
  if (!me) return null;
  const above = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE mode=?1 AND (score > ?2 OR (score = ?2 AND updated_at < ?3))`).bind(mode, me.score, me.updated_at).first();
  return { rank: above.n + 1, best: me.score };
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  let body = {};
  if (request.method === 'POST') { try { body = await request.json(); } catch (e) { return json({ error: 'bad-json' }, 400); } }

  if (path === '/api/ranking' && request.method === 'GET') {
    const mode = url.searchParams.get('mode');
    if (!MODES[mode]) return json({ error: 'bad-mode' }, 400);
    const season = url.searchParams.get('season') || '1';
    if (!Object.hasOwn(TABLES, season)) return json({ error: 'bad-season' }, 400);
    return json({ mode, season: +season, list: await ranking(env, TABLES[season], mode) });
  }

  if (path === '/api/score' && request.method === 'POST') {
    const name = cleanName(body.name);
    const nerr = nameError(name);
    if (nerr) return json({ ok: false, error: nerr });
    const mode = String(body.mode);
    if (!MODES[mode]) return json({ ok: false, error: 'bad-mode' }, 400);
    const score = body.score;
    if (!Number.isInteger(score) || score < 1 || score > MAX_SCORE) return json({ ok: false, error: 'bad-score' }, 400);
    // 階：そのスコアを出したときに着いていた階。送られてこない・おかしいときは 0（分からない）
    const floor = Number.isInteger(body.floor) && body.floor >= 1 && body.floor <= 999 ? body.floor : 0;
    const season = body.season === undefined ? '1' : String(body.season);
    if (!Object.hasOwn(TABLES, season)) return json({ ok: false, error: 'bad-season' }, 400);
    if (season === '2' && score > floor * FLOOR_MAX_SCORE) return json({ ok: false, error: 'bad-score' }, 400);
    const table = TABLES[season];
    if (!await rateLimit(env, await ipKey(request, 'score'), SCORE_PER_HOUR, 3600)) return json({ ok: false, error: 'rate' }, 429);
    const key = nameKey(name), t = now();
    const old = await env.DB.prepare(`SELECT score FROM ${table} WHERE mode=?1 AND name_key=?2`).bind(mode, key).first();
    if (!old) {
      await env.DB.prepare(`INSERT INTO ${table} (mode, name_key, name, score, floor, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?6, ?5, ?5)`).bind(mode, key, name, score, t, floor).run();
    } else if (score > old.score) {
      await env.DB.prepare(`UPDATE ${table} SET name=?3, score=?4, floor=?6, updated_at=?5 WHERE mode=?1 AND name_key=?2`).bind(mode, key, name, score, t, floor).run();
    }
    const r = await rankOf(env, table, mode, key);
    return json({ ok: true, rank: r.rank, best: r.best, inTop: r.rank <= TOP, improved: !old || score > old.score });
  }

  return json({ error: 'not-found' }, 404);
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try { res = await handle(request, env); } catch (e) { res = json({ error: 'server-error' }, 500); }
    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  },
};
