#!/usr/bin/env node
// =====================================================================
//  bigfan_of_liverpool · 데이터 수집기
//  - 뉴스: RSS / Google News / YouTube / Reddit
//  - 경기: ESPN (일정·결과·라이브·경기 상세 스탯·라인업·이벤트)
//  - 순위: ESPN (PL, UCL)
//  - 선수 스탯·부상: FPL 공식 API
//  - 경기 후 반응: 뉴스에서 경기별로 자동 매칭 + 키워드/선수 언급 집계
//  - 자동 번역: 영어 제목·요약 → 한국어 (Microsoft Translator, 키가 있을 때만 · scripts/translate.mjs)
//  - 네이버 카페 최신 공개글: 네이버 검색 API 결과를 그대로 cafe.json 에 (분석에는 쓰지 않음 · scripts/naver-cafe.mjs)
//  사용법: node scripts/collect.mjs --out <dir> [--only news,matches,...] [--live-loop]
// =====================================================================
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { XMLParser } from 'fast-xml-parser';
import { translateNews } from './translate.mjs';
import { collectNaverCafe } from './naver-cafe.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const args = parseArgs(process.argv.slice(2));
const OUT = path.resolve(args.out || path.join(ROOT, 'data-out'));
const CFG = await readJSON(path.join(ROOT, 'config/sources.json'));
const TAC = await readJSON(path.join(ROOT, 'content/tactics.json'));
const TEAM = CFG.team.espnId;
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
const ESPN_V2 = 'https://site.api.espn.com/apis/v2/sports/soccer';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const BOT_UA = 'bigfan-of-liverpool/1.0 (+https://github.com/yjtak-sqe/bigfan_of_liverpool)';
const health = {};
const now = () => new Date().toISOString();

// ------------------------------------------------------------------ utils
function parseArgs(a) {
  const o = {};
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) continue;
    const k = a[i].slice(2);
    const v = a[i + 1] && !a[i + 1].startsWith('--') ? a[++i] : true;
    o[k] = v;
  }
  return o;
}
async function readJSON(p, fallback) {
  try { return JSON.parse(await fs.readFile(p, 'utf8')); } catch (e) { if (fallback !== undefined) return fallback; throw e; }
}
async function writeJSON(rel, data) {
  const p = path.join(OUT, rel);
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, JSON.stringify(data));
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const sha = (s) => crypto.createHash('sha1').update(String(s)).digest('hex').slice(0, 12);
// 라틴 악센트만 제거하고 한글은 NFC로 재결합 (한글 정규식 매칭 보존)
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').normalize('NFC');
const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace('%', '')); return Number.isFinite(n) ? n : null; };

async function get(url, { type = 'json', ua = BOT_UA, headers = {}, timeout = 20000, retries = 1 } = {}) {
  let lastErr;
  for (let i = 0; i <= retries; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': ua, 'Accept-Language': 'en-GB,en;q=0.9,ko;q=0.8', ...headers },
        signal: ctrl.signal, redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return type === 'json' ? await res.json() : await res.text();
    } catch (e) {
      lastErr = e;
      if (i < retries) await sleep(1200 * (i + 1));
    } finally { clearTimeout(t); }
  }
  throw lastErr;
}
async function track(id, fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    health[id] = { ok: true, count: Array.isArray(r) ? r.length : (r?.count ?? null), ms: Date.now() - t0, at: now() };
    return r;
  } catch (e) {
    health[id] = { ok: false, error: String(e.message || e).slice(0, 160), ms: Date.now() - t0, at: now() };
    console.warn(`[warn] ${id}: ${e.message}`);
    return null;
  }
}
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }));
  return out;
}

// ------------------------------------------------------------------ text helpers
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };
function decode(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? m);
}
function stripHtml(s) {
  return decode(decode(String(s || '')).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}
function clip(s, n = 220) { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; }
function txt(v) {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return txt(v[0]);
  if (typeof v === 'object') return txt(v['#text'] ?? v['@_href'] ?? '');
  return '';
}

// ------------------------------------------------------------------ classification
const KIND_RULES = [
  ['ratings', /player ratings|ratings:|\brated\b|marks out of|out of 10|평점/i],
  ['press', /press conference|presser|pre-match|post-match|press room|기자회견|인터뷰|밝혔다|말했다/i],
  ['transfer', /transfer|\bsign(s|ing|ed)?\b|\bbid\b|\bfee\b|\bloan\b|contract|\bdeal\b|here we go|이적|영입|계약|임대|협상/i],
  ['injury', /injur|fitness|ruled out|knock|hamstring|sidelined|setback|부상|결장|회복/i],
  ['tactics', /tactic|analysis|analys|formation|pressing|key takeaways|things we learned|what we learned|verdict|explained|분석|전술|포메이션/i],
  ['report', /match report|\b\d-\d\b|\bbeat\b|\bdraw\b|defeat|win over|loss to|승리|무승부|패배|꺾|격파/i],
  ['rumour', /rumou?r|gossip|\blinked\b|\beye(s|ing)?\b|considering|monitor|keen on|루머|관심|노린다/i],
];
function classify(title, summary, base) {
  const s = `${title} ${summary}`;
  const kinds = new Set(base ? [base] : []);
  for (const [k, re] of KIND_RULES) if (re.test(s)) kinds.add(k);
  return [...kinds];
}
let RELEVANCE = /liverpool|anfield|iraola|\blfc\b|리버풀|안필드|이라올라/i;
function buildRelevance(names) {
  const safe = names.filter((n) => n && n.length >= 5 && !/^(Jones|Gomez|Bradley|Morrison|Williams|Davies|Robinson|Martin)$/i.test(n));
  const ko = Object.values(TAC.playersKo || {}).join('|');
  const en = safe.map((n) => fold(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  RELEVANCE = new RegExp(`liverpool|anfield|iraola|\\blfc\\b|리버풀|안필드|이라올라${en ? '|' + en : ''}${ko ? '|' + ko : ''}`, 'i');
}

// ------------------------------------------------------------------ feed parsing
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', textNodeName: '#text', processEntities: true, htmlEntities: true, trimValues: true });
function parseFeed(text) {
  const doc = xml.parse(text);
  if (doc.rss) {
    return arr(doc.rss.channel?.item).map((it) => ({
      title: stripHtml(txt(it.title)),
      link: txt(it.link) || txt(it.guid),
      date: txt(it.pubDate) || txt(it['dc:date']),
      summary: stripHtml(txt(it.description) || txt(it['content:encoded'])),
      source: txt(it.source),
      author: txt(it['dc:creator']) || txt(it.author),
    }));
  }
  if (doc.feed) {
    return arr(doc.feed.entry).map((e) => {
      const links = arr(e.link);
      const alt = links.find((l) => !l['@_rel'] || l['@_rel'] === 'alternate') || links[0] || {};
      return {
        title: stripHtml(txt(e.title)),
        link: alt['@_href'] || txt(alt),
        date: txt(e.published) || txt(e.updated),
        summary: stripHtml(txt(e.summary) || txt(e.content) || txt(e['media:group']?.['media:description'])),
        author: txt(e.author?.name),
        videoId: txt(e['yt:videoId']) || null,
      };
    });
  }
  if (doc['rdf:RDF']) {
    return arr(doc['rdf:RDF'].item).map((it) => ({ title: stripHtml(txt(it.title)), link: txt(it.link), date: txt(it['dc:date']), summary: stripHtml(txt(it.description)) }));
  }
  return [];
}
function gnewsUrl(q, lang) {
  const loc = lang === 'ko' ? 'hl=ko&gl=KR&ceid=KR:ko' : 'hl=en-GB&gl=GB&ceid=GB:en';
  return `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&${loc}`;
}

// YouTube channel id 해석 (handle → channelId, 실패하면 검색 결과 첫 채널)
async function resolveYouTube(feed, cache) {
  if (feed.channelId) return feed.channelId;
  if (cache[feed.id]) return cache[feed.id];
  const tryRe = (html, res) => { for (const re of res) { const m = html.match(re); if (m) return m[1]; } return null; };
  let id = null;
  if (feed.handle) {
    try {
      const html = await get(`https://www.youtube.com/${feed.handle}`, { type: 'text', ua: BROWSER_UA, headers: { Cookie: 'CONSENT=YES+1' } });
      id = tryRe(html, [/"externalId":"(UC[\w-]{22})"/, /<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[\w-]{22})"/, /"channelId":"(UC[\w-]{22})"/]);
    } catch { /* fall through */ }
  }
  if (!id && feed.search) {
    const html = await get(`https://www.youtube.com/results?search_query=${encodeURIComponent(feed.search)}&sp=EgIQAg%253D%253D`, { type: 'text', ua: BROWSER_UA, headers: { Cookie: 'CONSENT=YES+1' } });
    id = tryRe(html, [/"channelRenderer":\{"channelId":"(UC[\w-]{22})"/, /"channelId":"(UC[\w-]{22})"/]);
  }
  if (!id) throw new Error('channel id not found');
  cache[feed.id] = id;
  return id;
}

async function collectFeed(feed, ytCache) {
  let url = feed.url;
  let ua = BOT_UA;
  if (feed.type === 'gnews') { url = gnewsUrl(feed.q, feed.lang); ua = BROWSER_UA; }
  if (feed.type === 'youtube') { const cid = await resolveYouTube(feed, ytCache); url = `https://www.youtube.com/feeds/videos.xml?channel_id=${cid}`; ua = BROWSER_UA; }
  if (feed.id.startsWith('reddit')) ua = 'linux:bigfan-of-liverpool:1.0 (by /u/bigfan_bot)';
  const text = await get(url, { type: 'text', ua });
  const raw = parseFeed(text);
  const blocked = new Set((CFG.blockedPublishers || []).map((s) => s.toLowerCase()));
  const items = [];
  for (const r of raw) {
    if (!r.title || !r.link) continue;
    let title = r.title;
    let source = feed.name;
    let tier = feed.tier;
    let summary = r.summary || '';
    if (feed.type === 'gnews') {
      const pub = r.source || (title.match(/ - ([^-]+)$/) || [])[1] || '';
      if (pub) { source = pub.trim(); title = title.replace(new RegExp(` - ${pub.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`), ''); }
      summary = ''; // Google News 설명은 제목 반복이라 버림
      if (feed.tier === 'auto') tier = CFG.publisherTiers[source] || 't3';
      if (blocked.has(source.toLowerCase()) || /thesun\.co\.uk/.test(r.link)) continue;
    }
    if (feed.type === 'youtube') summary = clip(summary, 160);
    if (feed.id.startsWith('reddit')) summary = '';
    const d = new Date(r.date);
    const published = isNaN(d) ? now() : d.toISOString();
    const relevantText = fold(`${title} ${summary}`);
    if (feed.filter || feed.tier === 'auto' || feed.kind === 'pundit') {
      if (!RELEVANCE.test(relevantText)) continue;
    }
    items.push({
      id: sha((r.link || '').replace(/[?#].*$/, '') + title),
      title: clip(title, 200),
      link: r.link,
      source,
      feed: feed.id,
      tier,
      lang: feed.lang,
      kinds: classify(title, summary, feed.kind),
      person: feed.person || null,
      published,
      summary: clip(summary, 220),
      video: r.videoId || null,
    });
  }
  return items;
}

async function collectNews() {
  const ytCache = await readJSON(path.join(OUT, 'yt-channels.json'), {});
  const prev = await readJSON(path.join(OUT, 'news.json'), { items: [] });
  const feeds = CFG.feeds.filter((f) => f.enabled !== false);
  const results = await pool(feeds, 6, (f) => track(`feed:${f.id}`, () => collectFeed(f, ytCache)));
  await writeJSON('yt-channels.json', ytCache);
  const all = [...results.flat().filter(Boolean), ...(prev.items || [])];
  const seen = new Set();
  const seenTitle = new Set();
  const cutoff = Date.now() - 45 * 864e5;
  const items = [];
  all.sort((a, b) => b.published.localeCompare(a.published));
  for (const it of all) {
    const tkey = fold(it.title).toLowerCase().replace(/[^a-z0-9가-힣]/g, '').slice(0, 60);
    if (seen.has(it.id) || seenTitle.has(tkey)) continue;
    if (new Date(it.published).getTime() < cutoff) continue;
    if (new Date(it.published).getTime() > Date.now() + 36e5) it.published = now();
    seen.add(it.id); seenTitle.add(tkey);
    items.push(it);
    if (items.length >= 700) break;
  }
  const fresh = items.filter((i) => !(prev.items || []).some((p) => p.id === i.id)).length;
  const t0 = Date.now();
  try {
    const tr = await translateNews(items, { outDir: OUT, tac: TAC });
    health['translate:microsoft'] = { ...tr, ms: Date.now() - t0, at: now() };
  } catch (e) {
    health['translate:microsoft'] = { ok: false, error: String(e.message || e).slice(0, 160), ms: Date.now() - t0, at: now() };
    console.warn('[warn] translate', e);
  }
  await writeJSON('news.json', { updated: now(), count: items.length, fresh, items });
  console.log(`news: ${items.length} items (${fresh} new)`);
  return items;
}

// ------------------------------------------------------------------ ESPN matches
const COMP = Object.fromEntries(CFG.competitions.map((c) => [c.slug, c]));
function scoreOf(s) { if (s == null) return null; if (typeof s === 'object') return num(s.displayValue ?? s.value); return num(s); }
function normEvent(ev, slugHint) {
  const c = ev.competitions?.[0] || {};
  const cs = c.competitors || [];
  const side = (x = {}) => ({
    id: x.team?.id || x.id, name: x.team?.displayName || x.team?.name, short: x.team?.shortDisplayName || x.team?.displayName,
    abbr: x.team?.abbreviation, score: scoreOf(x.score), shootout: num(x.shootoutScore), winner: !!x.winner, color: x.team?.color || null,
  });
  const home = side(cs.find((x) => x.homeAway === 'home') || cs[0]);
  const away = side(cs.find((x) => x.homeAway === 'away') || cs[1]);
  const st = c.status?.type || ev.status?.type || {};
  const slug = ev.league?.slug || slugHint;
  const isHome = home.id === TEAM;
  const lfc = isHome ? home : away;
  const opp = isHome ? away : home;
  const note = (c.notes || []).map((n) => n.headline).filter(Boolean).join(' · ') || null;
  let result = null;
  if (st.completed && lfc.score != null && opp.score != null) {
    const pens = (note || '').match(/^(.+?) win \d+-\d+ on penalties/i);
    if (lfc.score > opp.score) result = 'W';
    else if (lfc.score < opp.score) result = 'L';
    else if (lfc.shootout != null && opp.shootout != null) result = lfc.shootout > opp.shootout ? 'W' : 'L';
    else if (pens) result = /liverpool/i.test(pens[1]) ? 'W' : 'L';
    else result = 'D';
  }
  return {
    id: String(ev.id), date: ev.date || c.date, comp: slug, compKo: COMP[slug]?.ko || ev.league?.name || slug, compShort: COMP[slug]?.short || slug,
    season: ev.season?.displayName || null, round: ev.week?.text || null, venue: c.venue?.fullName || null,
    home, away, isHome, opp, result, note,
    status: { state: st.state || 'pre', completed: !!st.completed, detail: st.detail || st.description || '', short: st.shortDetail || '', clock: c.status?.displayClock || ev.status?.displayClock || null, name: st.name || '' },
    url: `https://www.espn.com/soccer/match/_/gameId/${ev.id}`,
  };
}
async function collectMatches() {
  const tasks = [];
  for (const c of CFG.competitions) {
    tasks.push({ slug: c.slug, url: `${ESPN}/${c.slug}/teams/${TEAM}/schedule` });
    tasks.push({ slug: c.slug, url: `${ESPN}/${c.slug}/teams/${TEAM}/schedule?fixture=true` });
  }
  let teamInfo = null;
  const lists = await pool(tasks, 4, (t) => track(`espn:schedule:${t.slug}${t.url.includes('fixture') ? ':fixtures' : ''}`, async () => {
    const j = await get(t.url);
    if (t.slug === 'eng.1' && !teamInfo) teamInfo = { record: j.team?.recordSummary, standing: j.team?.standingSummary, season: j.season?.displayName };
    return (j.events || []).map((e) => normEvent(e, t.slug));
  }));
  const map = new Map();
  for (const m of lists.flat().filter(Boolean)) {
    const old = map.get(m.id);
    if (!old || (m.status.completed && !old.status.completed)) map.set(m.id, m);
  }
  const prev = await readJSON(path.join(OUT, 'matches.json'), { matches: [] });
  if (map.size === 0 && prev.matches?.length) { console.warn('matches: keep previous'); return prev.matches; }
  const matches = [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
  await writeJSON('matches.json', { updated: now(), team: teamInfo, matches });
  console.log(`matches: ${matches.length}`);
  return matches;
}

const STAT_KO = {
  possessionPct: '점유율', totalShots: '슈팅', shotsOnTarget: '유효 슈팅', wonCorners: '코너킥', accuratePasses: '패스 성공',
  totalPasses: '패스 시도', passPct: '패스 성공률', totalCrosses: '크로스', accurateCrosses: '정확한 크로스', totalLongBalls: '롱볼',
  effectiveTackles: '태클 성공', totalTackles: '태클 시도', interceptions: '인터셉트', effectiveClearance: '걷어내기', blockedShots: '슈팅 블록',
  foulsCommitted: '파울', offsides: '오프사이드', saves: '선방', yellowCards: '경고', redCards: '퇴장',
};
function normSummary(sum, m) {
  const teams = sum.boxscore?.teams || [];
  const byTeam = {};
  for (const t of teams) {
    const o = {};
    for (const s of t.statistics || []) {
      let v = num(s.displayValue ?? s.value);
      if (v != null && /Pct$/.test(s.name) && s.name !== 'possessionPct' && v <= 1) v = Math.round(v * 100);
      o[s.name] = v;
    }
    byTeam[t.team?.id] = o;
  }
  const hid = m.home.id, aid = m.away.id;
  const stats = Object.keys(STAT_KO)
    .filter((k) => byTeam[hid]?.[k] != null || byTeam[aid]?.[k] != null)
    .map((k) => ({ key: k, label: STAT_KO[k], home: byTeam[hid]?.[k] ?? null, away: byTeam[aid]?.[k] ?? null }));

  const lineups = {}; const formations = {}; const xg = {};
  for (const r of sum.rosters || []) {
    const tid = r.team?.id; const side = tid === hid ? 'home' : tid === aid ? 'away' : r.homeAway;
    formations[side] = r.formation || null;
    let teamXg = 0; let hasXg = false;
    lineups[side] = (r.roster || []).map((p) => {
      const st = Object.fromEntries((p.stats || []).map((s) => [s.name, num(s.value ?? s.displayValue)]));
      if (st.expectedGoals != null) { teamXg += st.expectedGoals; hasXg = true; }
      return {
        name: p.athlete?.displayName, short: p.athlete?.shortName || p.athlete?.displayName, last: p.athlete?.lastName || null,
        jersey: p.jersey || p.athlete?.jersey || null, pos: p.position?.abbreviation || null, posName: p.position?.displayName || p.position?.name || null,
        starter: !!p.starter, place: num(p.formationPlace), subIn: !!(p.subbedIn?.didSub ?? p.subbedIn), subOut: !!(p.subbedOut?.didSub ?? p.subbedOut),
        g: st.totalGoals ?? null, a: st.goalAssists ?? null, sh: st.totalShots ?? null, sot: st.shotsOnTarget ?? null,
        yc: st.yellowCards ?? null, rc: st.redCards ?? null, xg: st.expectedGoals ?? null,
      };
    });
    if (hasXg) xg[side] = Math.round(teamXg * 100) / 100;
  }
  const events = (sum.keyEvents || []).map((e) => ({
    min: e.clock?.displayValue || '', type: e.type?.type || '', typeText: e.type?.text || '', text: clip(e.text || e.shortText || '', 400),
    teamId: e.team?.id || null, players: (e.participants || []).map((p) => p.athlete?.displayName).filter(Boolean), scoring: !!e.scoringPlay,
  }));
  const leaders = [];
  for (const L of sum.leaders || []) {
    for (const cat of L.leaders || []) {
      const top = cat.leaders?.[0];
      if (!top) continue;
      leaders.push({ teamId: L.team?.id, cat: cat.name, label: cat.displayName, player: top.athlete?.displayName, value: top.displayValue, summary: top.summary || '' });
    }
  }
  const art = sum.article || (sum.news?.articles || [])[0] || null;
  return {
    id: m.id, updated: now(), comp: m.comp, compKo: m.compKo, date: m.date, venue: sum.gameInfo?.venue?.fullName || m.venue,
    attendance: sum.gameInfo?.attendance || null, referee: (sum.gameInfo?.officials || [])[0]?.displayName || null,
    home: m.home, away: m.away, status: m.status, result: m.result,
    stats, formations, lineups, events, leaders, xg,
    article: art ? { headline: art.headline || null, description: clip(art.description || '', 240), url: art.links?.web?.href || null } : null,
  };
}
async function collectMatchDetails(matches, { force = [] } = {}) {
  const nowMs = Date.now();
  const targets = [];
  const done = matches.filter((m) => m.status.completed).slice(-12);
  const live = matches.filter((m) => m.status.state === 'in');
  for (const m of [...done, ...live]) {
    const p = path.join(OUT, 'match', `${m.id}.json`);
    const exists = await fs.stat(p).then(() => true).catch(() => false);
    const recent = nowMs - new Date(m.date).getTime() < 4 * 864e5;
    if (!exists || recent || m.status.state === 'in' || force.includes(m.id)) targets.push(m);
  }
  const res = await pool(targets, 3, (m) => track(`espn:summary:${m.id}`, async () => {
    const sum = await get(`${ESPN}/${m.comp}/summary?event=${m.id}`);
    const d = normSummary(sum, m);
    await writeJSON(`match/${m.id}.json`, d);
    return d;
  }));
  console.log(`match details: ${res.filter(Boolean).length}/${targets.length}`);
  return res.filter(Boolean);
}

async function collectStandings() {
  const out = { updated: now() };
  for (const slug of ['eng.1', 'uefa.champions']) {
    const r = await track(`espn:standings:${slug}`, async () => {
      const j = await get(`${ESPN_V2}/${slug}/standings`);
      const groups = j.children?.length ? j.children : [j];
      const tables = groups.map((g) => ({
        name: g.name || j.name,
        entries: (g.standings?.entries || []).map((e) => {
          const s = Object.fromEntries((e.stats || []).map((x) => [x.name || x.type, num(x.value ?? x.displayValue)]));
          return {
            id: e.team?.id, name: e.team?.displayName, short: e.team?.shortDisplayName || e.team?.displayName, abbr: e.team?.abbreviation,
            rank: s.rank ?? null, p: s.gamesPlayed ?? null, w: s.wins ?? null, d: s.ties ?? null, l: s.losses ?? null,
            gf: s.pointsFor ?? null, ga: s.pointsAgainst ?? null, gd: s.pointDifferential ?? null, pts: s.points ?? null,
            note: e.note?.description || null, noteColor: e.note?.color || null,
          };
        }).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99)),
      }));
      return { tables, count: tables.reduce((n, t) => n + t.entries.length, 0) };
    });
    if (r) out[slug] = r;
  }
  const prev = await readJSON(path.join(OUT, 'standings.json'), {});
  for (const k of ['eng.1', 'uefa.champions']) if (!out[k] && prev[k]) out[k] = prev[k];
  await writeJSON('standings.json', out);
}

// ------------------------------------------------------------------ FPL players + ESPN roster
// ESPN 시즌 누적 세부 기록(프리미어리그) — 패스·롱볼·듀얼·태클·선방 등. 이름 → 짧은 키
const ESPN_CORE = 'https://sports.core.api.espn.com/v2/sports/soccer';
const ESPN_STAT_KEYS = {
  appearances: 'app', starts: 'est', subIns: 'subin', minutes: 'emin', touches: 'tch', duels: 'duel', duelsWon: 'dw',
  foulsCommitted: 'fc', foulsSuffered: 'fs',
  accuratePasses: 'pa', totalPasses: 'pt', accurateLongBalls: 'lba', totalLongBalls: 'lbt', accurateCrosses: 'cra', totalCrosses: 'crt',
  accurateThroughBalls: 'tba', totalThroughBalls: 'tbt', shotAssists: 'kp', bigChanceCreated: 'bcc', bigChanceMissed: 'bcm',
  progressiveCarries: 'prgc', touchesInOppBox: 'tib', totalShots: 'sh', shotsOnTarget: 'sot', headedGoals: 'hg',
  penaltyKickGoals: 'pkg', penaltyKickShots: 'pka', offsides: 'off', secondAssists: 'a2',
  effectiveTackles: 'tw', totalTackles: 'tkl', interceptions: 'int', totalClearance: 'clr', blockedShots: 'blk', recoveries: 'erec',
  cleanSheet: 'ecs', saves: 'esv', goalsConceded: 'egc', crossesCaught: 'ccl', punches: 'pun', smothers: 'smo', bigChanceSaves: 'bcs',
  penaltyKicksFaced: 'pkf', penaltyKicksSaved: 'pks',
  totalGoals: 'eg', goalAssists: 'ea', yellowCards: 'eyc', redCards: 'erc',
};
function pickEspnStats(j) {
  const o = {};
  for (const c of j?.splits?.categories || []) for (const s of c.stats || []) {
    const k = ESPN_STAT_KEYS[s.name];
    if (k && o[k] == null && Number.isFinite(Number(s.value))) o[k] = Math.round(Number(s.value) * 100) / 100;
  }
  return Object.keys(o).length ? o : null;
}
// 대회별(프리미어리그·챔스·카라바오컵·FA컵) 시즌 누적. types/0 = 그 대회 시즌 전체 합계 (컵은 라운드별로 나뉘어 있어 합계가 필요)
const STAT_COMPS = () => CFG.competitions.map((c) => c.slug).filter((s) => s !== 'club.friendly');
async function collectEspnSeasonStats(roster, year, prev) {
  // 선수 30여 명 × 대회 4개라 1시간에 한 번만 새로 받고, 그 사이엔 이전 값을 그대로 씀
  if (prev?.espnAt && Date.now() - new Date(prev.espnAt).getTime() < 55 * 6e4 && prev.espnComp) return { at: prev.espnAt, comp: prev.espnComp, count: Object.keys(prev.espnComp).length, cached: true };
  const comp = {}; // athleteId -> { slug: stats }
  const jobs = roster.flatMap((r) => STAT_COMPS().map((slug) => ({ id: r.id, slug })));
  let fail = 0;
  await pool(jobs, 5, async ({ id, slug }) => {
    for (const type of [0, 1]) {
      try {
        const j = await get(`${ESPN_CORE}/leagues/${slug}/seasons/${year}/types/${type}/athletes/${id}/statistics?lang=en&region=us`, { retries: 0, timeout: 12000 });
        const s = pickEspnStats(j);
        if (s && (s.app || s.emin)) (comp[id] ||= {})[slug] = s;
        return;
      } catch (e) {
        if (!/HTTP 404/.test(e.message)) { fail++; return; }
      }
    }
  });
  if (!Object.keys(comp).length && fail) throw new Error(`ESPN 선수 기록 실패 ${fail}건`);
  return { at: now(), comp, count: Object.keys(comp).length };
}

async function collectPlayers() {
  const out = { updated: now(), source: null, players: [] };
  const prevPlayers = await readJSON(path.join(OUT, 'players.json'), null);
  let seasonYear = null;
  const roster = await track('espn:roster', async () => {
    const j = await get(`${ESPN}/eng.1/teams/${TEAM}/roster`);
    seasonYear = j.season?.year || null;
    return (j.athletes || []).map((a) => ({
      id: a.id, name: a.displayName, last: a.lastName, jersey: a.jersey || null, pos: a.position?.abbreviation || a.position?.name || null,
      age: a.age || null, nat: a.citizenship || a.flag?.alt || null,
    }));
  });
  const fpl = await track('fpl:bootstrap', async () => {
    const j = await get('https://fantasy.premierleague.com/api/bootstrap-static/', { ua: BROWSER_UA });
    const team = (j.teams || []).find((t) => t.name === CFG.team.fplName);
    if (!team) throw new Error('team not found');
    const POS = { 1: 'GK', 2: 'DEF', 3: 'MID', 4: 'FWD' };
    const gw = (j.events || []).find((e) => e.is_current) || null;
    const players = (j.elements || []).filter((e) => e.team === team.id && !/has joined|permanently/i.test(e.news || '')).map((e) => ({
      id: e.id, name: e.web_name, full: `${e.first_name} ${e.second_name}`, pos: POS[e.element_type] || '?',
      min: e.minutes, starts: e.starts, g: e.goals_scored, a: e.assists, xg: num(e.expected_goals), xa: num(e.expected_assists), xgi: num(e.expected_goal_involvements),
      cs: e.clean_sheets, gc: e.goals_conceded, sv: e.saves, yc: e.yellow_cards, rc: e.red_cards, bonus: e.bonus, pts: e.total_points,
      xgc: num(e.expected_goals_conceded), ps: e.penalties_saved, pm: e.penalties_missed, og: e.own_goals,
      cbi: e.clearances_blocks_interceptions ?? null, rec: e.recoveries ?? null, tk: e.tackles ?? null, dc: e.defensive_contribution ?? null,
      inf: num(e.influence), cre: num(e.creativity), thr: num(e.threat), bps: e.bps,
      form: num(e.form), ict: num(e.ict_index), price: e.now_cost / 10, sel: num(e.selected_by_percent),
      status: e.status, news: e.news || '', newsAt: e.news_added || null, chance: e.chance_of_playing_next_round,
    }));
    return { players, gw: gw ? { id: gw.id, name: gw.name } : null, count: players.length };
  });
  if (fpl) {
    out.source = 'FPL';
    out.gw = fpl.gw;
    out.players = fpl.players;
    if (roster) for (const p of out.players) {
      const keys = [p.name.replace(/^[A-Z]\./, ''), p.full.split(' ').slice(-1)[0], p.full].map((k) => fold(k).toLowerCase());
      const r = roster.find((x) => keys.includes(fold(x.last || '').toLowerCase()))
        || roster.find((x) => keys.some((k) => k.length > 3 && fold(x.name).toLowerCase().includes(k)));
      if (r) { p.jersey = r.jersey; p.age = r.age; p.nat = r.nat; p.espnId = r.id; }
      // 포지션: FPL은 윙어를 미드필더로 묶는 경우가 많아 ESPN 스쿼드 구분(G/D/M/F)을 우선, 수동 지정이 있으면 그걸 최우선
      p.fplPos = p.pos;
      const espnPos = { G: 'GK', D: 'DEF', M: 'MID', F: 'FWD' }[String(r?.pos || '').toUpperCase()[0]];
      if (espnPos) p.pos = espnPos;
      const ov = (CFG.positionOverrides || {})[p.name];
      if (ov) p.pos = ov;
    }
    if (roster && seasonYear) {
      const es = await track('espn:player-stats', () => collectEspnSeasonStats(roster, seasonYear, prevPlayers));
      const src = es || (prevPlayers?.espnComp ? { at: prevPlayers.espnAt, comp: prevPlayers.espnComp } : null);
      if (src) {
        out.espnAt = src.at; out.espnComp = src.comp;
        out.comps = STAT_COMPS().map((slug) => ({ slug, ko: COMP[slug]?.ko || slug, players: Object.values(src.comp).filter((c) => c[slug]).length })).filter((c) => c.players);
        for (const p of out.players) {
          const c = p.espnId && src.comp[p.espnId];
          if (!c) continue;
          p.comp = c;               // 대회별 ESPN 기록
          if (c['eng.1']) p.es = c['eng.1']; // 프리미어리그(FPL과 같이 쓰는 기본값)
        }
      }
    }
  } else if (roster) {
    out.source = 'ESPN';
    out.players = roster;
  } else if (prevPlayers) {
    return prevPlayers.players;
  }
  await writeJSON('players.json', out);
  return out.players;
}

// ------------------------------------------------------------------ post-match reactions
function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function oppRegex(opp) {
  const names = new Set([opp.name, opp.short].filter(Boolean).map(fold));
  const alias = TAC.opponentAliases?.[opp.name];
  const ko = TAC.opponentsKo?.[opp.name] || TAC.opponentsKo?.[opp.short];
  const parts = [...names].map(escapeRe);
  if (alias) parts.push(alias);
  if (ko) parts.push(ko);
  return new RegExp(parts.join('|'), 'i');
}
function playerMatchers(players, lineup) {
  // 선수 이름 → 정규식. 다른 선수의 '이름(first name)'과 겹치는 성은 뒤에 그 선수 성이 오면 제외
  // 예) Conor Bradley 의 'Bradley' 는 'Bradley Barcola' 에서 세지 않음
  const people = [];
  for (const p of lineup || []) {
    const parts = (p.name || '').split(' ');
    people.push({ key: p.name, first: parts.length > 1 ? parts[0] : null, last: p.last || parts.slice(-1)[0] });
  }
  for (const p of players || []) {
    if (people.some((q) => q.key === (p.full || p.name) || fold(q.last).toLowerCase() === fold(String(p.name).replace(/^[A-Z]\./, '')).toLowerCase())) continue;
    const parts = String(p.full || '').split(' ');
    people.push({ key: p.full || p.name, first: parts.length > 1 ? parts[0] : null, last: String(p.name).replace(/^[A-Z]\./, '') });
  }
  const list = new Map();
  for (const p of people) {
    if (!p.last || p.last.length < 3 || list.has(p.key)) continue;
    const L = fold(p.last);
    const clash = people.filter((q) => q !== p && q.first && fold(q.first).toLowerCase() === L.toLowerCase()).map((q) => escapeRe(fold(q.last)));
    const guard = clash.length ? `(?!\\s+(?:${clash.join('|')}))` : '';
    const koEntry = Object.entries(TAC.playersKo || {}).find(([en]) => fold(en).toLowerCase() === L.toLowerCase());
    list.set(p.key, new RegExp(`\\b${escapeRe(L)}\\b${guard}${koEntry ? '|' + koEntry[1] : ''}`, 'i'));
  }
  return list;
}
const LFC_FEEDS = new Set(['bbc-lfc', 'guardian-lfc', 'echo-lfc', 'sky-lfc', 'tia', 'lfc-official', 'yt-lfc', 'yt-taw', 'yt-redmen']);
async function buildReactions(news, matches, players) {
  const finished = matches.filter((m) => m.status.completed).slice(-12);
  const topics = TAC.topics.map((t) => ({ ...t, rx: new RegExp(t.re, 'i') }));
  const out = { updated: now(), matches: {} };
  for (const m of finished) {
    const ko = new Date(m.date).getTime();
    const from = ko + 80 * 6e4;
    const to = ko + 4 * 864e5;
    const orx = oppRegex(m.opp);
    const detail = await readJSON(path.join(OUT, 'match', `${m.id}.json`), null);
    const lfcSide = m.isHome ? 'home' : 'away';
    const pm = playerMatchers(players, detail?.lineups?.[lfcSide]);
    const items = news.filter((n) => {
      const t = new Date(n.published).getTime();
      if (t < from || t > to) return false;
      const s = fold(`${n.title} ${n.summary}`);
      if (!orx.test(s)) return false;
      return LFC_FEEDS.has(n.feed) || RELEVANCE.test(s);
    });
    const buckets = { ratings: [], press: [], pundit: [], analysis: [], report: [], video: [], korean: [], fans: [] };
    const topicHits = Object.fromEntries(topics.map((t) => [t.key, 0]));
    const mentions = {};
    for (const n of items) {
      const s = fold(`${n.title} ${n.summary}`);
      if (n.lang === 'ko') buckets.korean.push(n.id);
      else if (n.kinds.includes('ratings')) buckets.ratings.push(n.id);
      else if (n.kinds.includes('pundit')) buckets.pundit.push(n.id);
      else if (n.kinds.includes('press') || /iraola/i.test(s)) buckets.press.push(n.id);
      else if (n.kinds.includes('video')) buckets.video.push(n.id);
      else if (n.kinds.includes('community')) buckets.fans.push(n.id);
      else if (n.kinds.includes('tactics') || n.kinds.includes('analysis')) buckets.analysis.push(n.id);
      else buckets.report.push(n.id);
      for (const t of topics) if (t.rx.test(s)) topicHits[t.key]++;
      for (const [name, rx] of pm) if (rx.test(s)) mentions[name] = (mentions[name] || 0) + 1;
    }
    out.matches[m.id] = {
      count: items.length,
      buckets,
      topicHits,
      mentions: Object.entries(mentions).sort((a, b) => b[1] - a[1]).slice(0, 10),
      items: items.slice(0, 60).map((n) => ({ id: n.id, title: n.title, titleKo: n.titleKo, link: n.link, source: n.source, tier: n.tier, lang: n.lang, kinds: n.kinds, published: n.published, summary: n.summary, summaryKo: n.summaryKo })),
    };
  }
  await writeJSON('reactions.json', out);
  console.log(`reactions: ${Object.keys(out.matches).length} matches`);
}

// ------------------------------------------------------------------ live
async function writeLive(matches) {
  const live = matches.find((m) => m.status.state === 'in');
  const next = matches.find((m) => m.status.state === 'pre' && new Date(m.date).getTime() > Date.now() - 3 * 36e5);
  let detail = null;
  if (live) detail = await readJSON(path.join(OUT, 'match', `${live.id}.json`), null);
  await writeJSON('live.json', { updated: now(), live: live ? { ...live, detail } : null, next: next || null });
  return { live, next };
}

async function writeMeta() {
  const prev = await readJSON(path.join(OUT, 'meta.json'), {});
  const merged = { ...(prev.health || {}), ...health };
  // 설정에서 뺀 피드, 1주일 넘게 갱신 안 된 경기 상세 항목은 수집 상태 목록에서 제거
  const liveFeeds = new Set(CFG.feeds.filter((f) => f.enabled !== false).map((f) => `feed:${f.id}`));
  const weekAgo = Date.now() - 7 * 864e5;
  for (const k of Object.keys(merged)) {
    if (k.startsWith('feed:') && !liveFeeds.has(k)) delete merged[k];
    else if (k.startsWith('espn:summary:') && new Date(merged[k].at).getTime() < weekAgo) delete merged[k];
  }
  await writeJSON('meta.json', { updated: now(), version: 1, health: merged });
}

function publish(msg) {
  if (!args.publish) return;
  try {
    execFileSync('bash', [path.join(ROOT, 'scripts/publish-data.sh'), OUT, msg], { stdio: 'inherit' });
  } catch (e) { console.warn('[warn] publish failed', e.message); }
}

// ------------------------------------------------------------------ main
async function fullRun() {
  await fs.mkdir(OUT, { recursive: true });
  const only = args.only ? String(args.only).split(',') : null;
  const want = (k) => !only || only.includes(k);
  let players = (await readJSON(path.join(OUT, 'players.json'), { players: [] })).players;
  if (want('players')) players = (await collectPlayers()) || players;
  buildRelevance((players || []).map((p) => p.name));
  let matches = (await readJSON(path.join(OUT, 'matches.json'), { matches: [] })).matches;
  if (want('matches')) {
    matches = (await collectMatches()) || matches;
    await collectMatchDetails(matches);
    await writeLive(matches);
  }
  if (want('standings')) await collectStandings();
  let news = (await readJSON(path.join(OUT, 'news.json'), { items: [] })).items;
  if (want('news')) news = (await collectNews()) || news;
  await buildReactions(news, matches, players);
  if (want('cafe') && CFG.naverCafe) {
    const t0 = Date.now();
    try {
      const r = await collectNaverCafe(CFG.naverCafe, OUT);
      if (r) health['naver:cafe'] = { ...r, ms: Date.now() - t0, at: now() };
    } catch (e) {
      health['naver:cafe'] = { ok: false, error: String(e.message || e).slice(0, 160), ms: Date.now() - t0, at: now() };
    }
  }
  await writeMeta();
  return matches;
}

async function liveLoop() {
  // 경기 시작 30분 전 ~ 종료 후 25분까지 90초 간격으로 갱신 + 즉시 publish
  const maxMin = Number(args['max-minutes'] || 150);
  const interval = Number(args.interval || 90) * 1000;
  const started = Date.now();
  let iter = 0; let finishedAt = null;
  const players = (await readJSON(path.join(OUT, 'players.json'), { players: [] })).players;
  buildRelevance((players || []).map((p) => p.name));
  while (Date.now() - started < maxMin * 6e4) {
    const matches = (await readJSON(path.join(OUT, 'matches.json'), { matches: [] })).matches;
    const live = matches.find((m) => m.status.state === 'in');
    const soon = matches.find((m) => m.status.state === 'pre' && Math.abs(new Date(m.date).getTime() - Date.now()) < 30 * 6e4);
    const justEnded = matches.find((m) => m.status.completed && Date.now() - new Date(m.date).getTime() < 150 * 6e4);
    if (!live && !soon && !(justEnded && (!finishedAt || Date.now() - finishedAt < 25 * 6e4))) {
      console.log(iter === 0 ? 'live-loop: no match window, exit' : 'live-loop: window closed, exit');
      break;
    }
    if (!live && justEnded && !finishedAt) finishedAt = Date.now();
    iter++;
    const target = live || soon || justEnded;
    const fresh = await track(`espn:scoreboard:${target.comp}`, async () => {
      const j = await get(`${ESPN}/${target.comp}/scoreboard`);
      return (j.events || []).filter((e) => (e.competitions?.[0]?.competitors || []).some((c) => (c.team?.id || c.id) === TEAM)).map((e) => normEvent(e, target.comp));
    });
    if (fresh?.length) {
      const map = new Map(matches.map((m) => [m.id, m]));
      for (const f of fresh) map.set(f.id, { ...(map.get(f.id) || {}), ...f });
      const merged = [...map.values()].sort((a, b) => a.date.localeCompare(b.date));
      const prevMeta = await readJSON(path.join(OUT, 'matches.json'), {});
      await writeJSON('matches.json', { ...prevMeta, updated: now(), matches: merged });
      await collectMatchDetails(merged, { force: fresh.map((f) => f.id) });
      await writeLive(merged);
    }
    if (iter % 4 === 0 || (finishedAt && iter % 2 === 0)) {
      const news = await collectNews();
      await buildReactions(news, (await readJSON(path.join(OUT, 'matches.json'))).matches, players);
    }
    await writeMeta();
    publish(`live #${iter}`);
    await sleep(interval);
  }
}

if (args['live-loop']) await liveLoop();
else { await fullRun(); publish('collect'); }
