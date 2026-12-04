// 포메이션 피치 SVG — 리버풀은 아래에서 위로, 상대는 위에서 아래로 공격
import { esc } from './ui.js';
import { subTimes, playerKo } from './ko.js';

// [x%(왼→오, 자기 골대에서 바라본 기준), d%(자기 골라인 0 → 하프라인 100)]
const POS = {
  G: [50, 10], GK: [50, 10],
  RB: [86, 28], LB: [14, 28], RWB: [89, 46], LWB: [11, 46],
  'CD-R': [64, 20], 'CD-L': [36, 20], CD: [50, 20], CB: [50, 20], SW: [50, 13], 'CB-R': [66, 20], 'CB-L': [34, 20],
  DM: [50, 40], 'DM-R': [63, 40], 'DM-L': [37, 40], CDM: [50, 40],
  'CM-R': [68, 54], 'CM-L': [32, 54], CM: [50, 54],
  RM: [88, 60], LM: [12, 60],
  AM: [50, 72], 'AM-R': [72, 72], 'AM-L': [28, 72], CAM: [50, 72],
  RW: [85, 80], LW: [15, 80], RF: [66, 88], LF: [34, 88],
  F: [50, 90], CF: [50, 90], 'CF-R': [62, 90], 'CF-L': [38, 90], ST: [50, 90], S: [50, 90],
  D: [50, 22], M: [50, 55],
};

// 포지션 → 깊이(라인) 점수. ESPN은 포메이션마다 같은 자리를 다르게 부르기도 해서
// (예: 4-2-3-1 의 더블 피벗을 LM/RM 으로 표기) 깊이 순으로 정렬한 뒤 포메이션 숫자대로 줄을 나눈다.
const DEPTH = (pos) => {
  if (/^(G|GK)$/.test(pos)) return 0;
  if (/^(CD|CB|SW)/.test(pos)) return 1;
  if (/^(LB|RB)$/.test(pos)) return 1.1;
  if (/^(LWB|RWB)$/.test(pos)) return 1.5;
  if (/^(DM|CDM)/.test(pos)) return 2;
  if (/^(CM|LM|RM|M)/.test(pos)) return 3;
  if (/^(AM|CAM)/.test(pos)) return 4;
  if (/^(LW|RW)$/.test(pos)) return 4.5;
  return 5; // F, CF, ST, LF, RF, S
};
const LATERAL = (pos) => (POS[pos] ? POS[pos][0] : 50);

function layout(starters, formation) {
  const lines = String(formation || '').split('-').map(Number).filter((n) => n > 0);
  const total = lines.reduce((a, b) => a + b, 0);
  const keyed = starters.map((p) => ({ p, pos: (p.pos || '').toUpperCase() }));
  const gk = keyed.filter((k) => DEPTH(k.pos) === 0);
  const out = keyed.filter((k) => DEPTH(k.pos) !== 0);
  if (lines.length >= 2 && total === out.length && gk.length <= 1) {
    out.sort((a, b) => DEPTH(a.pos) - DEPTH(b.pos) || (a.p.place ?? 0) - (b.p.place ?? 0));
    const pts = gk.map((k) => ({ p: k.p, x: 50, d: 7, gk: true }));
    let i = 0;
    lines.forEach((n, li) => {
      const row = out.slice(i, i + n).sort((a, b) => LATERAL(a.pos) - LATERAL(b.pos));
      i += n;
      const width = n === 1 ? 0 : Math.min(80, 22 * (n - 1));
      const d = lines.length === 1 ? 50 : 25 + (li * 62) / (lines.length - 1);
      row.forEach((k, j) => pts.push({ p: k.p, x: n === 1 ? 50 : 50 - width / 2 + (j * width) / (n - 1), d }));
    });
    return pts;
  }
  // 포메이션 정보가 맞지 않으면 포지션 표기 기준 절대 좌표로 배치
  const used = new Map();
  return keyed.map(({ p, pos }) => {
    const base = POS[pos] || [50, 50];
    const k = base.join(',');
    const n = used.get(k) || 0;
    used.set(k, n + 1);
    const shift = n === 0 ? 0 : (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 16;
    return { p, x: Math.max(6, Math.min(94, base[0] + shift)), d: base[1] };
  });
}

export function pitchSVG(detail, lfcSide) {
  const W = 68, H = 105;
  const oppSide = lfcSide === 'home' ? 'away' : 'home';
  const lfc = (detail?.lineups?.[lfcSide] || []).filter((p) => p.starter);
  const opp = (detail?.lineups?.[oppSide] || []).filter((p) => p.starter);
  if (!lfc.length) return '<div class="empty">라인업 데이터가 아직 없어요.</div>';
  const fL = detail.formations?.[lfcSide] || '';
  const fO = detail.formations?.[oppSide] || '';
  const half = H / 2 - 2;
  const subOf = subTimes(detail);
  const node = (pt, mine) => {
    const X = mine ? (pt.x / 100) * W : W - (pt.x / 100) * W;
    const Y = mine ? H - 2 - (pt.d / 100) * half : 2 + (pt.d / 100) * half;
    const ko = mine ? playerKo(pt.p.name, true) : '';
    const name = ko && ko !== pt.p.name ? ko : pt.p.last || (pt.p.short || pt.p.name || '').split(' ').slice(-1)[0];
    const outMin = subOf(pt.p.name).outMin;
    const goal = pt.p.g > 0 ? `<text x="${X + 3.2}" y="${Y - 2.2}" font-size="3" text-anchor="middle">⚽</text>` : '';
    return `<g>
      <circle cx="${X}" cy="${Y}" r="3.1" fill="${mine ? '#c8102e' : '#1d2430'}" stroke="${mine ? '#fff' : '#9aa3af'}" stroke-width="0.5"/>
      <text x="${X}" y="${Y + 1.05}" font-size="2.7" font-weight="700" fill="#fff" text-anchor="middle">${esc(pt.p.jersey ?? '')}</text>
      <text x="${pt.gk ? X + 4.2 : X}" y="${pt.gk ? Y + 0.9 : Y + 6}" font-size="2.3" fill="${mine ? '#fff' : '#cfd5dd'}" text-anchor="${pt.gk ? 'start' : 'middle'}" paint-order="stroke" stroke="rgba(0,0,0,.55)" stroke-width="0.6">${esc(name)}</text>
      ${goal}${pt.p.subOut || outMin ? `<text x="${X - 3.4}" y="${Y - 2.4}" font-size="2.1" font-weight="700" fill="#ffd2d6" text-anchor="end" paint-order="stroke" stroke="rgba(0,0,0,.5)" stroke-width="0.5">↓${esc(outMin || '')}</text>` : ''}
    </g>`;
  };
  const stripes = Array.from({ length: 10 }, (_, i) => `<rect x="0" y="${(i * H) / 10}" width="${W}" height="${H / 10}" fill="${i % 2 ? '#0f5a2e' : '#0c4d27'}"/>`).join('');
  return `<svg class="pitch-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="선발 포메이션">
    ${stripes}
    <g fill="none" stroke="rgba(255,255,255,.55)" stroke-width="0.35">
      <rect x="1" y="1" width="${W - 2}" height="${H - 2}"/>
      <line x1="1" y1="${H / 2}" x2="${W - 1}" y2="${H / 2}"/><circle cx="${W / 2}" cy="${H / 2}" r="9.15"/>
      <rect x="${W / 2 - 20.16}" y="1" width="40.32" height="16.5"/><rect x="${W / 2 - 9.16}" y="1" width="18.32" height="5.5"/>
      <rect x="${W / 2 - 20.16}" y="${H - 17.5}" width="40.32" height="16.5"/><rect x="${W / 2 - 9.16}" y="${H - 6.5}" width="18.32" height="5.5"/>
    </g>
    <text x="2.5" y="${H - 2.6}" font-size="2.2" font-weight="700" fill="#fff" opacity=".9">LIVERPOOL ${esc(fL)}</text>
    <text x="2.5" y="4.6" font-size="2.2" font-weight="700" fill="#fff" opacity=".9">${esc((detail[oppSide]?.short || '').toUpperCase())} ${esc(fO)}</text>
    ${layout(opp, fO).map((p) => node(p, false)).join('')}
    ${layout(lfc, fL).map((p) => node(p, true)).join('')}
  </svg>`;
}
