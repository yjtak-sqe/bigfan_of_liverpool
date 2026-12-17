// =====================================================================
//  한국어 변환 — ESPN(Opta) 영문 문자 중계·노트·포지션을 한국어로
//  ESPN 문장은 정해진 틀이 있어서 번역 API 없이 패턴으로 바꿉니다.
// =====================================================================
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase().replace(/&/g, 'and');
const clean = (alt) => String(alt || '').split('|')[0].replace(/ \?/g, ' ').replace(/[?()\\]/g, '').trim();
const LFC = 'liverpool';

let TEAM = new Map([[LFC, '리버풀']]);
let PLAYERS = [];

export function setDict(tactics) {
  TEAM = new Map([[LFC, '리버풀']]);
  for (const [en, ko] of Object.entries(tactics?.opponentsKo || {})) TEAM.set(fold(en), clean(ko));
  for (const [en, alias] of Object.entries(tactics?.opponentAliases || {})) {
    const ko = TEAM.get(fold(en));
    if (ko) for (const a of alias.split('|')) TEAM.set(fold(a), ko);
  }
  // displayKo: 화면 표기 전용 (뉴스 언급 집계에는 안 씀 — 예: Bradley 는 Barcola 기사와 헷갈려 집계에서 뺌)
  PLAYERS = Object.entries({ ...(tactics?.displayKo || {}), ...(tactics?.playersKo || {}) }).filter(([en]) => !en.startsWith('_')).map(([en, ko]) => {
    const k = fold(en).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return { end: new RegExp(`(^|\\s)${k}$`), any: new RegExp(`(^|\\s)${k}(\\s|$)`), ko: clean(ko) };
  });
}

export const teamKo = (name) => TEAM.get(fold(name)) || name || '';
export function playerKo(name, isLfc = true) {
  if (!name || !isLfc) return name || '';
  const f = fold(name);
  // 성(마지막 단어) 일치를 먼저 보고, 없으면 이름 안의 단어 일치 (예: Alisson Becker → 알리송)
  const hit = PLAYERS.find((p) => p.end.test(f)) || PLAYERS.find((p) => p.any.test(f));
  return hit ? hit.ko : name;
}
const isLfcTeam = (t) => fold(t) === LFC;

// 받침 여부로 조사 선택 (영문 이름이면 병기)
export function josa(word, withB, withoutB) {
  const c = String(word || '').trim().slice(-1);
  const code = c.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return word + ((code - 0xac00) % 28 ? withB : withoutB);
  return `${word}${withB}(${withoutB})`;
}

// ------------------------------------------------------------------ positions
const POS_KO = {
  G: '골키퍼', GK: '골키퍼', CD: '센터백', 'CD-L': '센터백', 'CD-R': '센터백', CB: '센터백', SW: '스위퍼',
  LB: '왼쪽 풀백', RB: '오른쪽 풀백', LWB: '왼쪽 윙백', RWB: '오른쪽 윙백',
  DM: '수비형 미드필더', 'DM-L': '수비형 미드필더', 'DM-R': '수비형 미드필더',
  CM: '중앙 미드필더', 'CM-L': '중앙 미드필더', 'CM-R': '중앙 미드필더', LM: '왼쪽 미드필더', RM: '오른쪽 미드필더',
  AM: '공격형 미드필더', 'AM-L': '왼쪽 2선', 'AM-R': '오른쪽 2선', LW: '왼쪽 윙어', RW: '오른쪽 윙어',
  F: '스트라이커', CF: '스트라이커', ST: '스트라이커', S: '스트라이커', 'CF-L': '투톱', 'CF-R': '투톱', LF: '투톱', RF: '투톱',
  SUB: '교체 명단', D: '수비수', M: '미드필더',
};
export const posKo = (p) => POS_KO[String(p || '').toUpperCase()] || p || '';

// ------------------------------------------------------------------ notes
export function noteKo(note) {
  if (!note) return '';
  return String(note).split(' · ').map((n) => {
    let m = n.match(/^(.+?) win (\d+)-(\d+) on penalties/i);
    if (m) return `승부차기 ${m[2]}-${m[3]}, ${teamKo(m[1])} 승리`;
    m = n.match(/^(.+?) (?:advance|win) (\d+)-(\d+) on aggregate/i);
    if (m) return `합계 ${m[2]}-${m[3]}, ${teamKo(m[1])} 진출`;
    m = n.match(/^(.+?) advance on away goals/i);
    if (m) return `원정 다득점으로 ${teamKo(m[1])} 진출`;
    if (/aggregate/i.test(n)) return n.replace(/aggregate/i, '합계');
    return n;
  }).join(' · ');
}

// ------------------------------------------------------------------ commentary phrases
const SHOT = [
  [/converts the penalty with a left footed shot/i, '페널티킥을 왼발로 성공'],
  [/converts the penalty with a right footed shot/i, '페널티킥을 오른발로 성공'],
  [/converts the penalty/i, '페널티킥 성공'],
  [/from a free kick with a left footed shot/i, '프리킥을 왼발로 직접 성공'],
  [/from a free kick with a right footed shot/i, '프리킥을 오른발로 직접 성공'],
  [/left footed shot/i, '왼발 슈팅'], [/right footed shot/i, '오른발 슈팅'], [/header/i, '헤더'],
];
const FROM = [
  [/from very close range/i, '골문 바로 앞에서'], [/from the centre of the box/i, '박스 중앙에서'],
  [/from outside the box/i, '박스 밖에서'], [/from the left side of the box/i, '박스 왼쪽에서'], [/from the right side of the box/i, '박스 오른쪽에서'],
  [/from the left side of the six yard box/i, '골 에어리어 왼쪽에서'], [/from the right side of the six yard box/i, '골 에어리어 오른쪽에서'],
  [/from the centre of the six yard box/i, '골 에어리어 중앙에서'], [/from a difficult angle on the left/i, '왼쪽 사각에서'], [/from a difficult angle on the right/i, '오른쪽 사각에서'],
  [/from long range on the left/i, '왼쪽 먼 거리에서'], [/from long range on the right/i, '오른쪽 먼 거리에서'], [/from more than \d+ yards/i, '먼 거리에서'], [/from long range/i, '먼 거리에서'],
];
const TO = [
  [/to the bottom left corner/i, '골문 왼쪽 아래'], [/to the bottom right corner/i, '골문 오른쪽 아래'],
  [/to the top left corner/i, '골문 왼쪽 위'], [/to the top right corner/i, '골문 오른쪽 위'],
  [/to the high centre of the goal/i, '골문 중앙 위'], [/to the centre of the goal/i, '골문 정중앙'],
  [/to the left/i, '골문 왼쪽'], [/to the right/i, '골문 오른쪽'],
];
const HOW = [
  [/with a cross/i, '크로스'], [/with a through ball/i, '스루패스'], [/with a headed pass/i, '헤더 패스'],
  [/following a fast break/i, '역습 상황'], [/following a corner/i, '코너킥 상황'], [/following a set piece situation/i, '세트피스 상황'],
];
const pick = (list, s) => (list.find(([re]) => re.test(s)) || [])[1] || '';
const REASON = [
  [/for a bad foul/i, '거친 파울'], [/for hand ball/i, '핸드볼'], [/for violent conduct/i, '폭력 행위'], [/for dissent/i, '판정 항의'],
  [/for time wasting/i, '시간 지연'], [/for simulation/i, '시뮬레이션(다이빙)'], [/for unsporting behaviour/i, '비신사적 행위'],
  [/for a dangerous/i, '위험한 플레이'], [/for excessive celebration/i, '과도한 세리머니'], [/delay/i, '경기 지연'],
];

function scoreLine(text) {
  const m = String(text).match(/(?:Goal!|\.|^)\s*([^.,]+?) (\d+), ([^.,]+?) (\d+)\./);
  return m ? `${teamKo(m[1].trim())} ${m[2]}-${m[4]} ${teamKo(m[3].trim())}` : '';
}
const teamOf = (text, name) => {
  // 선수 이름 표기가 문장과 조금 달라도(악센트 등) 되도록, 실패하면 문장 속 첫 '이름 (팀)' 사용
  const T = fold(text);
  const m = T.match(new RegExp(`${fold(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(([^)]+)\\)`)) || T.match(/[^.()]+? \(([^()]+)\)/);
  if (!m) return '';
  const orig = String(text).match(/\(([^()]+)\)/g)?.map((x) => x.slice(1, -1)).find((x) => fold(x) === m[1]);
  return orig || m[1];
};
// 점수 뒤 조사: 0(영)·3(삼)·6(육)으로 끝나면 '으로', 나머지는 '로'
const ro = (score) => (/[036]$/.test(String(score)) ? '으로' : '로');
const cardWho = (t) => {
  const m = String(t).match(/^(?:Second yellow card to )?(.+?) \(([^()]+)\)/);
  return m ? { name: m[1], team: m[2] } : null;
};

/**
 * ESPN keyEvent → { icon, text(한국어), kind }
 * kind: goal | card | sub | var | period | delay | other
 */
export function eventKo(e) {
  const t = String(e.text || '');
  const type = String(e.type || '').toLowerCase();
  const P = e.players || [];
  if (e.scoring || /^goal|penalty---scored|own-goal/.test(type)) {
    if (/own goal/i.test(t) || type === 'own-goal') {
      const m = t.match(/Own Goal by (.+?), (.+?)\./);
      const who = m ? m[1] : P[0];
      const team = m ? m[2] : '';
      return { icon: '⚽', kind: 'goal', text: `자책골 — ${playerKo(who, isLfcTeam(team))}${team ? ` (${teamKo(team)})` : ''}${scoreLine(t.replace(/^Own Goal by .+?, .+?\./, '')) ? ` · ${scoreLine(t.replace(/^Own Goal by .+?, .+?\./, ''))}` : ''}` };
    }
    const scorer = P[0] || '';
    const team = teamOf(t, scorer);
    const lfc = isLfcTeam(team);
    const shot = pick(SHOT, t);
    const from = /penalty|free kick/i.test(shot) ? '' : pick(FROM, t);
    const to = pick(TO, t.replace(/^.*?(?:shot|header)/i, ''));
    const am = t.match(/Assisted by (.+?)(?: with| following|\.|…|$)/);
    const assist = am ? am[1].trim() : (P[1] || '');
    const how = am ? pick(HOW, t.slice(t.indexOf('Assisted by'))) : pick(HOW, t);
    const parts = [[from, shot].filter(Boolean).join(' '), to].filter(Boolean).join(', ');
    return {
      icon: '⚽', kind: 'goal',
      text: `골! ${playerKo(scorer, lfc)}${team ? ` (${teamKo(team)})` : ''}${parts ? ` — ${parts}` : ''}${assist ? ` · 도움 ${playerKo(assist, lfc)}${how ? `(${how})` : ''}` : how ? ` · ${how}` : ''}${scoreLine(t) ? ` · ${scoreLine(t)}` : ''}`,
    };
  }
  if (/penalty/.test(type) && /miss|saved/i.test(`${type} ${t}`)) {
    const team = teamOf(t, P[0]);
    return { icon: /saved/i.test(`${type} ${t}`) ? '🧤' : '❌', kind: 'goal', text: `페널티킥 ${/saved/i.test(`${type} ${t}`) ? '선방에 막힘' : '실축'} — ${playerKo(P[0], isLfcTeam(team))}${team ? ` (${teamKo(team)})` : ''}` };
  }
  if (/substitution/.test(type)) {
    const m = t.match(/Substitution, (.+?)\. (.+?) replaces (.+?)\.?$/);
    const team = m ? m[1] : '';
    const lfc = isLfcTeam(team);
    const pin = m ? m[2] : P[0];
    const pout = m ? m[3].replace(/ because of an injury\.?$/i, '') : P[1];
    const inj = /because of an injury/i.test(t) ? ' (부상)' : '';
    return { icon: '🔁', kind: 'sub', text: `교체${team ? ` (${teamKo(team)})` : ''} — IN ${playerKo(pin, lfc)} ↔ OUT ${playerKo(pout, lfc)}${inj}`, in: pin, out: pout };
  }
  if (/red-card|yellow-card|card/.test(type)) {
    const second = /second yellow/i.test(t);
    const red = /red/.test(type) || second;
    const who = cardWho(t);
    const name = who?.name || P[0] || '';
    const team = who?.team || teamOf(t, name);
    const reason = pick(REASON, t);
    return { icon: red ? '🟥' : '🟨', kind: 'card', text: `${second ? '경고 누적 퇴장' : red ? '퇴장' : '경고'} — ${playerKo(name, isLfcTeam(team))}${team ? ` (${teamKo(team)})` : ''}${reason ? ` · ${reason}` : ''}` };
  }
  if (/var/.test(type) || /^VAR/i.test(t)) {
    let what = 'VAR 판독';
    if (/no goal|goal cancelled|disallowed/i.test(t)) what = 'VAR 판독 — 골 취소';
    else if (/goal awarded|goal confirmed|: goal/i.test(t)) what = 'VAR 판독 — 골 인정';
    else if (/no penalty|penalty cancelled/i.test(t)) what = 'VAR 판독 — 페널티킥 취소';
    else if (/penalty/i.test(t)) what = 'VAR 판독 — 페널티킥 선언';
    else if (/red card/i.test(t)) what = 'VAR 판독 — 퇴장 관련';
    return { icon: '📺', kind: 'var', text: what };
  }
  if (type === 'kickoff') return { icon: '▶️', kind: 'period', text: '킥오프' };
  if (type === 'halftime') return { icon: '⏸', kind: 'period', text: `전반 종료${scoreLine(t.replace(/^First Half ends,?\s*/i, 'x. ')) ? ` — ${scoreLine(t.replace(/^First Half ends,?\s*/i, 'x. '))}` : ''}` };
  if (type === 'start-2nd-half') return { icon: '▶️', kind: 'period', text: '후반 시작' };
  if (type === 'end-regular-time') return { icon: '⏹', kind: 'period', text: `정규 시간 종료${scoreLine(t.replace(/^Second Half ends,?\s*/i, 'x. ')) ? ` — ${scoreLine(t.replace(/^Second Half ends,?\s*/i, 'x. '))}` : ''}` };
  if (type === 'start-shootout') return { icon: '🎯', kind: 'period', text: '승부차기 시작' };
  if (type === 'end-match') return { icon: '🏁', kind: 'period', text: '경기 종료' };
  if (type === 'start-delay') {
    const m = t.match(/because of an injury (.+?) \((.+?)\)/);
    return { icon: '🩹', kind: 'delay', text: m ? `부상으로 경기 중단 — ${playerKo(m[1], isLfcTeam(m[2]))} (${teamKo(m[2])})` : '경기 중단' };
  }
  if (type === 'end-delay') return { icon: '▶️', kind: 'delay', text: '경기 재개' };
  return { icon: '•', kind: 'other', text: e.typeText || '' };
}

// ------------------------------------------------------------------ substitution times per player
export function subTimes(detail) {
  const map = new Map();
  for (const e of detail?.events || []) {
    if (!/substitution/i.test(e.type || '')) continue;
    const k = eventKo(e);
    if (k.in) map.set(fold(k.in), { ...(map.get(fold(k.in)) || {}), inMin: e.min, inFor: k.out });
    if (k.out) map.set(fold(k.out), { ...(map.get(fold(k.out)) || {}), outMin: e.min, outFor: k.in });
  }
  return (name) => map.get(fold(name)) || {};
}

// ------------------------------------------------------------------ Korean match recap (auto)
export function recapKo(m, d) {
  if (!m?.status?.completed || m.home.score == null) return '';
  const lfcS = m.isHome ? m.home.score : m.away.score;
  const oppS = m.isHome ? m.away.score : m.home.score;
  const opp = teamKo(m.opp.name) || m.opp.short;
  const where = m.isHome ? '안필드 홈 경기에서' : `${m.venue ? m.venue + '에서 열린 ' : ''}원정 경기에서`;
  let verdict;
  // 승부차기 결과는 노트("Liverpool win 6-5 on penalties")로도 판단
  const pens = String(m.note || '').match(/^(.+?) win \d+-\d+ on penalties/i);
  const result = lfcS === oppS && pens ? (/liverpool/i.test(pens[1]) ? 'W' : 'L') : m.result;
  if (result === 'W' && lfcS === oppS) verdict = `${josa(opp, '과', '와')} ${lfcS}-${oppS}${ro(oppS)} 비긴 뒤 승부차기에서 이겼다`;
  else if (result === 'L' && lfcS === oppS) verdict = `${josa(opp, '과', '와')} ${lfcS}-${oppS}${ro(oppS)} 비긴 뒤 승부차기에서 졌다`;
  else if (result === 'W') verdict = `${josa(opp, '을', '를')} ${lfcS}-${oppS}${ro(oppS)} 꺾었다`;
  else if (result === 'L') verdict = `${opp}에 ${lfcS}-${oppS}${ro(oppS)} 졌다`;
  else verdict = `${josa(opp, '과', '와')} ${lfcS}-${oppS}${ro(oppS)} 비겼다`;
  const goals = (d?.events || []).filter((e) => e.scoring || /^goal|penalty---scored|own-goal/.test(e.type || ''));
  const lfcId = m.isHome ? m.home.id : m.away.id;
  const isOwn = (e) => /own/.test(e.type || '') || /own goal/i.test(e.text || '');
  // 자책골은 상대 선수 이름이므로 한국어 표기 여부를 뒤집는다
  const fmt = (list, mine) => list.map((e) => `${playerKo(e.players[0] || '', isOwn(e) ? !mine : mine)}${isOwn(e) ? '(자책)' : /penalty/.test(e.type) ? '(PK)' : ''} ${e.min}`).join(', ');
  // 득점 팀은 문장 속 '(팀명)'으로 판단. 자책골은 그 선수의 상대 팀이 득점
  const scoredBy = (e) => {
    if (/own/.test(e.type || '') || /own goal/i.test(e.text || '')) {
      const t = (String(e.text).match(/Own Goal by .+?, (.+?)\./) || [])[1];
      return t ? (isLfcTeam(t) ? 'opp' : 'lfc') : (e.teamId === lfcId ? 'lfc' : 'opp');
    }
    const t = teamOf(e.text, e.players?.[0]);
    return t ? (isLfcTeam(t) ? 'lfc' : 'opp') : (e.teamId === lfcId ? 'lfc' : 'opp');
  };
  const lg = goals.filter((e) => scoredBy(e) === 'lfc');
  const og = goals.filter((e) => scoredBy(e) === 'opp');
  const stat = (k) => (d?.stats || []).find((s) => s.key === k);
  const side = m.isHome ? 'home' : 'away';
  const oside = m.isHome ? 'away' : 'home';
  const pos = stat('possessionPct'); const sh = stat('totalShots'); const sot = stat('shotsOnTarget');
  const reds = (d?.events || []).filter((e) => /red-card/.test(e.type || '') || /second yellow/i.test(e.text || ''));
  const lines = [`${m.compKo} ${where} 리버풀이 ${verdict}.`];
  if (lg.length || og.length) lines.push(`득점 — 리버풀: ${lg.length ? fmt(lg, true) : '없음'} / ${opp}: ${og.length ? fmt(og, false) : '없음'}`);
  if (pos || sh) lines.push(`점유율 ${pos ? `${Math.round(pos[side])}% : ${Math.round(pos[oside])}%` : '-'}, 슈팅 ${sh ? `${sh[side]} : ${sh[oside]}` : '-'}${sot ? ` (유효 ${sot[side]} : ${sot[oside]})` : ''}`);
  if (reds.length) lines.push(`퇴장 — ${reds.map((e) => { const w = cardWho(e.text) || { name: e.players[0], team: '' }; return `${playerKo(w.name, isLfcTeam(w.team))}${w.team ? `(${teamKo(w.team)})` : ''} ${e.min}`; }).join(', ')}`);
  return lines;
}

// ---- 부상·결장 (FPL 메모 → 한국어 + 예상 복귀일)
// FPL 메모 예: "Knee injury - Expected back 30 Dec", "Hamstring injury - Unknown return date",
//              "Knee injury - 50% chance of playing", "Suspended until 20 Dec"
const INJ_KO = [
  [/hamstring/i, '햄스트링'], [/knee/i, '무릎'], [/ankle/i, '발목'], [/foot|toe/i, '발'], [/achilles/i, '아킬레스건'],
  [/calf/i, '종아리'], [/thigh|quad/i, '허벅지'], [/groin|adductor/i, '사타구니'], [/hip/i, '고관절'], [/back/i, '허리'],
  [/shoulder/i, '어깨'], [/head|concussion/i, '머리·뇌진탕'], [/muscle|muscular/i, '근육'], [/illness|ill\b|virus/i, '질병'],
  [/knock/i, '타박상'], [/rib/i, '갈비뼈'], [/wrist|hand|finger/i, '손·손목'], [/leg/i, '다리'], [/fitness/i, '컨디션'],
];
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
function dateFrom(day, mon, baseIso) {
  const base = baseIso ? new Date(baseIso) : new Date();
  const m = MON[String(mon).slice(0, 3).toLowerCase()];
  if (m == null) return null;
  let d = new Date(Date.UTC(base.getUTCFullYear(), m, Number(day), 12));
  if (d.getTime() < base.getTime() - 30 * 864e5) d = new Date(Date.UTC(base.getUTCFullYear() + 1, m, Number(day), 12)); // 연말 → 다음 해
  return d;
}
/** @returns {{ kind:'injury'|'suspended'|'doubt'|'other', part, back: Date|null, unknown: boolean, chance: number|null }} */
export function injuryKo(news = '', newsAt = null, status = '') {
  const s = String(news);
  const part = (INJ_KO.find(([re]) => re.test(s.split(' - ')[0])) || [])[1] || null;
  const back = s.match(/(?:expected back|until|return(?:s)? on)\s+(\d{1,2})\s+([A-Za-z]{3,})/i);
  const chance = s.match(/(\d{1,3})%\s*chance/i);
  return {
    kind: /suspend/i.test(s) || status === 's' ? 'suspended' : chance ? 'doubt' : part || /injur/i.test(s) ? 'injury' : 'other',
    part,
    back: back ? dateFrom(back[1], back[2], newsAt) : null,
    unknown: /unknown return/i.test(s),
    chance: chance ? Number(chance[1]) : null,
  };
}
