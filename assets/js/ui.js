export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmt = (opts) => new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', ...opts });
const F_DATE = fmt({ month: 'numeric', day: 'numeric', weekday: 'short' });
const F_TIME = fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const F_FULL = fmt({ year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const kstDate = (iso) => F_DATE.format(new Date(iso));
export const kstTime = (iso) => F_TIME.format(new Date(iso));
export const kstFull = (iso) => F_FULL.format(new Date(iso));
export const kst = (iso) => `${kstDate(iso)} ${kstTime(iso)}`;

export function timeAgo(iso) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}일 전`;
  return kstDate(iso);
}

export const TIER = {
  official: '공식', t1: 'TIER 1', t2: 'TIER 2', t3: 'TIER 3', t4: 'TIER 4', fan: '팬 미디어', kr: '국내', community: '팬 여론', auto: '기타',
};
export const tierBadge = (t) => `<span class="tier t-${esc(t)}">${esc(TIER[t] || t)}</span>`;
export const KIND = {
  news: '뉴스', official: '공식', analysis: '분석', video: '영상', insider: '인사이더', pundit: '전문가', ratings: '평점', press: '기자회견',
  transfer: '이적', injury: '부상', tactics: '전술', report: '경기 리포트', rumour: '루머', community: '팬 여론',
};

export function toast(msg, ms = 4200) {
  const t = $('#toast');
  t.innerHTML = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}

export const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 불가 환경 */ } },
};

// ---- 자동 번역 (수집기가 Microsoft Translator 로 미리 번역해 둔 titleKo / summaryKo)
export const isKo = (s) => /[가-힣]/.test(s || '');
export const trLink = (text) => `https://translate.google.com/?sl=auto&tl=ko&op=translate&text=${encodeURIComponent(text)}`;
export const tTitle = (n) => n.titleKo || n.title;
export const tSummary = (n) => n.summaryKo || n.summary || '';
/** 번역본이 있으면 '원문 보기' 접이식, 없고 외국어면 구글 번역 링크 */
export function origToggle(n, { summary = false } = {}) {
  if (n.titleKo) {
    return `<details class="orig"><summary>자동 번역 · 원문 보기</summary><p lang="en">${esc(n.title)}</p>${summary && n.summary ? `<p lang="en">${esc(n.summary)}</p>` : ''}</details>`;
  }
  return '';
}
export function trFallback(n, { summary = false, label = '🌐 번역' } = {}) {
  if (n.titleKo || isKo(n.title)) return '';
  const text = summary ? `${n.title}\n\n${n.summary || ''}`.trim() : n.title;
  return `<a class="tr-link" href="${esc(trLink(text))}" target="_blank" rel="noopener">${label}</a>`;
}
export function reactItem(n) {
  const fb = trFallback(n, { label: '🌐 제목 번역' });
  return `<div class="react-item">${tierBadge(n.tier)} <a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(tTitle(n))}</a><small>${esc(n.source)} · ${timeAgo(n.published)}${fb ? ` · ${fb}` : ''}</small>${origToggle(n)}</div>`;
}

export function compClass(slug) { return slug === 'uefa.champions' ? 'ucl' : slug === 'eng.1' ? 'pl' : ''; }
export function teamLabel(t) { return esc(t?.short || t?.name || 'TBC'); }
