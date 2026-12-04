// 스쿼드 스탯 — 포지션별 탭 (골키퍼 · 수비수 · 미드필더 · 공격수)
// 데이터: FPL(프리미어리그 판타지 공식) + ESPN 시즌 누적 기록 (p.es). 모두 프리미어리그 경기 기준.
// 포지션(p.pos)은 수집기에서 ESPN 스쿼드 구분 기준으로 정함 → 윙어는 공격수 탭
import { $, esc, store } from './ui.js';
import { playerKo } from './ko.js';

const E = (p, k) => p.es?.[k] ?? null;
const sum = (...v) => (v.every((x) => x == null) ? null : v.reduce((a, x) => a + (x || 0), 0));
const per90 = (v, min) => (v != null && min >= 90 ? (v / min) * 90 : null);
const pct = (a, b, minAtt = 1) => (a != null && b != null && b >= minAtt ? (a / b) * 100 : null);
const rec = (p) => p.rec ?? E(p, 'erec');
const defActs = (p) => sum(E(p, 'tw'), E(p, 'int'), E(p, 'clr'), E(p, 'blk'));
const savePct = (p) => (p.sv != null && p.gc != null ? pct(p.sv, p.sv + p.gc, 5) : null);
const xgcDiff = (p) => (p.xgc != null && p.min >= 90 ? p.xgc - (p.gc || 0) : null);
const finishing = (p) => (p.xg != null && p.min >= 90 ? (p.g || 0) - p.xg : null);

// 형식: i 정수 · d1/d2 소수 · p 퍼센트 · s2 부호 있는 소수
const FMT = {
  i: (v) => String(Math.round(v)),
  d1: (v) => v.toFixed(1),
  d2: (v) => v.toFixed(2),
  p: (v) => `${Math.round(v)}%`,
  s2: (v) => `${v > 0 ? '+' : ''}${v.toFixed(2)}`,
};

// 공통 앞 열
const BASE = [
  { k: 'app', l: '출전', d: '교체 출전 포함 경기 수 (ESPN)', v: (p) => E(p, 'app') ?? p.starts, f: 'i' },
  { k: 'min', l: '시간', d: '출전 시간(분)', v: (p) => p.min, f: 'i' },
];
const C = {
  g: { k: 'g', l: '골', v: (p) => p.g, f: 'i' },
  a: { k: 'a', l: '도움', v: (p) => p.a, f: 'i' },
  ga90: { k: 'ga90', l: '공격P/90', d: '90분당 골+도움', v: (p) => per90(sum(p.g, p.a), p.min), f: 'd2' },
  xg: { k: 'xg', l: 'xG', d: '기대 득점 — 슈팅 위치·상황으로 본 "들어갔어야 할" 골 수', v: (p) => p.xg, f: 'd2' },
  xa: { k: 'xa', l: 'xA', d: '기대 도움 — 내 패스를 받은 슈팅들의 xG 합', v: (p) => p.xa, f: 'd2' },
  kp: { k: 'kp', l: '키패스', d: '바로 슈팅으로 이어진 패스', v: (p) => E(p, 'kp'), f: 'i' },
  bcc: { k: 'bcc', l: '빅찬스 생성', d: '1대1처럼 확실한 득점 기회를 만들어 준 패스', v: (p) => E(p, 'bcc'), f: 'i' },
  passPct: { k: 'passPct', l: '패스 성공률', d: '성공한 패스 ÷ 시도한 패스 (시도 20회 이상)', v: (p) => pct(E(p, 'pa'), E(p, 'pt'), 20), f: 'p' },
  lbPct: { k: 'lbPct', l: '롱볼 성공률', d: '정확히 연결된 롱볼 비율 (시도 10회 이상)', v: (p) => pct(E(p, 'lba'), E(p, 'lbt'), 10), f: 'p' },
  tba: { k: 'tba', l: '스루패스', d: '수비 사이로 찔러 성공한 패스 수', v: (p) => E(p, 'tba'), f: 'i' },
  prgc: { k: 'prgc', l: '전진 운반', d: '공을 몰고 상대 골문 쪽으로 크게 전진한 횟수', v: (p) => E(p, 'prgc'), f: 'i' },
  rec: { k: 'rec', l: '볼 회수', d: '흘러나온 공을 따내 소유를 되찾은 횟수', v: rec, f: 'i' },
  tw: { k: 'tw', l: '태클 성공', d: '공을 따낸 태클 수', v: (p) => E(p, 'tw'), f: 'i' },
  int: { k: 'int', l: '인터셉트', d: '상대 패스를 끊어낸 횟수', v: (p) => E(p, 'int'), f: 'i' },
  clr: { k: 'clr', l: '클리어', d: '위험 지역에서 걷어낸 횟수', v: (p) => E(p, 'clr'), f: 'i' },
  blk: { k: 'blk', l: '슈팅 블록', d: '몸으로 막아낸 상대 슈팅', v: (p) => E(p, 'blk'), f: 'i' },
  def90: { k: 'def90', l: '수비 액션/90', d: '90분당 태클 성공+인터셉트+클리어+블록', v: (p) => per90(defActs(p), p.min), f: 'd1' },
  duelPct: { k: 'duelPct', l: '듀얼 승률', d: '공중·지상 경합에서 이긴 비율 (10회 이상)', v: (p) => pct(E(p, 'dw'), E(p, 'duel'), 10), f: 'p' },
  cra: { k: 'cra', l: '크로스 성공', d: '동료에게 정확히 연결된 크로스 수', v: (p) => E(p, 'cra'), f: 'i' },
  cs: { k: 'cs', l: '클린시트', d: '무실점 경기 (FPL 기준: 60분 이상 뛰고 무실점)', v: (p) => p.cs, f: 'i' },
  yc: { k: 'yc', l: '경고', v: (p) => p.yc, f: 'i' },
};

export const TABS = [
  {
    id: 'GK', label: '골키퍼', icon: '🧤',
    sort: 'min',
    cols: [
      ...BASE,
      { k: 'gc', l: '실점', v: (p) => p.gc, f: 'i' },
      C.cs,
      { k: 'sv', l: '선방', v: (p) => p.sv, f: 'i' },
      { k: 'svPct', l: '선방률', d: '선방 ÷ (선방+실점) — 유효슈팅 중 막아낸 비율', v: savePct, f: 'p' },
      { k: 'bcs', l: '빅찬스 선방', d: '1대1 같은 결정적 기회를 막아낸 횟수', v: (p) => E(p, 'bcs'), f: 'i' },
      { k: 'xgc', l: 'xGC', d: '기대 실점 — 상대 슈팅의 질로 본 "먹었어야 할" 골 수', v: (p) => p.xgc, f: 'd2' },
      { k: 'xgcd', l: '실점 방어', d: 'xGC − 실점. 플러스(+)면 기대보다 덜 먹었다는 뜻 (선방 기여)', v: xgcDiff, f: 's2' },
      { k: 'pks', l: 'PK 선방', d: '막아낸 페널티킥 / 맞이한 페널티킥', v: (p) => E(p, 'pks') ?? p.ps, f: 'i', t: (p) => (E(p, 'pkf') != null ? `${E(p, 'pks') ?? 0}/${E(p, 'pkf')}` : null) },
      { ...C.passPct, d: '빌드업 — 성공한 패스 ÷ 시도한 패스 (시도 20회 이상)' },
      { k: 'lba', l: '롱볼 성공', d: '정확히 연결된 롱 킥·롱 패스 수', v: (p) => E(p, 'lba'), f: 'i' },
      C.lbPct,
      { k: 'ccl', l: '크로스 처리', d: '날아온 크로스를 잡아낸 횟수', v: (p) => E(p, 'ccl'), f: 'i' },
      { k: 'pun', l: '펀칭', v: (p) => E(p, 'pun'), f: 'i' },
      C.yc,
    ],
    leaders: [['cs', '클린시트'], ['sv', '선방'], ['svPct', '선방률'], ['xgcd', '실점 방어']],
  },
  {
    id: 'DEF', label: '수비수', icon: '🛡️',
    sort: 'min',
    cols: [...BASE, C.g, C.a, C.cs, C.tw, C.int, C.clr, C.blk, C.rec, C.def90, C.duelPct, C.passPct, C.lbPct, C.cra, C.prgc, C.yc],
    leaders: [['def90', '수비 액션/90'], ['rec', '볼 회수'], ['duelPct', '듀얼 승률'], ['ga', '공격 포인트']],
  },
  {
    id: 'MID', label: '미드필더', icon: '🎯',
    sort: 'ga90',
    cols: [...BASE, C.g, C.a, C.ga90, C.xg, C.xa, C.kp, C.bcc, C.passPct, C.tba, C.prgc, C.rec, C.tw, C.int, C.duelPct, C.yc],
    leaders: [['ga', '공격 포인트'], ['kp', '키패스'], ['passPct', '패스 성공률'], ['rec', '볼 회수']],
  },
  {
    id: 'FWD', label: '공격수·윙어', icon: '⚽',
    sort: 'g',
    cols: [
      ...BASE, C.g, C.a,
      { k: 'g90', l: '골/90', d: '90분당 골', v: (p) => per90(p.g, p.min), f: 'd2' },
      C.xg,
      { k: 'fin', l: '결정력', d: '골 − xG. 플러스(+)면 기대보다 더 넣었다는 뜻', v: finishing, f: 's2' },
      { k: 'sh', l: '슈팅', v: (p) => E(p, 'sh'), f: 'i' },
      { k: 'sot', l: '유효슈팅', d: '골문 안으로 향한 슈팅', v: (p) => E(p, 'sot'), f: 'i' },
      { k: 'sotPct', l: '유효슈팅률', d: '유효슈팅 ÷ 슈팅 (5회 이상)', v: (p) => pct(E(p, 'sot'), E(p, 'sh'), 5), f: 'p' },
      { k: 'bcm', l: '빅찬스 놓침', d: '확실한 기회를 골로 연결하지 못한 횟수', v: (p) => E(p, 'bcm'), f: 'i' },
      { k: 'tib', l: '박스 안 터치', d: '상대 페널티 박스 안에서 공을 만진 횟수', v: (p) => E(p, 'tib'), f: 'i' },
      C.kp, C.xa, C.duelPct,
      { k: 'off', l: '오프사이드', v: (p) => E(p, 'off'), f: 'i' },
      { k: 'pkg', l: 'PK 골', v: (p) => E(p, 'pkg'), f: 'i' },
    ],
    leaders: [['g', '골'], ['xg', 'xG'], ['fin', '결정력'], ['sot', '유효슈팅']],
  },
];
// 리더 카드에서만 쓰는 지표
const EXTRA = { ga: { k: 'ga', l: '공격 포인트', v: (p) => sum(p.g, p.a), f: 'i' } };
// 비율 지표는 출전 시간이 적으면 순위에서 빼기 (리더 카드)
const MIN_FOR_RATE = 270;
const RATE_KEYS = new Set(['svPct', 'xgcd', 'def90', 'duelPct', 'passPct', 'lbPct', 'ga90', 'g90', 'fin', 'sotPct']);

const KEY = 'bfl.statsTab.v1';
const st = { tab: store.get(KEY, 'MID'), sort: {} };

const shown = (c, p) => {
  if (c.t) { const t = c.t(p); if (t != null) return t; }
  const v = c.v(p);
  return v == null || Number.isNaN(v) ? '-' : FMT[c.f || 'i'](v);
};
// 한글 표기(tactics.json 사전)가 있으면 한글, 없으면 FPL 표기
const koName = (p) => { const a = playerKo(p.full || p.name, true); return a !== (p.full || p.name) ? a : playerKo(p.name, true); };
const nameCell = (p) => {
  const ko = koName(p);
  const sub = ko !== p.name ? `<small>${esc(p.name)}</small>` : '';
  return `<span class="av">${esc(p.jersey ?? p.name?.[0] ?? '')}</span><span class="pn">${esc(ko)}${sub}</span>${p.status && p.status !== 'a' ? ' <span title="결장/불확실">🩹</span>' : ''}`;
};

export function renderSquad(P) {
  const tab = TABS.find((t) => t.id === st.tab) || TABS[2];
  $('#statTabs').innerHTML = TABS.map((t) => `<button class="chip ${t.id === tab.id ? 'on' : ''}" data-stab="${t.id}">${t.icon} ${t.label}<span class="n">${P.filter((p) => p.pos === t.id).length}</span></button>`).join('');
  const rows = P.filter((p) => p.pos === tab.id);
  const sort = st.sort[tab.id] || { k: tab.sort, dir: -1 };
  const col = tab.cols.find((c) => c.k === sort.k) || tab.cols[1];
  // 뛴 선수 먼저, 그 안에서 선택한 지표 순 (값 없는 선수는 아래로)
  rows.sort((a, b) => {
    if (!!a.min !== !!b.min) return a.min ? -1 : 1;
    const x = col.v(a); const y = col.v(b);
    if (x == null && y == null) return (b.min || 0) - (a.min || 0);
    if (x == null) return 1; if (y == null) return -1;
    return (x - y) * sort.dir;
  });

  // 리더 카드
  const all = { ...Object.fromEntries(tab.cols.map((c) => [c.k, c])), ...EXTRA };
  $('#leaders').innerHTML = tab.leaders.map(([k, label]) => {
    const c = all[k];
    const pool = rows.filter((p) => c.v(p) != null && (!RATE_KEYS.has(k) || p.min >= MIN_FOR_RATE));
    const best = pool.sort((a, b) => c.v(b) - c.v(a))[0];
    if (!best) return `<div class="leader"><div class="lb">${esc(label)}</div><div class="vv">-</div><div class="nm">기록 대기</div></div>`;
    return `<div class="leader"><div class="lb">${esc(label)}</div><div class="vv">${esc(shown(c, best))}</div><div class="nm">${esc(koName(best))}</div><div class="jersey">${esc(best.jersey ?? '')}</div></div>`;
  }).join('');

  // 표
  $('#playerTable').innerHTML = `<thead><tr><th class="name-col">선수</th>${tab.cols.map((c) => `<th data-sort="${c.k}" class="num ${c.k === col.k ? 'sorted' : ''}" ${c.d ? `title="${esc(c.d)}"` : ''}>${esc(c.l)}${c.k === col.k ? (sort.dir < 0 ? ' ▼' : ' ▲') : ''}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((p) => `<tr class="${p.min ? '' : 'dim'}"><td class="name-col">${nameCell(p)}</td>${tab.cols.map((c) => `<td class="num ${c.k === col.k ? 'sorted' : ''}">${esc(shown(c, p))}</td>`).join('')}</tr>`).join('') || `<tr><td class="empty" colspan="${tab.cols.length + 1}">이 포지션 선수 데이터가 없어요.</td></tr>`}</tbody>`;

  // 용어 풀이
  $('#statLegend').innerHTML = `<b>${tab.icon} ${tab.label} 지표 풀이</b>${tab.cols.filter((c) => c.d).map((c) => `<span><em>${esc(c.l)}</em> ${esc(c.d)}</span>`).join('')}<span><em>-</em> 기록이 없거나 표본이 너무 적음 · 비율 지표 1위 카드는 ${MIN_FOR_RATE}분 이상 뛴 선수만</span>`;
}

export function bindSquad(rerender) {
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-stab]');
    if (t) { st.tab = t.dataset.stab; store.set(KEY, st.tab); rerender(); return; }
    const th = e.target.closest('#playerTable th[data-sort]');
    if (th) {
      const k = th.dataset.sort; const cur = st.sort[st.tab] || { k: (TABS.find((x) => x.id === st.tab) || {}).sort, dir: -1 };
      st.sort[st.tab] = { k, dir: cur.k === k ? -cur.dir : -1 };
      rerender();
    }
  });
}
