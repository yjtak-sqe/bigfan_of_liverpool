// 네이버 검색 API(NAVER API HUB) '카페글 검색'으로 지정한 카페의 최신 공개글 목록을 가져온다.
//
// ⚠️ 네이버 검색 API 특약(2026-09-07 시행)을 지키기 위한 원칙
//  - 검색 결과(제목·요약·링크)는 손대지 않고, 다른 콘텐츠와 섞지 않은 별도 칸에 보여준다. 출처와 원본 링크를 함께 단다.
//  - 이 데이터(cafe.json)는 뉴스·번역·경기 반응·싱크로율 분석·Claude 브리핑에 쓰지 않는다. (AI 분석·답변 생성 금지)
//  - 화면 표시를 위해 최근 결과만 잠깐 보관한다 (최대 cfg.max 건, 7일).
//  - 검색에 노출되는 공개글만 나온다. 회원 전용 글은 나오지 않을 수 있다.
import fs from 'node:fs/promises';
import path from 'node:path';

const HOST = 'https://naverapihub.apigw.ntruss.com';
const ID = (process.env.NAVER_API_HUB_CLIENT_ID || '').trim();
const SECRET = (process.env.NAVER_API_HUB_CLIENT_SECRET || '').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
// 검색어 강조(<b>) 같은 태그와 HTML 엔티티만 풀어 그대로의 글자로 만든다 (문장은 바꾸지 않음)
const plain = (s) => String(s || '')
  .replace(/<[^>]+>/g, '')
  .replace(/&(#\d+|#x[0-9a-f]+|[a-z0-9]+);/gi, (m, e) => {
    if (e[0] === '#') { const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENT[e.toLowerCase()] ?? m;
  })
  .trim();
// 글 번호는 카페 안에서 시간순으로 커지므로 '최신순' 정렬 기준으로 쓴다
const articleNo = (link) => Number((String(link).match(/[?&]articleid=(\d+)/i) || String(link).match(/\/(\d+)(?:[/?#]|$)/) || [])[1] || 0);

async function search(query, start) {
  const url = `${HOST}/search/v1/cafearticle?query=${encodeURIComponent(query)}&display=100&start=${start}&sort=date&format=json`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(url, { headers: { 'X-NCP-APIGW-API-KEY-ID': ID, 'X-NCP-APIGW-API-KEY': SECRET }, signal: ctrl.signal });
    if (!res.ok) { const e = new Error(`HTTP ${res.status}`); e.status = res.status; throw e; }
    return await res.json();
  } finally { clearTimeout(t); }
}

function explain(e) {
  if (e.status === 401) return '네이버 API 키 인증 실패 — NAVER_API_HUB_CLIENT_ID / SECRET 값과 검색 API 이용 신청을 확인해 주세요';
  if (e.status === 429) return '오늘 네이버 검색 API 호출 한도 초과 — 내일 자동으로 다시 시작';
  if (e.status === 403) return '네이버 API 호출 거부(403) — 이용 신청 상태를 확인해 주세요';
  if (e.name === 'AbortError') return '네이버 API 응답 지연 — 다음 수집 때 다시 시도';
  return String(e.message || e).slice(0, 140);
}

/** cafe.json 을 쓰고, 수집 상태 표에 보여줄 요약을 돌려준다 */
export async function collectNaverCafe(cfg, outDir) {
  if (!cfg?.id) return null;
  const file = path.join(outDir, 'cafe.json');
  let prev = { items: [] };
  try { prev = JSON.parse(await fs.readFile(file, 'utf8')); } catch {}
  const cafe = { id: cfg.id, name: cfg.name, url: cfg.url };
  const base = { updated: new Date().toISOString(), source: '네이버 검색 API · 카페글 검색', cafe };

  if (!ID || !SECRET) {
    await fs.writeFile(file, JSON.stringify({ ...base, enabled: false, items: [] }));
    return { ok: true, warn: true, count: 0, note: '네이버 API 키 미설정 — 카페 링크만 표시' };
  }

  const mine = new RegExp(`cafe\\.naver\\.com/${cfg.id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[/?#]|$)`, 'i');
  const found = new Map();
  let calls = 0; let error = null; let cafename = '';
  const pages = cfg.pages || {};
  outer: for (const q of cfg.queries || []) {
    for (let p = 0; p < (pages[q] || 1); p++) {
      try {
        if (calls) await sleep(300);
        const j = await search(q, 1 + p * 100); calls++;
        for (const it of j.items || []) {
          if (!mine.test(it.cafeurl || '') && !mine.test(it.link || '')) continue;
          const link = String(it.link || '').replace(/^http:/, 'https:');
          if (!link || found.has(link)) continue;
          cafename ||= plain(it.cafename);
          found.set(link, { title: plain(it.title), description: plain(it.description), link, no: articleNo(link) });
        }
        if (!(j.items || []).length) break;
      } catch (e) {
        error = explain(e);
        console.warn(`[warn] naver-cafe "${q}": ${e.message}`);
        if (e.status === 401 || e.status === 429 || e.status === 403) break outer;
        break;
      }
    }
  }

  // 이전 결과와 합쳐 최신 글 번호 순으로, 최대 cfg.max 건 · 7일만 보관
  const now = Date.now();
  const merged = new Map();
  for (const it of [...found.values()]) merged.set(it.link, { ...it, seen: now });
  for (const it of prev.items || []) if (!merged.has(it.link) && now - (it.seen || 0) < 7 * 864e5) merged.set(it.link, it);
  const items = [...merged.values()].sort((a, b) => (b.no || 0) - (a.no || 0)).slice(0, cfg.max || 30);
  if (cafename) cafe.name = cafename;
  await fs.writeFile(file, JSON.stringify({ ...base, cafe, enabled: true, items }));
  console.log(`naver-cafe: ${found.size} found in ${calls} calls, ${items.length} kept`);
  const note = `이번 수집 ${found.size}건 · 호출 ${calls}회`;
  if (error && !found.size) return { ok: false, count: items.length, error, note };
  if (error) return { ok: true, warn: true, count: items.length, note: `${note} · ${error}` };
  return { ok: true, count: items.length, note };
}
