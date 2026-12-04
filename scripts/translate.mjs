// Microsoft Translator(Azure) 로 영어 기사 제목·요약을 한국어로 번역해 둔다.
// - 키(MS_TRANSLATOR_KEY)가 없으면 아무것도 하지 않고, 페이지는 원문 + 번역 링크를 보여준다.
// - 한 번 번역한 문장은 translations.json(data 브랜치)에 캐시해 다시 번역하지 않는다.
// - 무료 등급(F0) 한도: 월 200만 자, 시간당 200만 자(분당 약 3.3만 자로 고르게) → 월·회차 상한을 두고 천천히 보낸다.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const ENDPOINT = (process.env.MS_TRANSLATOR_ENDPOINT || 'https://api.cognitive.microsofttranslator.com').replace(/\/$/, '');
const KEY = (process.env.MS_TRANSLATOR_KEY || '').trim();
const REGION = (process.env.MS_TRANSLATOR_REGION || '').trim();
const MONTHLY_LIMIT = Number(process.env.MS_TRANSLATOR_MONTHLY_LIMIT || 1_900_000); // 무료 200만 자보다 조금 낮게
const RUN_LIMIT = Number(process.env.MS_TRANSLATOR_RUN_LIMIT || 40_000); // 한 번 수집할 때 최대
const BATCH_CHARS = 8000;
const BATCH_ITEMS = 100;
const GAP_MS = Number(process.env.MS_TRANSLATOR_GAP_MS ?? 20_000); // 분당 3.3만 자를 넘지 않게
const HANGUL = /[가-힣]/;
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const translatorEnabled = () => !!KEY;

// 선수·상대팀 이름은 사이트 표기(tactics.json)대로 옮기도록 '동적 사전' 마크업으로 감싼다.
const SKIP = new Set(['Inter', 'Lens']); // 일반 단어와 헷갈리는 이름
export function buildDictionary(tac) {
  const map = new Map();
  const add = (en, koPattern) => {
    if (!en || SKIP.has(en)) return;
    const ko = String(koPattern).split('|')[0].replace(/ \?/g, '').replace(/[\\^$*+?()[\]{}]/g, '').trim();
    if (ko) map.set(en.toLowerCase(), { en, ko });
  };
  for (const [en, ko] of Object.entries(tac.playersKo || {})) add(en, ko);
  for (const [en, ko] of Object.entries(tac.opponentsKo || {})) add(en, ko);
  add('Iraola', '이라올라'); // 리버풀·안필드는 번역기가 잘 옮기므로 넣지 않음 (마크업도 글자 수에 포함돼 한도를 씀)
  const keys = [...map.values()].map((v) => v.en).sort((a, b) => b.length - a.length);
  // 대소문자는 첫 글자만 느슨하게 (van Dijk / Van Dijk)
  const alt = keys.map((k) => `[${k[0].toUpperCase()}${k[0].toLowerCase()}]${escapeRe(k.slice(1)).replace(/ /g, '\\s+')}`).join('|');
  const rx = keys.length ? new RegExp(`(?<![A-Za-z])(${alt})(?![A-Za-z])`, 'g') : null;
  return { rx, lookup: (m) => map.get(m.toLowerCase().replace(/\s+/g, ' '))?.ko };
}
export function markup(text, dict) {
  const t = fold(text).replace(/[<>]/g, ' ');
  if (!dict?.rx) return t;
  return t.replace(dict.rx, (m) => {
    const ko = dict.lookup(m);
    return ko ? `<mstrans:dictionary translation="${ko}">${m}</mstrans:dictionary>` : m;
  });
}
const clean = (s) => String(s || '').replace(/<\/?mstrans[^>]*>/g, '').replace(/\s{2,}/g, ' ').trim();

async function callApi(texts, from) {
  const url = `${ENDPOINT}/translate?api-version=3.0&to=ko${from ? `&from=${from}` : ''}`;
  const headers = { 'Ocp-Apim-Subscription-Key': KEY, 'Content-Type': 'application/json; charset=UTF-8', 'X-ClientTraceId': crypto.randomUUID() };
  if (REGION && REGION.toLowerCase() !== 'global') headers['Ocp-Apim-Subscription-Region'] = REGION;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(texts.map((Text) => ({ Text }))), signal: ctrl.signal });
    if (!res.ok) {
      let code = res.status; let msg = '';
      try { const j = await res.json(); code = j?.error?.code ?? code; msg = j?.error?.message ?? ''; } catch {}
      const e = new Error(`HTTP ${res.status} (${code}) ${msg}`.trim());
      e.status = res.status; e.code = code;
      throw e;
    }
    const metered = Number(res.headers.get('x-metered-usage'));
    const out = await res.json();
    return { texts: out.map((r) => clean(r?.translations?.[0]?.text)), metered: Number.isFinite(metered) && metered > 0 ? metered : texts.reduce((a, s) => a + s.length, 0) };
  } finally { clearTimeout(t); }
}

function explain(e) {
  if (e.status === 401) return '번역 키 인증 실패 — MS_TRANSLATOR_KEY / MS_TRANSLATOR_REGION 값을 확인해 주세요';
  if (e.status === 403 && e.code === 403001) return '이번 달 무료 번역 한도 소진 — 다음 달까지 원문 표시';
  if (e.status === 403) return `번역 요청 거부(${e.code}) — Azure 포털에서 번역 리소스 상태를 확인해 주세요`;
  if (e.status === 429) return '잠시 번역 요청이 많음 — 다음 수집 때 이어서 번역';
  if (e.name === 'AbortError') return '번역 서버 응답 지연 — 다음 수집 때 다시 시도';
  return String(e.message || e).slice(0, 140);
}

/**
 * items 에 titleKo / summaryKo 를 채운다 (제자리 수정).
 * @returns 수집 상태 표에 보여줄 요약 { ok, count, note, error, warn }
 */
export async function translateNews(items, { outDir, tac }) {
  const cachePath = path.join(outDir, 'translations.json');
  let cache = { month: '', used: 0, map: {} };
  try { cache = { ...cache, ...JSON.parse(await fs.readFile(cachePath, 'utf8')) }; } catch {}
  const month = new Date().toISOString().slice(0, 7);
  if (cache.month !== month) { cache.month = month; cache.used = 0; cache.exhausted = false; }

  // 1) 번역이 필요한 문장 모으기 (최신 기사부터)
  const jobs = []; // { key, text, from }
  const need = (s) => s && !HANGUL.test(s);
  const keyOf = (s) => hash(fold(s).trim());
  for (const it of items) {
    if (it.lang === 'ko' || !need(it.title)) continue;
    for (const field of ['title', 'summary']) {
      const s = it[field];
      if (!need(s) || (field === 'summary' && fold(s).trim() === fold(it.title).trim())) continue;
      const k = keyOf(s);
      if (!cache.map[k] && !jobs.some((j) => j.key === k)) jobs.push({ key: k, text: s, from: /^[a-z]{2}$/.test(it.lang || '') ? it.lang : '' });
    }
  }

  // 2) 번역 (키가 있고 한도가 남았을 때만)
  let translated = 0; let error = null; let sent = 0;
  if (KEY && jobs.length && !cache.exhausted) {
    const dict = buildDictionary(tac);
    const byLang = {};
    for (const j of jobs) (byLang[j.from] ||= []).push(j);
    outer: for (const [from, list] of Object.entries(byLang)) {
      let i = 0;
      while (i < list.length) {
        const batch = []; let chars = 0;
        while (i < list.length && batch.length < BATCH_ITEMS) {
          const txt = markup(list[i].text, dict);
          if (batch.length && chars + txt.length > BATCH_CHARS) break;
          batch.push({ ...list[i], txt }); chars += txt.length; i++;
        }
        if (sent + chars > RUN_LIMIT || cache.used + chars > MONTHLY_LIMIT) {
          if (cache.used + chars > MONTHLY_LIMIT) cache.exhausted = true;
          break outer;
        }
        if (sent > 0 && GAP_MS > 0) await sleep(GAP_MS);
        try {
          const r = await callApi(batch.map((b) => b.txt), from);
          batch.forEach((b, n) => { if (r.texts[n]) { cache.map[b.key] = r.texts[n]; translated++; } });
          cache.used += r.metered; sent += chars;
        } catch (e) {
          error = explain(e);
          if (e.status === 403 && e.code === 403001) cache.exhausted = true;
          console.warn(`[warn] translate: ${e.message}`);
          break outer;
        }
      }
    }
  }

  // 3) 캐시를 기사에 적용 + 지금 기사에 쓰이지 않는 캐시는 정리
  const used = new Set();
  let withKo = 0;
  for (const it of items) {
    if (it.lang === 'ko' || !need(it.title)) continue;
    const tk = keyOf(it.title);
    if (cache.map[tk]) { it.titleKo = cache.map[tk]; used.add(tk); withKo++; }
    if (need(it.summary)) {
      const sk = keyOf(it.summary);
      if (cache.map[sk]) { it.summaryKo = cache.map[sk]; used.add(sk); }
    }
  }
  for (const k of Object.keys(cache.map)) if (!used.has(k)) delete cache.map[k];
  await fs.writeFile(cachePath, JSON.stringify(cache));

  const pending = jobs.length - translated;
  if (!KEY) return { ok: true, warn: true, count: withKo, note: '번역 키 미설정 — 원문 표시 중' };
  const note = `이번 달 ${cache.used.toLocaleString('en-US')}자 사용${pending > 0 ? ` · 대기 ${pending}건` : ''}`;
  if (error) return { ok: false, count: withKo, error, note };
  if (cache.exhausted) return { ok: true, warn: true, count: withKo, note: `월 한도 도달 — ${note}` };
  console.log(`translate: +${translated} (${withKo} items in Korean, ${cache.used} chars this month)`);
  return { ok: true, count: withKo, note };
}
