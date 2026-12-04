// =====================================================================
//  THE BOOT ROOM — 내 관전평 vs 데이터·전문가 싱크로율
// =====================================================================
import { $, $$, esc, kst, kstDate, store, toast, tierBadge, timeAgo } from './ui.js';
import { pitchSVG } from './pitch.js';
import { playerKo, subTimes } from './ko.js';

const KEY = 'bfl.notes.v1';
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC').toLowerCase();

export function createBootroom({ getState, loadDetail, openMatch }) {
  let current = null;   // { match, detail, reaction }
  let lastAnswers = null;

  function finished() {
    return (getState().matches?.matches || []).filter((m) => m.status.completed).slice().reverse();
  }

  function renderStatic() {
    const tac = getState().tactics;
    if (!tac) return;
    const ms = tac.managerStyle;
    $('#brStyle').innerHTML = `
      <p class="kicker" style="margin:0">MANAGER DNA</p>
      <h3 style="margin:4px 0 4px;font-size:20px">${esc(ms.title)}</h3>
      <ol>${ms.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ol>
      <p class="note">${esc(ms.note)}</p>
      <p class="note" style="margin-top:12px">💡 보는 법: 점유율이 높은데 슈팅이 적으면 '공은 돌리지만 못 찌른' 경기, 점유율이 낮아도 유효슈팅이 많으면 '전환이 날카로웠던' 경기일 가능성이 커요.</p>`;
    $('#glossary').innerHTML = tac.glossary.map((g) => `
      <details><summary><span>${esc(g.term)}</span><small>${esc(g.en)}</small></summary><p>${esc(g.easy)}</p></details>`).join('');
  }

  function renderPicker() {
    const sel = $('#brMatch');
    const list = finished();
    const prev = sel.value;
    sel.innerHTML = list.length
      ? list.map((m) => `<option value="${m.id}">${esc(kstDate(m.date))} · ${esc(m.isHome ? 'vs' : '@')} ${esc(m.opp.short)} ${m.home.score ?? ''}-${m.away.score ?? ''} ${m.result || ''} (${esc(m.compShort)})</option>`).join('')
      : '<option value="">아직 끝난 경기가 없어요</option>';
    if (prev && list.some((m) => m.id === prev)) sel.value = prev;
    return sel.value;
  }

  async function select(id) {
    const st = getState();
    const match = (st.matches?.matches || []).find((m) => m.id === id);
    if (!match) { $('#brForm').innerHTML = '<div class="empty">경기 데이터를 기다리는 중이에요.</div>'; return; }
    const detail = await loadDetail(id);
    const reaction = st.reactions?.matches?.[id] || null;
    current = { match, detail, reaction };
    renderForm();
    const saved = (store.get(KEY, []) || []).find((n) => n.matchId === id);
    if (saved) { fillForm(saved); showResult(saved, false); }
    else $('#brResult').innerHTML = `<div class="empty">왼쪽에서 내 관전평을 체크하고 <b>전문가와 비교하기</b>를 눌러보세요.<br/><span class="note">이 경기 관련 수집 기사: ${reaction?.count ?? 0}건</span></div>`;
    const side = match.isHome ? 'home' : 'away';
    $('#brPitch').innerHTML = `<h3 style="margin:0 0 10px;font-size:16px">선발 포메이션 · ${esc(match.opp.short)}전</h3>
      <div class="pitch-wrap">${pitchSVG(detail, side)}</div>
      <p class="note" style="margin-top:8px">출처: ESPN 라인업. <a href="#" data-open="${match.id}" style="color:var(--red);font-weight:700">경기 상세 보기 →</a></p>`;
    $('#brPitch [data-open]')?.addEventListener('click', (e) => { e.preventDefault(); openMatch(match.id); });
  }

  function playersFor() {
    const { match, detail } = current;
    const side = match.isHome ? 'home' : 'away';
    const lu = (detail?.lineups?.[side] || []).filter((p) => p.starter || p.subIn);
    const st = subTimes(detail);
    if (lu.length) return lu.map((p) => ({ name: p.name, label: `${p.jersey ? p.jersey + '. ' : ''}${playerKo(p.name)}${p.starter ? (st(p.name).outMin ? ` (${st(p.name).outMin} 교체 아웃)` : '') : ` (${st(p.name).inMin ? st(p.name).inMin + ' ' : ''}교체 투입)`}` }));
    return (getState().players?.players || []).filter((p) => (p.min || 0) > 0).map((p) => ({ name: p.full || p.name, label: p.full || p.name }));
  }

  function renderForm() {
    const { match } = current;
    const tac = getState().tactics;
    const opp = esc(match.opp.short);
    const radio = (name, opts) => `<div class="opts">${opts.map(([v, l], i) => `<input type="radio" name="${name}" id="${name}${i}" value="${v}"><label for="${name}${i}">${l}</label>`).join('')}</div>`;
    $('#brForm').innerHTML = `
      <h3 style="margin:0 0 4px;font-size:18px">${match.isHome ? '리버풀' : opp} ${match.home.score ?? '-'} : ${match.away.score ?? '-'} ${match.isHome ? opp : '리버풀'}</h3>
      <p class="note" style="margin:0 0 18px">${esc(match.compKo)} · ${esc(kst(match.date))} KST · 정답은 없어요, 느낀 대로!</p>
      <div class="q"><span class="ql">① 공은 누가 더 많이 가졌다고 느꼈나요?</span>${radio('pos', [['lfc', '리버풀이 압도'], ['even', '비슷했다'], ['opp', `${opp}가 더 많이`]])}</div>
      <div class="q"><span class="ql">② 슈팅·찬스는 누가 더 많이 만들었나요?</span>${radio('shots', [['lfc', '리버풀'], ['even', '비슷'], ['opp', opp]])}</div>
      <div class="q"><label for="motm">③ 내가 뽑은 리버풀 MOTM</label>
        <select class="input" id="motm" style="width:100%"><option value="">선택 안 함</option>${playersFor().map((p) => `<option value="${esc(p.name)}">${esc(p.label)}</option>`).join('')}</select></div>
      <div class="q"><span class="ql">④ 이 경기를 설명하는 키워드 (최대 4개)</span>
        <div class="opts" id="tagOpts">${tac.topics.map((t) => `<input type="checkbox" name="tags" id="tg-${t.key}" value="${t.key}"><label for="tg-${t.key}" title="${esc(t.ko)}">${esc(t.short)}</label>`).join('')}</div></div>
      <div class="q"><span class="ql">⑤ 리버풀 경기력 평점</span><div class="range-row"><input type="range" id="rate" min="1" max="10" step="0.5" value="6.5"><b id="rateV">6.5</b></div></div>
      <div class="q"><label for="memo">⑥ 한 줄 관전평</label><textarea class="input" id="memo" rows="3" style="width:100%" placeholder="예) 점유는 많았는데 박스 안에서 너무 급했다. 바르콜라 투입 후 왼쪽이 살아남."></textarea></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn red" id="doCompare">⚖️ 전문가와 비교하기</button><button class="btn" id="doSave">💾 저장</button></div>`;
    $('#rate').addEventListener('input', (e) => { $('#rateV').textContent = e.target.value; });
    $$('#tagOpts input').forEach((cb) => cb.addEventListener('change', () => {
      const on = $$('#tagOpts input:checked');
      if (on.length > 4) { cb.checked = false; toast('키워드는 최대 4개까지 고를 수 있어요'); }
    }));
    $('#doCompare').addEventListener('click', () => { const a = readForm(); lastAnswers = a; showResult(a, true); });
    $('#doSave').addEventListener('click', () => { const a = readForm(); a.score = score(a).total; saveNote(a); toast('관전평을 저장했어요 💾'); });
  }

  function readForm() {
    const v = (n) => ($(`input[name="${n}"]:checked`) || {}).value || null;
    return {
      matchId: current.match.id, label: `${current.match.isHome ? 'vs' : '@'} ${current.match.opp.short} (${current.match.home.score}-${current.match.away.score})`,
      date: current.match.date, possession: v('pos'), shots: v('shots'), motm: $('#motm').value || null,
      tags: $$('#tagOpts input:checked').map((x) => x.value), rating: Number($('#rate').value), note: $('#memo').value.trim(), savedAt: new Date().toISOString(),
    };
  }
  function fillForm(a) {
    const set = (n, val) => { const el = $(`input[name="${n}"][value="${val}"]`); if (el) el.checked = true; };
    set('pos', a.possession); set('shots', a.shots);
    if (a.motm) $('#motm').value = a.motm;
    (a.tags || []).forEach((t) => { const el = $(`#tg-${t}`); if (el) el.checked = true; });
    $('#rate').value = a.rating || 6.5; $('#rateV').textContent = a.rating || 6.5;
    $('#memo').value = a.note || '';
  }

  function actual() {
    const { match, detail } = current;
    const side = match.isHome ? 'home' : 'away';
    const oside = side === 'home' ? 'away' : 'home';
    const stat = (k) => { const s = (detail?.stats || []).find((x) => x.key === k); return s ? [s[side], s[oside]] : [null, null]; };
    return { pos: stat('possessionPct'), shots: stat('totalShots'), sot: stat('shotsOnTarget'), xg: detail?.xg ? [detail.xg[side], detail.xg[oside]] : null };
  }
  const bucket3 = (a, b, gap) => (a == null || b == null ? null : a - b >= gap ? 'lfc' : b - a >= gap ? 'opp' : 'even');
  const LBL = { lfc: '리버풀 우세', even: '비슷', opp: '상대 우세' };

  function score(a) {
    const act = actual();
    const reaction = current.reaction;
    const items = [];
    const posB = act.pos[0] != null ? (act.pos[0] >= 55 ? 'lfc' : act.pos[0] <= 45 ? 'opp' : 'even') : null;
    if (posB) {
      const s = !a.possession ? 0 : a.possession === posB ? 1 : (a.possession === 'even' || posB === 'even') ? 0.5 : 0;
      items.push({ w: 20, s, title: '점유율 체감', detail: `실제 ${act.pos[0]}% : ${act.pos[1]}% → <b>${LBL[posB]}</b> · 내 선택: ${a.possession ? LBL[a.possession] : '미선택'}` });
    }
    const shB = bucket3(act.shots[0], act.shots[1], 4);
    if (shB) {
      const s = !a.shots ? 0 : a.shots === shB ? 1 : (a.shots === 'even' || shB === 'even') ? 0.5 : 0;
      items.push({ w: 20, s, title: '슈팅·찬스 체감', detail: `실제 슈팅 ${act.shots[0]} : ${act.shots[1]} (유효 ${act.sot[0] ?? '-'} : ${act.sot[1] ?? '-'}) → <b>${LBL[shB]}</b> · 내 선택: ${a.shots ? LBL[a.shots] : '미선택'}` });
    }
    const ments = reaction?.mentions || [];
    if (ments.length) {
      const last = (n) => fold(n).split(' ').slice(-1)[0];
      const idx = a.motm ? ments.findIndex(([n]) => last(n) === last(a.motm) || fold(n).includes(last(a.motm))) : -1;
      const s = !a.motm ? 0 : idx === 0 ? 1 : idx > 0 && idx < 3 ? 0.6 : idx >= 3 ? 0.3 : 0;
      items.push({ w: 25, s, title: 'MOTM 픽', detail: `경기 후 기사 최다 언급: <b>${esc(playerKo(ments[0][0]))}</b>(${ments[0][1]}회)${ments[1] ? `, ${esc(playerKo(ments[1][0]))}(${ments[1][1]})` : ''} · 내 픽: ${a.motm ? esc(playerKo(a.motm)) + (idx >= 0 ? ` (언급 ${idx + 1}위)` : ' (언급 없음)') : '미선택'}` });
    }
    const hits = reaction?.topicHits || {};
    const ranked = Object.entries(hits).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1]);
    if (ranked.length) {
      const top = new Set(ranked.slice(0, 4).map(([k]) => k));
      const m = (a.tags || []).filter((t) => top.has(t));
      const s = (a.tags || []).length ? m.length / a.tags.length : 0;
      const name = (k) => getState().tactics.topics.find((t) => t.key === k)?.short || k;
      items.push({ w: 35, s, title: '키워드 일치', detail: `전문가 TOP: ${ranked.slice(0, 4).map(([k, v]) => `<b>${esc(name(k))}</b>(${v})`).join(', ')} · 내 키워드 중 일치: ${m.length}/${(a.tags || []).length}` });
    }
    const wsum = items.reduce((n, i) => n + i.w, 0);
    const total = wsum ? Math.round((items.reduce((n, i) => n + i.w * i.s, 0) / wsum) * 100) : null;
    return { items, total, ranked, act };
  }

  function verdict(total) {
    if (total == null) return '아직 비교할 데이터가 부족해요';
    if (total >= 85) return '전문가 빙의 수준 🔥 거의 기자석에 앉아 있었네요';
    if (total >= 65) return '꽤 정확해요! 흐름을 제대로 읽었어요';
    if (total >= 45) return '절반은 맞췄어요 — 팬심과 데이터 사이 어딘가';
    return '독자적인 시각! 데이터와 다른 걸 봤을 수도 있어요';
  }

  function showResult(a, fresh) {
    const { match, reaction } = current;
    const r = score(a);
    const pct = r.total ?? 0;
    const col = pct >= 65 ? 'var(--win)' : pct >= 45 ? '#ca8a04' : 'var(--red-hot)';
    const tac = getState().tactics;
    const maxHit = Math.max(1, ...Object.values(reaction?.topicHits || { a: 1 }));
    const topicBars = (r.ranked.length ? r.ranked : []).slice(0, 7).map(([k, v]) => {
      const t = tac.topics.find((x) => x.key === k);
      return `<div class="bar ${a.tags?.includes(k) ? 'mine' : ''}"><span>${esc(t?.short || k)}${a.tags?.includes(k) ? ' ✔' : ''}</span><span class="tr"><i style="width:${(v / maxHit) * 100}%"></i></span><span>${v}</span></div>`;
    }).join('');
    const ments = (reaction?.mentions || []).slice(0, 5).map(([n, c]) => `<span class="tag">${esc(playerKo(n))} ${c}</span>`).join('');
    const icon = (s) => (s >= 0.99 ? '<span class="ok">✔</span>' : s > 0 ? '<span class="mid">△</span>' : '<span class="no">✕</span>');
    const srcs = (reaction?.items || []).slice(0, 10).map((n) => `<div class="react-item">${tierBadge(n.tier)} <a href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a><small>${esc(n.source)} · ${timeAgo(n.published)}${/[가-힣]/.test(n.title) ? '' : ` · <a class="tr-link" href="https://translate.google.com/?sl=auto&tl=ko&op=translate&text=${encodeURIComponent(n.title)}" target="_blank" rel="noopener">🌐 제목 번역</a>`}</small></div>`).join('');
    $('#brResult').innerHTML = `
      <div class="sync">
        <div class="gauge" style="background:conic-gradient(${col} ${pct * 3.6}deg, rgba(17,17,17,.07) 0)">
          <div style="position:absolute;inset:12px;border-radius:50%;background:var(--panel);display:grid;place-items:center"><div class="v">${r.total ?? '--'}<small>% SYNC</small></div></div>
        </div>
        <div><h3 style="margin:0 0 6px;font-size:18px">${esc(verdict(r.total))}</h3>
          <p class="note" style="margin:0">비교 근거: ESPN 경기 스탯 + 경기 후 ${reaction?.count ?? 0}개 기사·영상·코멘트에서 추출한 키워드/선수 언급</p></div>
      </div>
      <ul class="checks" style="margin-top:14px">${r.items.map((i) => `<li>${icon(i.s)}<div><b>${esc(i.title)}</b><br/><span class="note">${i.detail}</span></div></li>`).join('') || '<li><span></span><div class="note">경기 후 기사가 모이면(보통 종료 후 1~6시간) 더 정확해져요.</div></li>'}</ul>
      ${topicBars ? `<h4 style="margin:18px 0 8px;font-size:14px">전문가·언론이 많이 말한 포인트 <span class="note">(빨간색 = 내가 고른 것)</span></h4><div class="bars">${topicBars}</div>` : ''}
      ${ments ? `<h4 style="margin:14px 0 6px;font-size:14px">가장 많이 언급된 선수</h4><div>${ments}</div>` : ''}
      ${srcs ? `<h4 style="margin:16px 0 6px;font-size:14px">근거가 된 경기 후 반응</h4>${srcs}` : ''}`;
    if (fresh) toast(`싱크로율 <b>${r.total ?? '--'}%</b> — ${esc(verdict(r.total))}`);
  }

  function saveNote(a) {
    const notes = (store.get(KEY, []) || []).filter((n) => n.matchId !== a.matchId);
    notes.unshift(a);
    store.set(KEY, notes.slice(0, 80));
    renderSaved();
  }
  function renderSaved() {
    const notes = store.get(KEY, []) || [];
    $('#savedNotes').innerHTML = notes.length ? notes.map((n) => `
      <div class="s"><div><b>${n.score ?? '--'}%</b> &nbsp;${esc(n.label)} <span class="note">· ${esc(kst(n.date))}</span><br/><span class="note">${esc(n.note || '(메모 없음)')}</span></div>
      <div style="display:flex;gap:6px"><button class="btn sm" data-load="${n.matchId}">열기</button><button class="btn sm ghost" data-del="${n.matchId}">삭제</button></div></div>`).join('')
      : '<div class="empty">아직 저장한 관전평이 없어요. 경기를 보고 첫 기록을 남겨보세요!</div>';
    $$('#savedNotes [data-load]').forEach((b) => b.addEventListener('click', () => { $('#brMatch').value = b.dataset.load; select(b.dataset.load); $('#bootroom').scrollIntoView(); }));
    $$('#savedNotes [data-del]').forEach((b) => b.addEventListener('click', () => {
      store.set(KEY, (store.get(KEY, []) || []).filter((n) => n.matchId !== b.dataset.del)); renderSaved();
    }));
  }
  async function exportNotes() {
    const text = JSON.stringify({ exportedAt: new Date().toISOString(), notes: store.get(KEY, []) }, null, 2);
    try { await navigator.clipboard.writeText(text); toast('클립보드에 복사했어요. Claude에게 붙여넣고 "관전평 저장해줘"라고 말하면 돼요.'); }
    catch { const w = window.open('', '_blank'); if (w) { w.document.body.innerHTML = `<pre style="white-space:pre-wrap">${esc(text)}</pre>`; } }
  }

  $('#brMatch').addEventListener('change', (e) => select(e.target.value));
  $('#exportNotes').addEventListener('click', exportNotes);

  return {
    refresh() {
      renderStatic();
      const id = renderPicker();
      if (id && (!current || current.match.id !== id)) select(id);
      else if (current) current.reaction = getState().reactions?.matches?.[current.match.id] || current.reaction;
      renderSaved();
    },
    focus(id) { $('#brMatch').value = id; select(id); document.getElementById('bootroom').scrollIntoView({ behavior: 'smooth' }); },
  };
}
