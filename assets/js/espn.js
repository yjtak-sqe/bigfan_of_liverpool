// ESPN 데이터 정리 — 수집기(scripts/collect.mjs, Node)와 페이지(브라우저)가 함께 씀.
// 그래서 여기엔 DOM이나 Node 전용 기능을 쓰지 않는다. (fetch 는 부르는 쪽에서)
export const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
export const ESPN_V2 = 'https://site.api.espn.com/apis/v2/sports/soccer';

export const num = (v) => { if (v == null || v === '') return null; const n = Number(String(v).replace('%', '')); return Number.isFinite(n) ? n : null; };
const clip = (s, n = 220) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
function scoreOf(s) { if (s == null) return null; if (typeof s === 'object') return num(s.displayValue ?? s.value); return num(s); }

/** 팀 일정의 경기 하나 → 사이트 경기 객체. ctx = { team: ESPN 팀 id, comps: { slug: { ko, short } } } */
export function normEvent(ev, slugHint, { team, comps = {} }) {
  const c = ev.competitions?.[0] || {};
  const cs = c.competitors || [];
  const side = (x = {}) => ({
    id: x.team?.id || x.id, name: x.team?.displayName || x.team?.name, short: x.team?.shortDisplayName || x.team?.displayName,
    abbr: x.team?.abbreviation, score: scoreOf(x.score), shootout: num(x.shootoutScore ?? x.score?.shootoutScore), winner: !!x.winner, color: x.team?.color || null,
  });
  const home = side(cs.find((x) => x.homeAway === 'home') || cs[0]);
  const away = side(cs.find((x) => x.homeAway === 'away') || cs[1]);
  const st = c.status?.type || ev.status?.type || {};
  const slug = ev.league?.slug || slugHint;
  const isHome = home.id === team;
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
    id: String(ev.id), date: ev.date || c.date, comp: slug, compKo: comps[slug]?.ko || ev.league?.name || slug, compShort: comps[slug]?.short || slug,
    season: ev.season?.displayName || null, round: ev.week?.text || null, venue: c.venue?.fullName || null,
    home, away, isHome, opp, result, note,
    status: { state: st.state || 'pre', completed: !!st.completed, detail: st.detail || st.description || '', short: st.shortDetail || '', clock: c.status?.displayClock || ev.status?.displayClock || null, name: st.name || '' },
    url: `https://www.espn.com/soccer/match/_/gameId/${ev.id}`,
  };
}

/** 여러 일정 목록 합치기: 같은 경기는 끝난 쪽(최신) 우선, 날짜순 */
export function mergeMatches(lists) {
  const map = new Map();
  for (const m of lists.flat().filter(Boolean)) {
    const old = map.get(m.id);
    if (!old || (m.status.completed && !old.status.completed)) map.set(m.id, m);
  }
  return [...map.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

/** 순위표 응답 → { tables: [{ name, entries }], count } */
export function normStandings(j) {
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
}

export const STAT_KO = {
  possessionPct: '점유율', totalShots: '슈팅', shotsOnTarget: '유효 슈팅', wonCorners: '코너킥', accuratePasses: '패스 성공',
  totalPasses: '패스 시도', passPct: '패스 성공률', totalCrosses: '크로스', accurateCrosses: '정확한 크로스', totalLongBalls: '롱볼',
  effectiveTackles: '태클 성공', totalTackles: '태클 시도', interceptions: '인터셉트', effectiveClearance: '걷어내기', blockedShots: '슈팅 블록',
  foulsCommitted: '파울', offsides: '오프사이드', saves: '선방', yellowCards: '경고', redCards: '퇴장',
};

/** 경기 상세(summary) 응답 → 경기센터 상세 객체 */
export function normSummary(sum, m, updated = new Date().toISOString()) {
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
    id: m.id, updated, comp: m.comp, compKo: m.compKo, date: m.date, venue: sum.gameInfo?.venue?.fullName || m.venue,
    attendance: sum.gameInfo?.attendance || null, referee: (sum.gameInfo?.officials || [])[0]?.displayName || null,
    home: m.home, away: m.away, status: m.status, result: m.result,
    stats, formations, lineups, events, leaders, xg,
    article: art ? { headline: art.headline || null, description: clip(art.description || '', 240), url: art.links?.web?.href || null } : null,
  };
}
