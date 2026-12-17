// =====================================================================
//  BIGFAN OF LIVERPOOL — main
// =====================================================================
import { CONFIG, DATA_URLS } from './config.js';
import { $, $$, esc, kst, kstFull, kstDate, kstTime, timeAgo, tierBadge, KIND, toast, store, compClass, teamLabel, isKo, tTitle, tSummary, origToggle, trFallback, reactItem } from './ui.js';
import { initKop } from './anfield.js';
import { pitchSVG } from './pitch.js';
import { createBootroom } from './bootroom.js';
import { setDict, eventKo, noteKo, recapKo, subTimes, posKo, playerKo, injuryKo } from './ko.js';
import { renderSquad, bindSquad } from './stats.js';
import { ESPN_V2, normEvent, mergeMatches, normStandings, normSummary } from './espn.js';

const state = {
  news: null, matches: null, live: null, standings: null, players: null, reactions: null, meta: null,
  briefing: null, tactics: null, sources: null,
};
const detailCache = new Map();
const ui = { newsFilter: 'all', newsLimit: 30, compFilter: 'all', mview: 'results', table: 'eng.1' };
const lastSeen = store.get('bfl.lastSeen', 0);

// ------------------------------------------------------------------ loading
async function loadData(name) {
  for (const url of DATA_URLS(name)) {
    try { const r = await fetch(url, { cache: 'no-store' }); if (r.ok) return await r.json(); } catch { /* 다음 후보 */ }
  }
  return null;
}
async function loadLocal(path) {
  try { const r = await fetch(`${path}?v=${Date.now() >> 16}`); return r.ok ? await r.json() : null; } catch { return null; }
}
async function loadDetail(id) {
  if (detailCache.has(id) && Date.now() - detailCache.get(id).t < 120_000) return detailCache.get(id).d;
  let d = await loadData(`match/${id}.json`);
  // 수집이 늦어 상세가 없거나(방금 끝난 경기) 경기 중이면 ESPN에서 바로 받아옴
  const m = (state.matches?.matches || []).find((x) => x.id === id);
  if (m && m.status.state !== 'pre' && (!d || m.status.state === 'in' || (m.status.completed && !d.status?.completed))) {
    try {
      const r = await fetch(`${ESPN}/${m.comp}/summary?event=${id}`, { cache: 'no-store' });
      if (r.ok) d = { ...normSummary(await r.json(), m), direct: true };
    } catch { /* 수집본 그대로 */ }
  }
  if (d) detailCache.set(id, { d, t: Date.now() });
  return d;
}

// ------------------------------------------------------------------ ESPN 직접 갱신
// GitHub 예약 수집이 늦어지면(20분 이상) 페이지가 ESPN에서 일정·결과·순위를 직접 받아와 덮어씀.
// 뉴스·반응·스탯은 수집기 몫이라 그대로.
const STALE_MS = 20 * 6e4;
const DIRECT_EVERY_MS = 10 * 6e4;
const direct = { at: 0, busy: false, matches: null, standings: null };
const collectedAt = () => new Date(state.meta?.updated || 0).getTime();
function applyDirect() {
  if (!direct.at || direct.at <= collectedAt()) return false;
  if (direct.matches?.length && state.matches) {
    const byId = new Map((state.matches.matches || []).map((m) => [m.id, m]));
    for (const m of direct.matches) byId.set(m.id, m);
    state.matches = { ...state.matches, matches: [...byId.values()].sort((a, b) => String(a.date).localeCompare(String(b.date))), directAt: new Date(direct.at).toISOString() };
  }
  if (direct.standings && state.standings) state.standings = { ...state.standings, ...direct.standings, updated: new Date(direct.at).toISOString(), direct: true };
  return true;
}
async function refreshDirect() {
  if (direct.busy || Date.now() - collectedAt() < STALE_MS || Date.now() - direct.at < DIRECT_EVERY_MS) return false;
  direct.busy = true;
  try {
    const team = CONFIG.teamId;
    const comps = Object.fromEntries((state.sources?.competitions || []).map((c) => [c.slug, c]));
    const slugs = Object.keys(comps).filter((s) => s !== 'club.friendly');
    const getJ = async (url) => { try { const r = await fetch(url, { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; } };
    const lists = await Promise.all(slugs.flatMap((slug) => ['', '?fixture=true'].map(async (q) => {
      const j = await getJ(`${ESPN}/${slug}/teams/${team}/schedule${q}`);
      return (j?.events || []).map((e) => normEvent(e, slug, { team, comps }));
    })));
    const matches = mergeMatches(lists);
    const standings = {};
    for (const slug of ['eng.1', 'uefa.champions']) {
      const j = await getJ(`${ESPN_V2}/${slug}/standings`);
      if (j) { const s = normStandings(j); if (s.count) standings[slug] = s; }
    }
    if (!matches.length && !Object.keys(standings).length) return false;
    Object.assign(direct, { at: Date.now(), matches, standings: Object.keys(standings).length ? standings : null });
    return applyDirect();
  } finally { direct.busy = false; }
}
async function maybeDirect() {
  if (await refreshDirect()) { renderScoreboard(); renderMatches(); renderTable(); renderSources(); boot.refresh(); ensureLivePolling(); }
}

// ------------------------------------------------------------------ hero scoreboard
let countdownTimer = null;
function renderScoreboard() {
  const box = $('#scoreboard');
  const live = state.live?.live;
  const ms = state.matches?.matches || [];
  const next = state.live?.next || ms.find((m) => m.status.state === 'pre' && new Date(m.date) > Date.now() - 3 * 36e5);
  clearInterval(countdownTimer);
  const status = $('#status');
  if (live) {
    status.className = 'status-pill live'; status.querySelector('span').textContent = 'LIVE';
    const evs = (live.detail?.events || []).filter((e) => e.scoring || /card/i.test(e.type)).slice(-4);
    box.innerHTML = `
      <div class="sb-top"><span class="comp">${esc(live.compKo)}</span><span class="sb-live"><i></i>LIVE ${esc(live.status.clock || live.status.short || '')}</span></div>
      <div class="sb-main">
        <div class="sb-team home ${live.home.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(live.home)}</div>
        <div class="sb-score">${live.home.score ?? 0} - ${live.away.score ?? 0}</div>
        <div class="sb-team away ${live.away.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(live.away)}</div>
      </div>
      <div class="sb-bottom"><span>📍 ${esc(live.venue || '')}</span><a href="#" data-open="${live.id}" >경기 상세 →</a></div>
      ${evs.length ? `<div class="sb-events">${evs.map((e) => `<span>${eventKo(e).icon} ${esc(e.min)} ${esc(playerKo(e.players[0] || '', e.teamId === CONFIG.teamId))}</span>`).join('')}</div>` : ''}`;
    return;
  }
  const upd = state.meta?.updated;
  const directFresh = direct.at && Date.now() - direct.at < 30 * 6e4 && direct.at > collectedAt();
  status.className = `status-pill ${(upd && Date.now() - new Date(upd) < 40 * 6e4) || directFresh ? 'ok' : ''}`;
  status.title = directFresh ? `경기·순위는 ESPN에서 직접 갱신 (${timeAgo(new Date(direct.at).toISOString())}) · 뉴스 등 자동 수집은 ${upd ? timeAgo(upd) : '-'}` : '';
  status.querySelector('span').textContent = directFresh ? `경기 실시간 · 뉴스 ${timeAgo(upd)}` : upd ? `업데이트 ${timeAgo(upd)}` : '데이터 대기 중';
  if (!next) {
    const last = ms.filter((m) => m.status.completed).slice(-1)[0];
    box.innerHTML = last ? scoreboardFinal(last) : `<div class="sb-top"><span class="comp">MY ANFIELD</span><span>첫 데이터 수집을 기다리는 중</span></div><div class="sb-main"><div class="sb-team home lfc">LIVERPOOL</div><div class="sb-count">YNWA</div><div class="sb-team away">—</div></div>`;
    return;
  }
  const tick = () => {
    const diff = new Date(next.date) - Date.now();
    const d = Math.max(0, Math.floor(diff / 864e5));
    const h = Math.max(0, Math.floor((diff % 864e5) / 36e5));
    const m = Math.max(0, Math.floor((diff % 36e5) / 6e4));
    const s = Math.max(0, Math.floor((diff % 6e4) / 1000));
    const el = $('#sbCount');
    if (el) el.innerHTML = diff > 0 ? `${d > 0 ? `<small>D-</small>${d} ` : ''}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : 'KICK-OFF!';
  };
  box.innerHTML = `
    <div class="sb-top"><span class="comp">NEXT · ${esc(next.compKo)}</span><span>${esc(next.venue || '')}</span></div>
    <div class="sb-main">
      <div class="sb-team home ${next.home.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(next.home)}</div>
      <div class="sb-count" id="sbCount">--:--</div>
      <div class="sb-team away ${next.away.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(next.away)}</div>
    </div>
    <div class="sb-bottom"><span>🇰🇷 ${esc(kstFull(next.date))} KST</span><span>${next.isHome ? '🏟️ 홈' : '✈️ 원정'}</span></div>`;
  tick();
  countdownTimer = setInterval(tick, 1000);
}
function scoreboardFinal(m) {
  return `<div class="sb-top"><span class="comp">FULL TIME · ${esc(m.compKo)}</span><span>${esc(kstDate(m.date))}</span></div>
    <div class="sb-main"><div class="sb-team home ${m.home.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(m.home)}</div>
    <div class="sb-score">${m.home.score} - ${m.away.score}</div><div class="sb-team away ${m.away.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(m.away)}</div></div>`;
}

// ------------------------------------------------------------------ ticker
function renderTicker() {
  const items = (state.news?.items || []).filter((n) => ['official', 't1', 't2', 'kr'].includes(n.tier)).slice(0, 14);
  if (!items.length) return;
  const html = items.map((n) => `<a href="${esc(n.link)}" target="_blank" rel="noopener"><b>${esc(n.source)}</b>${esc(tTitle(n))}</a>`).join('');
  $('#ticker').innerHTML = html + html;
}

// ------------------------------------------------------------------ briefing
function renderBriefing() {
  const b = state.briefing;
  if (!b) { $('#briefingBox').innerHTML = '<div class="empty">브리핑 파일을 찾지 못했어요.</div>'; return; }
  $('#briefingBox').innerHTML = `
    <article class="programme">
      <div class="masthead"><div><div class="ed">${esc(b.edition)}</div><div class="mt">THE MATCHDAY PROGRAMME</div></div>
        <div class="ed">${esc(kstFull(b.updated))} 작성 · by ${esc(b.author)}</div></div>
      <div class="body">
        <h3 class="hl">${esc(b.headline)}</h3>
        <p class="lead">${esc(b.lead)}</p>
        <div class="pcards">${b.cards.map((c) => `<div class="pc"><div class="pt">${esc(c.tag)}</div><h4>${esc(c.title)}</h4><p>${esc(c.body)}</p></div>`).join('')}</div>
        <div class="cols">
          <div class="box"><h5>다가오는 일정 (KST)</h5><table>${b.fixtures.map((f) => `<tr><td class="k">${esc(f.kst)}</td><td><b>${esc(f.match)}</b><br/><span style="font-size:12px;color:#666">${esc(f.comp)} · ${esc(f.venue)}</span></td></tr>`).join('')}</table></div>
          <div class="box"><h5>관전 포인트 (Claude의 시선)</h5><ul class="wp">${b.watchPoints.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
            <h5 style="margin-top:12px">한국에서 보기</h5><p style="margin:0;font-size:14px">${esc(b.howToWatch)}</p></div>
        </div>
        <div class="src"><b>출처</b> · ${b.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`).join(' · ')}</div>
        <div class="sign"><img src="assets/img/emblem.svg" width="28" height="28" alt=""/> 이 브리핑은 실시간 데이터와 달리 작성 시점 기준입니다. "브리핑 업데이트해줘"라고 요청하면 최신으로 다시 씁니다.</div>
      </div>
    </article>`;
}

// ------------------------------------------------------------------ matches
function renderMatches() {
  const all = state.matches?.matches || [];
  if (!all.length) { $('#matchList').innerHTML = '<div class="empty">첫 수집이 끝나면 일정이 표시돼요. (GitHub Actions가 15분마다 실행)</div>'; return; }
  const done = all.filter((m) => m.status.completed && m.comp !== 'club.friendly');
  $('#formGuide').innerHTML = '<span class="note" style="margin-right:4px">FORM</span>' + done.slice(-6).map((m) => `<span class="fg ${m.result}" data-open="${m.id}" title="${esc(m.opp.short)} ${m.home.score}-${m.away.score}">${m.result}</span>`).join('');
  const lg = all.filter((m) => m.comp === 'eng.1' && m.status.completed);
  const w = lg.filter((m) => m.result === 'W').length, d = lg.filter((m) => m.result === 'D').length, l = lg.filter((m) => m.result === 'L').length;
  const gf = lg.reduce((n, m) => n + (m.isHome ? m.home.score : m.away.score), 0);
  const ga = lg.reduce((n, m) => n + (m.isHome ? m.away.score : m.home.score), 0);
  const rank = (state.standings?.['eng.1']?.tables?.[0]?.entries || []).find((e) => e.id === CONFIG.teamId);
  $('#seasonLine').innerHTML = [
    [rank ? `${rank.rank}위` : (state.matches.team?.standing || '-'), '리그 순위'],
    [`${w}-${d}-${l}`, '리그 승-무-패'], [`${w * 3 + d}`, '승점'], [`${gf - ga > 0 ? '+' : ''}${gf - ga}`, `득실차 (${gf}득 ${ga}실)`],
    [`${done.filter((m) => m.result === 'W').length}/${done.length}`, '전 대회 승리'],
  ].map(([b, s]) => `<div class="stat-pill"><b>${esc(b)}</b><span>${esc(s)}</span></div>`).join('');
  const upcoming = all.filter((m) => m.status.state !== 'post' && !m.status.completed).slice(0, 4);
  $('#nextCards').innerHTML = upcoming.map((m) => `
    <div class="ncard" data-open="${m.id}"><span class="comp-badge ${compClass(m.comp)}">${esc(m.compKo)}</span>
      <div class="vs">${m.isHome ? 'vs' : '@'} ${esc(m.opp.short)}</div>
      <div class="kst">${esc(kst(m.date))}</div><div class="venue">${esc(m.venue || '')} · ${m.isHome ? '홈' : '원정'}</div></div>`).join('');
  const comps = [...new Set(all.map((m) => m.comp))];
  $('#compChips').innerHTML = [['all', '전체'], ...comps.map((c) => [c, all.find((m) => m.comp === c).compKo])]
    .map(([k, l]) => `<button class="chip ${ui.compFilter === k ? 'on' : ''}" data-comp="${k}">${esc(l)}</button>`).join('');
  let list = all.filter((m) => ui.compFilter === 'all' || m.comp === ui.compFilter);
  list = ui.mview === 'results' ? list.filter((m) => m.status.completed || m.status.state === 'in').reverse() : list.filter((m) => !m.status.completed);
  $('#matchList').innerHTML = list.length ? list.map(matchRow).join('') : '<div class="empty">해당하는 경기가 없어요.</div>';
}
function matchRow(m) {
  const pre = !m.status.completed && m.status.state !== 'in';
  const sc = pre ? `<div class="sc pre">${esc(kstTime(m.date))}</div>` : `<div class="sc">${m.home.score ?? 0} - ${m.away.score ?? 0}</div>`;
  return `<div class="mrow" data-open="${m.id}">
    <div class="when"><b>${esc(kstDate(m.date))}</b>${esc(m.compShort)}</div>
    <div class="t home ${m.home.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(m.home)}</div>${sc}
    <div class="t away ${m.away.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(m.away)}</div>
    <div class="meta">${m.status.state === 'in' ? '<span class="sb-live" style="font-size:12px"><i></i>LIVE</span>' : m.result ? `<span class="res ${m.result}">${m.result}</span>` : esc(m.venue || '')}${m.note ? `<br/><span>${esc(noteKo(m.note))}</span>` : ''}</div>
  </div>`;
}

// ------------------------------------------------------------------ match drawer
async function openMatch(id) {
  const m = (state.matches?.matches || []).find((x) => x.id === id);
  if (!m) return;
  const dr = $('#drawer');
  dr.classList.add('open'); dr.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  $('#drawerHead').innerHTML = `<span class="comp-badge ${compClass(m.comp)}">${esc(m.compKo)}</span> <span class="note">${esc(kstFull(m.date))} KST · ${esc(m.venue || '')}</span>
    <div class="big-score"><div class="tn home ${m.home.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(m.home)}</div>
    <div class="s">${m.status.completed || m.status.state === 'in' ? `${m.home.score} - ${m.away.score}` : 'VS'}</div><div class="tn ${m.away.id === CONFIG.teamId ? 'lfc' : ''}">${teamLabel(m.away)}</div></div>
    ${m.note ? `<p class="note" style="text-align:center;margin:4px 0 0">${esc(noteKo(m.note))}</p>` : ''}`;
  const body = $('#drawerBody');
  body.innerHTML = '<div class="empty">경기 상세를 불러오는 중…</div>';
  if (!m.status.completed && m.status.state !== 'in') {
    const h2h = (state.matches.matches || []).filter((x) => x.opp.id === m.opp.id && x.status.completed && x.id !== m.id);
    const news = (state.news?.items || []).filter((n) => new RegExp(m.opp.short, 'i').test(n.title)).slice(0, 8);
    body.innerHTML = `<div><h4>프리뷰</h4><p>${esc(kstFull(m.date))} KST 킥오프 · ${m.isHome ? '안필드 홈 경기' : '원정 경기'}</p>
      ${h2h.length ? `<p class="note">이번 시즌 맞대결: ${h2h.map((x) => `${esc(x.compShort)} ${x.home.score}-${x.away.score}`).join(', ')}</p>` : ''}</div>
      <div><h4>관련 최신 기사</h4>${news.map(reactItem).join('') || '<div class="empty">아직 관련 기사가 없어요.</div>'}</div>
      <a class="btn" href="${esc(m.url)}" target="_blank" rel="noopener">ESPN에서 보기 ↗</a>`;
    return;
  }
  const d = await loadDetail(id);
  const side = m.isHome ? 'home' : 'away';
  const re = state.reactions?.matches?.[id];
  const statsHtml = (d?.stats || []).filter((s) => ['possessionPct', 'totalShots', 'shotsOnTarget', 'wonCorners', 'passPct', 'totalPasses', 'totalCrosses', 'effectiveTackles', 'interceptions', 'saves', 'foulsCommitted', 'yellowCards'].includes(s.key)).map((s) => {
    const h = s.home ?? 0, a = s.away ?? 0, t = h + a || 1;
    const unit = s.key === 'possessionPct' || s.key === 'passPct' ? '%' : '';
    return `<div class="sbar"><div class="lbl">${esc(s.label)}</div><span class="v">${h}${unit}</span><div class="tr"><span class="h" style="width:${(h / t) * 100}%"></span><span class="a" style="width:${(a / t) * 100}%"></span></div><span class="v r">${a}${unit}</span></div>`;
  }).join('');
  const xg = d?.xg && d.xg.home != null ? `<p class="note">xG(기대득점, ESPN 선수 합산): ${d.xg.home} - ${d.xg.away}</p>` : '';
  // ESPN 영문 문자중계 → 한국어 (assets/js/ko.js)
  const lfcTeamId = CONFIG.teamId;
  const seenPeriod = new Set();
  const timeline = (d?.events || []).map((e) => ({ e, k: eventKo(e) }))
    .filter(({ e, k }) => {
      if (!['goal', 'card', 'sub', 'var', 'period'].includes(k.kind)) return false;
      if (k.kind === 'period') { if (seenPeriod.has(e.type)) return false; seenPeriod.add(e.type); }
      return true;
    })
    .map(({ e, k }) => `<li class="${e.teamId === lfcTeamId ? 'lfc' : ''} k-${k.kind}"><span class="m">${esc(e.min || (k.kind === 'period' ? "0'" : ''))}</span><span>${k.icon}</span><span class="p">${esc(k.text)}</span></li>`).join('');
  // 라인업: 교체 시간 표시 (↓ 나간 시간 / ↑ 들어온 시간 + 누구 대신)
  const subOf = subTimes(d);
  const minNum = (s) => { const m = String(s || '').match(/(\d+)'(?:\+(\d+))?/); return m ? +m[1] + (m[2] ? +m[2] / 100 : 0) : 999; };
  const lineup = (sd) => {
    const mine = sd === side;
    const ps = (d?.lineups?.[sd] || []).filter((p) => p.starter || p.subIn);
    const starters = ps.filter((p) => p.starter);
    const subs = ps.filter((p) => !p.starter).sort((a, b) => minNum(subOf(a.name).inMin) - minNum(subOf(b.name).inMin));
    const row = (p) => {
      const st = subOf(p.name);
      const nm = (n) => esc(playerKo(n, mine));
      return `<div class="lu ${p.starter ? '' : 'bench'}">${p.jersey ? `<span class="av" style="width:22px;height:22px;font-size:12px;${mine ? '' : 'background:#3a3d42'}">${esc(p.jersey)}</span>` : ''}<span class="lu-name">${nm(p.name)}</span>${p.starter ? `<span class="pos">${esc(posKo(p.pos))}</span>` : ''}${p.g ? ' ⚽'.repeat(Math.min(p.g, 3)) : ''}${p.a ? ' 🅰️' : ''}${p.yc ? ' 🟨' : ''}${p.rc ? ' 🟥' : ''}`
        + `${st.outMin ? `<span class="subt out" title="${nm(st.outFor || '')} 와 교체">↓ ${esc(st.outMin)}</span>` : p.subOut ? '<span class="subt out">↓</span>' : ''}`
        + `${st.inMin ? `<span class="subt in">↑ ${esc(st.inMin)}</span><span class="lu-for">${nm(st.inFor || '')} 대신</span>` : p.subIn ? '<span class="subt in">↑</span>' : ''}</div>`;
    };
    return starters.map(row).join('') + (subs.length ? `<div class="lu-sep">교체 투입</div>${subs.map(row).join('')}` : '');
  };
  const bucketsKo = { ratings: '평점', press: '감독·선수 코멘트', pundit: '전문가·해설', analysis: '분석', report: '경기 리포트', video: '영상', korean: '국내 반응', fans: '팬 여론' };
  const byId = Object.fromEntries((re?.items || []).map((n) => [n.id, n]));
  const ORDER = ['korean', 'press', 'ratings', 'pundit', 'analysis', 'report', 'video', 'fans'];
  const reactHtml = re && re.count ? Object.entries(re.buckets).filter(([, ids]) => ids.length).sort(([a], [b]) => ORDER.indexOf(a) - ORDER.indexOf(b)).map(([k, ids]) => `
    <div class="react-group"><div class="rg">${esc(bucketsKo[k] || k)} · ${ids.length}</div>${ids.slice(0, 6).map((i) => byId[i]).filter(Boolean).map(reactItem).join('')}</div>`).join('')
    : '<div class="empty">경기 후 반응 기사를 모으는 중이에요. 보통 종료 후 1~6시간 사이에 채워집니다.</div>';
  body.innerHTML = `
    ${(() => { const lines = recapKo(m, d); return lines && lines.length ? `<div class="card recap"><div class="rg-k">경기 요약</div><p class="lead-k">${esc(lines[0])}</p>${lines.slice(1).map((l) => `<p>${esc(l)}</p>`).join('')}${d?.article?.url ? `<a class="note" href="${esc(d.article.url)}" target="_blank" rel="noopener">ESPN 매치 리포트 (영문) ↗</a>` : ''}</div>` : ''; })()}
    <div><h4>MATCH STATS</h4>${statsHtml || '<div class="empty">스탯 준비 중</div>'}${xg}</div>
    <div><h4>타임라인</h4><ul class="timeline">${timeline || '<li><span></span><span></span><span class="note">이벤트 없음</span></li>'}</ul></div>
    <div><h4>포메이션</h4><div class="pitch-wrap">${pitchSVG(d, side)}</div></div>
    <div class="grid g2"><div><h4>${teamLabel(m.home)}</h4>${lineup('home')}</div><div><h4>${teamLabel(m.away)}</h4>${lineup('away')}</div></div>
    <div><h4>경기 후 반응 ${re?.count ? `(${re.count})` : ''}</h4>${reactHtml}</div>
    <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn red" id="toBoot">🧠 이 경기 내 관전평 쓰기</button><a class="btn" href="${esc(m.url)}" target="_blank" rel="noopener">ESPN ↗</a></div>`;
  $('#toBoot')?.addEventListener('click', () => { closeDrawer(); boot.focus(id); });
}
function closeDrawer() {
  const dr = $('#drawer');
  dr.classList.remove('open'); dr.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

// ------------------------------------------------------------------ news
const NEWS_FILTERS = [
  ['all', '전체', () => true],
  ['insider', '인사이더', (n) => n.kinds.includes('insider')],
  ['official', '공식', (n) => n.tier === 'official'],
  ['analysis', '분석·전술', (n) => n.kinds.includes('analysis') || n.kinds.includes('tactics')],
  ['pundit', '전문가', (n) => n.kinds.includes('pundit')],
  ['ratings', '평점', (n) => n.kinds.includes('ratings')],
  ['press', '기자회견', (n) => n.kinds.includes('press')],
  ['video', '영상', (n) => !!n.video || n.kinds.includes('video')],
  ['transfer', '이적', (n) => n.kinds.includes('transfer')],
  ['injury', '부상', (n) => n.kinds.includes('injury')],
  ['kr', '🇰🇷 한국', (n) => n.lang === 'ko'],
  ['community', '팬 여론', (n) => n.tier === 'community'],
];
function renderNews() {
  const items = state.news?.items || [];
  const q = $('#newsSearch').value.trim().toLowerCase();
  const trusted = $('#trustedOnly').checked;
  $('#newsChips').innerHTML = NEWS_FILTERS.map(([k, l, f]) => `<button class="chip ${ui.newsFilter === k ? 'on' : ''}" data-nf="${k}">${l}<span class="n">${items.filter(f).length}</span></button>`).join('');
  const f = NEWS_FILTERS.find((x) => x[0] === ui.newsFilter)[2];
  let list = items.filter(f);
  if (trusted) list = list.filter((n) => ['official', 't1', 't2'].includes(n.tier));
  if (q) list = list.filter((n) => `${n.title} ${n.summary} ${n.titleKo || ''} ${n.summaryKo || ''} ${n.source}`.toLowerCase().includes(q));
  $('#newsList').innerHTML = list.length ? list.slice(0, ui.newsLimit).map(newsCard).join('') : '<div class="empty">조건에 맞는 소식이 없어요.</div>';
  $('#newsMore').style.display = list.length > ui.newsLimit ? '' : 'none';
  const trCount = items.filter((n) => n.titleKo).length;
  const foreign = items.filter((n) => n.lang !== 'ko' && !isKo(n.title)).length;
  $('#trNote').innerHTML = trCount ? `🌐 영어 기사 ${foreign}건 중 <b>${trCount}건</b>을 한국어로 자동 번역해 보여줘요 (Microsoft Translator) · 원문은 카드의 '원문 보기'에서` : '';
  // insider radar
  const people = state.sources?.people || [];
  const since = Date.now() - 10 * 864e5;
  $('#radar').innerHTML = people.filter((p) => items.some((n) => n.person === p.id)).concat(people.filter((p) => !items.some((n) => n.person === p.id))).slice(0, 6).map((p) => {
    const mine = items.filter((n) => n.person === p.id && new Date(n.published) > since);
    return `<div class="r"><div class="nm"><span>${esc(p.ko)} ${tierBadge(p.tier)}</span><span class="cnt">${mine.length}</span></div>
      <span class="note">${esc(p.outlet)}</span>${mine[0] ? `<a href="${esc(mine[0].link)}" target="_blank" rel="noopener">${esc(tTitle(mine[0]))}</a>` : '<span class="note" style="display:block;margin-top:4px">최근 언급 없음</span>'}</div>`;
  }).join('');
}
function newsCard(n) {
  const isNew = new Date(n.published).getTime() > lastSeen && lastSeen > 0;
  const kinds = n.kinds.filter((k) => KIND[k] && k !== 'news').slice(0, 3).map((k) => `<span class="tag">${KIND[k]}</span>`).join('');
  const fb = trFallback(n, { summary: true });
  const thumb = n.video ? `<a class="yt" href="${esc(n.link)}" target="_blank" rel="noopener" aria-label="영상 보기"><img loading="lazy" src="https://i.ytimg.com/vi/${esc(n.video)}/mqdefault.jpg" alt=""/></a>` : '';
  return `<article class="card ncard2 tier-${esc(n.tier)}">${isNew ? '<span class="new">NEW</span>' : ''}
    <div class="top">${tierBadge(n.tier)}<span class="src">${esc(n.source)}</span><span>· ${timeAgo(n.published)}</span>${n.lang === 'ko' ? '<span>🇰🇷</span>' : ''}</div>
    ${thumb}<h3><a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(tTitle(n))}</a></h3>
    ${tSummary(n) ? `<p>${esc(tSummary(n))}</p>` : ''}${kinds || fb ? `<div>${kinds}${fb}</div>` : ''}${origToggle(n, { summary: true })}</article>`;
}

// ------------------------------------------------------------------ naver cafe (검색 API 결과를 그대로 표시)
function renderCafe() {
  if (!$('#cafeList')) return;
  const c = state.cafe;
  const cafe = { ...(state.sources?.naverCafe || {}), ...(c?.cafe || {}) };
  $('#cafeTitle').textContent = `${cafe.name || '네이버 카페'} · 최신 공개글`;
  if (cafe.url) $('#cafeLink').href = cafe.url;
  const items = c?.items || [];
  $('#cafeList').innerHTML = !c?.enabled
    ? '<li class="empty">네이버 검색 API 키를 넣으면 이 카페의 최신 공개글이 15분마다 여기에 표시돼요.</li>'
    : items.length
      ? items.slice(0, ui.cafeAll ? items.length : 8).map((it) => `<li><a href="${esc(it.link)}" target="_blank" rel="noopener"><b>${esc(it.title)}</b>${it.description ? `<span>${esc(it.description)}</span>` : ''}</a></li>`).join('')
        + (items.length > 8 && !ui.cafeAll ? `<li class="empty"><button class="btn" id="cafeMore">${items.length - 8}개 더 보기</button></li>` : '')
      : '<li class="empty">검색에 노출된 최근 공개글이 아직 없어요.</li>';
  $('#cafeMore')?.addEventListener('click', () => { ui.cafeAll = true; renderCafe(); });
  $('#cafeNote').innerHTML = `출처: 네이버 검색(카페글) 결과를 그대로 보여줘요 · 글을 누르면 카페 원문으로 이동 · 회원 전용 글은 나오지 않아요${c?.updated ? ` · 업데이트 ${timeAgo(c.updated)}` : ''}`;
}

// ------------------------------------------------------------------ stats
function renderStats() {
  const P = state.players?.players || [];
  if (!P.length) { $('#leaders').innerHTML = '<div class="empty">선수 데이터 수집 대기 중</div>'; return; }
  const isFpl = state.players.source === 'FPL';
  const hasEspn = P.some((p) => p.es);
  $('#statsDesc').textContent = isFpl
    ? `이번 시즌 누적 · 대회와 포지션을 골라 보세요 · 열 제목을 누르면 정렬${hasEspn ? '' : ' · (ESPN 세부 기록 수집 대기 중)'}`
    : 'ESPN 스쿼드 정보 (FPL 연결 실패 시 대체)';
  if (isFpl) renderSquad(P, state.players.comps || []);
  else {
    $('#statTabs').innerHTML = ''; $('#statComps').innerHTML = ''; $('#statLegend').innerHTML = ''; $('#leaders').innerHTML = '';
    $('#playerTable').innerHTML = `<thead><tr><th>선수</th><th>포지션</th><th>번호</th><th>나이</th><th>국적</th></tr></thead><tbody>${P.map((p) => `<tr><td>${esc(p.name)}</td><td>${esc(p.pos ?? '-')}</td><td>${esc(p.jersey ?? '-')}</td><td>${esc(p.age ?? '-')}</td><td>${esc(p.nat ?? '-')}</td></tr>`).join('')}</tbody>`;
  }
  renderInjuries(P);
}

// 부상·결장: FPL 메모에서 예상 복귀일을 뽑아 한국어로 (복귀 빠른 순 → 불투명 → 미정)
function renderInjuries(P) {
  const DAY = 864e5;
  const ko = (p) => { const a = playerKo(p.full || p.name, true); return a !== (p.full || p.name) ? a : playerKo(p.name, true); };
  const fmt = (d) => `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${'일월화수목금토'[d.getUTCDay()]})`;
  const rows = P.filter((p) => p.news && ['d', 'i', 's'].includes(p.status)).map((p) => {
    const info = injuryKo(p.news, p.newsAt, p.status);
    const chance = p.chance ?? info.chance;
    const days = info.back ? Math.ceil((info.back.getTime() - Date.now()) / DAY) : null;
    let when; let order;
    if (info.back && days > 0) { when = `<b class="back">복귀 예상 ${fmt(info.back)} <span class="dday">D-${days}</span></b>`; order = days; }
    else if (info.back) { when = `<b class="back">복귀 예상일 지남 (${fmt(info.back)}) · 곧 복귀 가능</b>`; order = 0; }
    else if (p.status === 'd' || (chance != null && chance > 0)) { when = `<b class="back">출전 불투명${chance != null ? ` · 다음 경기 가능성 ${chance}%` : ''}</b>`; order = 0.5; }
    else if (info.unknown) { when = '<b class="back unknown">복귀 시점 미정</b>'; order = 9999; }
    else { when = '<b class="back unknown">복귀 시점 정보 없음</b>'; order = 9998; }
    const what = info.kind === 'suspended' ? '출장 정지' : info.part ? `${info.part} 부상` : info.kind === 'injury' ? '부상' : '결장';
    return { p, info, when, order, what, out: p.status === 'i' || p.status === 's' || chance === 0 };
  }).sort((a, b) => a.order - b.order);
  $('#injuries').innerHTML = rows.length ? rows.map(({ p, when, what, out }) => `<div class="i ${out ? 'out' : ''}">
      <b>${esc(ko(p))} <span class="note">· ${esc(what)}</span></b>
      ${when}
      <span class="note orig-news" title="FPL 원문">${esc(p.news)}${p.newsAt ? ` · ${esc(timeAgo(p.newsAt))} 업데이트` : ''}</span></div>`).join('')
    : '<div class="empty">보고된 부상·결장 정보가 없어요. 🙌</div>';
}

// ------------------------------------------------------------------ league table
function renderTable() {
  const t = state.standings?.[ui.table]?.tables || [];
  if (!t.length) { $('#leagueTable').innerHTML = '<tr><td class="empty">순위 데이터 대기 중</td></tr>'; return; }
  const entries = t.flatMap((g) => g.entries);
  const zoneColor = (e) => e.noteColor ? `#${e.noteColor.replace('#', '')}` : 'transparent';
  $('#leagueTable').innerHTML = `<thead><tr><th>#</th><th>팀</th><th class="num">경기</th><th class="num">승</th><th class="num">무</th><th class="num">패</th><th class="num">득실</th><th class="num">승점</th></tr></thead>
    <tbody>${entries.map((e) => `<tr class="${e.id === CONFIG.teamId ? 'lfc' : ''}"><td><span class="zone" style="background:${zoneColor(e)}"></span>${e.rank ?? ''}</td><td>${esc(e.short)}</td><td class="num">${e.p ?? ''}</td><td class="num">${e.w ?? ''}</td><td class="num">${e.d ?? ''}</td><td class="num">${e.l ?? ''}</td><td class="num">${e.gd > 0 ? '+' : ''}${e.gd ?? ''}</td><td class="num"><b>${e.pts ?? ''}</b></td></tr>`).join('')}</tbody>`;
  const notes = [...new Map(entries.filter((e) => e.note).map((e) => [e.note, e.noteColor])).entries()];
  $('#tableNote').innerHTML = notes.map(([n, c]) => `<span style="margin-right:12px"><span class="zone" style="background:#${String(c || '').replace('#', '')}"></span>${esc(n)}</span>`).join('') + ` · 업데이트 ${state.standings.updated ? timeAgo(state.standings.updated) : '-'}`;
}

// ------------------------------------------------------------------ sources
function renderSources() {
  const S = state.sources;
  if (!S) return;
  const upd = state.meta?.updated;
  const stale = !upd || Date.now() - new Date(upd) > 60 * 6e4;
  $('#runNow').innerHTML = `<span>마지막 자동 수집 <b>${upd ? `${esc(timeAgo(upd))} (${esc(kstFull(upd))})` : '-'}</b>${stale ? ` · GitHub 예약 실행이 밀리고 있어요.${direct.at > collectedAt() ? ` 경기·순위는 ESPN에서 직접 받아왔어요 (${esc(timeAgo(new Date(direct.at).toISOString()))}).` : ''}` : ''}</span>
    <a class="btn sm ${stale ? 'red' : ''}" href="https://github.com/${CONFIG.owner}/${CONFIG.repo}/actions/workflows/collect.yml" target="_blank" rel="noopener">GitHub에서 지금 수집 실행 ↗</a>`;
  const news = state.news?.items || [];
  $('#people').innerHTML = S.people.map((p) => {
    const cnt = news.filter((n) => n.person === p.id).length;
    return `<div class="card person"><div class="nm"><span>${esc(p.name)} <span class="ko">${esc(p.ko)}</span></span>${tierBadge(p.tier)}</div>
      <div class="outlet">${esc(p.outlet)}${p.verified ? ` <span class="note">· 소속 확인 ${esc(p.verified)}</span>` : ''}</div><p>${esc(p.beat)}</p>
      <div class="links">${p.x ? `<a href="https://x.com/${esc(p.x)}" target="_blank" rel="noopener">X @${esc(p.x)}</a>` : `<a href="https://x.com/search?q=${encodeURIComponent(p.name + ' Liverpool')}&f=user" target="_blank" rel="noopener">X에서 찾기</a>`}
      <a href="https://news.google.com/search?q=${encodeURIComponent('"' + p.name + '" Liverpool')}" target="_blank" rel="noopener">최근 기사</a><span class="note">수집 ${cnt}건</span></div></div>`;
  }).join('');
  $('#directory').innerHTML = S.directory.map((g) => `<div class="dir-group"><h3>${esc(g.group)}</h3><div class="dir">${g.items.map((i) => `<a href="${esc(i.url)}" target="_blank" rel="noopener"><b>${esc(i.name)} ${tierBadge(i.tier)}</b><span>${esc(i.desc)}</span></a>`).join('')}</div></div>`).join('');
  const H = state.meta?.health || {};
  const feedName = { ...Object.fromEntries(S.feeds.map((f) => [`feed:${f.id}`, f.name])), 'translate:microsoft': '🌐 자동 번역 (Microsoft)', 'naver:cafe': '☕ 네이버 카페 공개글', 'espn:player-stats': '📊 경기별 선수 기록 (ESPN)' };
  const rows = Object.entries(H).sort(([a], [b]) => a.localeCompare(b));
  $('#health').innerHTML = rows.length ? `<thead><tr><th>소스</th><th>상태</th><th class="num">수집</th><th>마지막 시도</th></tr></thead><tbody>${rows.map(([k, v]) => `<tr><td>${esc(feedName[k] || k)}</td><td><span class="dot ${v.ok ? (v.warn ? 'warn' : 'ok') : 'bad'}"></span>${v.ok ? (v.note ? esc(v.note) : '정상') : esc(v.error || '실패')}</td><td class="num">${v.count ?? '-'}</td><td>${v.at ? timeAgo(v.at) : '-'}</td></tr>`).join('')}</tbody>`
    : '<tr><td class="empty">첫 수집 후 각 소스의 상태가 표시돼요.</td></tr>';
}

// ------------------------------------------------------------------ live: ESPN 직접 조회 (GitHub 캐시 지연 없이 30초마다)
const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/soccer';
let liveTimer = null;
function liveCandidate() {
  if (state.live?.live) return state.live.live;
  const ms = state.matches?.matches || [];
  const now = Date.now();
  return ms.find((m) => !m.status.completed && Math.abs(new Date(m.date).getTime() - now) < 15 * 6e4)
    || ms.find((m) => !m.status.completed && new Date(m.date).getTime() < now && now - new Date(m.date).getTime() < 150 * 6e4);
}
async function pollEspnLive() {
  const m = liveCandidate();
  if (!m) { clearInterval(liveTimer); liveTimer = null; return; }
  try {
    const r = await fetch(`${ESPN}/${m.comp}/summary?event=${m.id}`, { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    const c = j.header?.competitions?.[0];
    if (!c) return;
    const sc = (side) => { const x = (c.competitors || []).find((k) => k.homeAway === side); return x ? Number(x.score ?? 0) : null; };
    const st = c.status?.type || {};
    const prev = state.live?.live ? `${state.live.live.home.score}-${state.live.live.away.score}` : null;
    const events = (j.keyEvents || []).map((e) => ({ min: e.clock?.displayValue || '', type: e.type?.type || '', typeText: e.type?.text || '', text: e.text || '', teamId: e.team?.id || null, players: (e.participants || []).map((p) => p.athlete?.displayName).filter(Boolean), scoring: !!e.scoringPlay }));
    if (st.state === 'in' || st.state === 'post') {
      const liveObj = { ...m, home: { ...m.home, score: sc('home') }, away: { ...m.away, score: sc('away') }, status: { ...m.status, state: st.state, completed: !!st.completed, clock: c.status?.displayClock || '', short: st.shortDetail || '' }, detail: { ...(state.live?.live?.detail || {}), events } };
      state.live = { ...(state.live || {}), live: st.state === 'in' ? liveObj : null };
      const now = `${liveObj.home.score}-${liveObj.away.score}`;
      if (prev && prev !== now) { kop?.celebrate(); toast(`⚽ 골! ${esc(m.home.short)} ${now} ${esc(m.away.short)}`); }
      renderScoreboard();
      if (st.state === 'post') { clearInterval(liveTimer); liveTimer = null; }
    }
  } catch { /* ESPN이 브라우저 직접 조회를 막으면 GitHub 수집 데이터만 사용 */ }
}
function ensureLivePolling() {
  if (liveTimer || !liveCandidate()) return;
  pollEspnLive();
  liveTimer = setInterval(pollEspnLive, 30_000);
}

// ------------------------------------------------------------------ boot
const boot = createBootroom({ getState: () => state, loadDetail, openMatch });
bindSquad(() => renderStats());
let kop;

function renderAll() {
  renderScoreboard(); renderTicker(); renderBriefing(); renderMatches(); renderNews(); renderCafe();
  renderStats(); renderTable(); renderSources(); boot.refresh();
  $('#lastUpdated').textContent = state.meta?.updated ? `${kstFull(state.meta.updated)} KST` : '-';
}

async function refresh(first = false) {
  const prevMeta = state.meta?.updated;
  const prevLive = state.live?.live ? `${state.live.live.home.score}-${state.live.live.away.score}` : null;
  const [meta, live] = await Promise.all([loadData('meta.json'), loadData('live.json')]);
  // live.json 이 오래됐으면(수집 지연) 그 안의 '진행 중/다음 경기'는 믿지 않음 → 경기 목록·ESPN 직접 조회로 판단
  state.live = live && Date.now() - new Date(live.updated || 0).getTime() < STALE_MS ? live : null;
  if (!first && meta?.updated === prevMeta) { renderScoreboard(); ensureLivePolling(); maybeDirect(); return; }
  state.meta = meta;
  const prevIds = new Set((state.news?.items || []).map((n) => n.id));
  const [news, matches, standings, players, reactions, cafe] = await Promise.all(['news.json', 'matches.json', 'standings.json', 'players.json', 'reactions.json', 'cafe.json'].map(loadData));
  Object.assign(state, { news, matches, standings, players, reactions, cafe });
  applyDirect(); // 직접 받아둔 게 수집본보다 새로우면 그걸로
  if (!first && news) {
    const fresh = news.items.filter((n) => !prevIds.has(n.id));
    if (fresh.length) toast(`🔔 새 소식 <b>${fresh.length}건</b> 감지 — ${esc(fresh[0].source)}: ${esc(tTitle(fresh[0]).slice(0, 60))}`);
  }
  const nowLive = live?.live ? `${live.live.home.score}-${live.live.away.score}` : null;
  if (prevLive && nowLive && prevLive !== nowLive) { kop?.celebrate(); toast(`⚽ 골! ${nowLive}`); }
  renderAll();
  ensureLivePolling();
  maybeDirect();
}

async function main() {
  kop = initKop($('#kop'));
  const [briefing, tactics, sources] = await Promise.all([loadLocal('content/briefing.json'), loadLocal('content/tactics.json'), loadLocal('config/sources.json')]);
  Object.assign(state, { briefing, tactics, sources });
  setDict(tactics);
  await refresh(true);
  if (!state.meta) toast('자동 수집 데이터가 아직 없어요. 첫 GitHub Actions 실행 후 채워집니다.', 6000);
  store.set('bfl.lastSeen', Date.now());
  const loop = async () => {
    try { await refresh(false); } catch (e) { console.warn(e); }
    setTimeout(loop, state.live?.live ? CONFIG.livePollMs : CONFIG.pollMs);
  };
  setTimeout(loop, CONFIG.pollMs);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(false); });
}

// ------------------------------------------------------------------ events
document.addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  if (open) { e.preventDefault(); openMatch(open.dataset.open); return; }
  if (e.target.closest('[data-close]')) { closeDrawer(); return; }
  const nf = e.target.closest('[data-nf]');
  if (nf) { ui.newsFilter = nf.dataset.nf; ui.newsLimit = 30; renderNews(); return; }
  const cp = e.target.closest('[data-comp]');
  if (cp) { ui.compFilter = cp.dataset.comp; renderMatches(); return; }
  const mv = e.target.closest('[data-mview]');
  if (mv) { ui.mview = mv.dataset.mview; $$('[data-mview]').forEach((b) => b.classList.toggle('on', b === mv)); renderMatches(); return; }
  const tb = e.target.closest('[data-table]');
  if (tb) { ui.table = tb.dataset.table; $$('[data-table]').forEach((b) => b.classList.toggle('on', b === tb)); renderTable(); return; }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
$('#newsSearch').addEventListener('input', () => { ui.newsLimit = 30; renderNews(); });
$('#trustedOnly').addEventListener('change', renderNews);
$('#newsMore').addEventListener('click', () => { ui.newsLimit += 30; renderNews(); });
$('#kopMode').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  $('#home').classList.toggle('kop-on', on);
  kop?.setMosaic(on, 'YNWA');
  if (on) { toast('🧣 Kop이 카드섹션을 펼칩니다…'); $('#home').scrollIntoView({ behavior: 'smooth' }); }
});
// 스크롤 등장 애니메이션 + 현재 섹션 표시
const io = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) en.target.classList.add('in'); }), { threshold: 0.12 });
$$('.reveal').forEach((el) => io.observe(el));
const navIO = new IntersectionObserver((ents) => ents.forEach((en) => {
  if (en.isIntersecting) $$('#nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === `#${en.target.id}`));
}), { rootMargin: '-45% 0px -50% 0px' });
$$('main section[id]').forEach((s) => navIO.observe(s));

main();
