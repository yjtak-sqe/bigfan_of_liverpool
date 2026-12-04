// =====================================================================
//  안필드 스탠드 — 캔버스로 그린 관중석 (깃발·머플러·폰 플래시·카드섹션)
// =====================================================================
const RED = [200, 16, 46];
const RED2 = [150, 10, 30];
const WHITE = [245, 242, 236];
const DARK = [226, 214, 216];   // 라이트 테마: 빈 좌석/밝은 옷
const GOLD = [246, 235, 97];

export function initKop(canvas) {
  const ctx = canvas.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, dpr = 1, cell = 9, cols = 0, rows = 0;
  let fans = [];
  let mosaic = null;           // 카드섹션 목표 패턴 (Uint8Array)
  let mosaicT0 = 0;
  let mosaicOn = false;
  let running = true;
  let t = 0;
  let pulse = 0;               // 골 셀레브레이션 강도

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cell = W < 600 ? 7 : W < 1000 ? 8 : 9;
    cols = Math.ceil(W / cell) + 1;
    rows = Math.ceil(H / cell);
    fans = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const r = Math.random();
        fans.push({
          base: r < 0.74 ? RED : r < 0.87 ? WHITE : r < 0.96 ? RED2 : DARK,
          ph: Math.random() * Math.PI * 2,
          amp: 0.6 + Math.random() * 1.2,
          scarf: Math.random() < 0.08,
          flash: 0,
        });
      }
    }
    if (mosaicOn) buildMosaic(mosaicText);
  }

  let mosaicText = 'YNWA';
  function buildMosaic(text) {
    mosaicText = text;
    const off = document.createElement('canvas');
    off.width = cols; off.height = rows;
    const o = off.getContext('2d');
    o.fillStyle = '#000'; o.fillRect(0, 0, cols, rows);
    o.fillStyle = '#fff';
    o.textAlign = 'center'; o.textBaseline = 'middle';
    let size = Math.floor(rows * 0.72);
    o.font = `${size}px "Bebas Neue", Impact, sans-serif`;
    while (o.measureText(text).width > cols * 0.9 && size > 6) { size--; o.font = `${size}px "Bebas Neue", Impact, sans-serif`; }
    o.fillText(text, cols / 2, rows * 0.56);
    const d = o.getImageData(0, 0, cols, rows).data;
    mosaic = new Uint8Array(cols * rows);
    for (let i = 0; i < cols * rows; i++) mosaic[i] = d[i * 4] > 110 ? 1 : 0;
    mosaicT0 = performance.now();
  }

  function draw(now) {
    t = now / 1000;
    ctx.clearRect(0, 0, W, H);
    // 지붕 그림자 + 스탠드 단차
    const g = ctx.createLinearGradient(0, 0, 0, H);
    // 위쪽은 하늘(흰색)로 자연스럽게 녹아들게
    g.addColorStop(0, 'rgba(255,255,255,0.97)'); g.addColorStop(0.14, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    const flipAge = mosaicOn ? (now - mosaicT0) / 1000 : 0;
    const sz = cell * 0.62;
    for (let y = 0; y < rows; y++) {
      const rowDepth = y / rows;                       // 0(위) → 1(아래)
      const light = Math.min(1.08, 0.86 + rowDepth * 0.24); // 낮 경기: 전체적으로 밝게
      for (let x = 0; x < cols; x++) {
        const f = fans[y * cols + x];
        let c = f.base;
        let bob = Math.sin(t * 2.2 + f.ph + x * 0.05) * f.amp * (0.4 + pulse * 2.2);
        if (mosaicOn && mosaic) {
          const reveal = flipAge * 18 - y * 0.6;        // 위에서 아래로 카드가 뒤집힘
          if (reveal > 0) { c = mosaic[y * cols + x] ? WHITE : RED; bob *= 0.25; }
        }
        if (!mosaicOn && Math.random() < 0.0009) f.flash = 1; // 폰 플래시
        let r = c[0] * light, gg = c[1] * light, b = c[2] * light;
        if (f.flash > 0) { r = gg = b = 255 * f.flash + r * (1 - f.flash); f.flash -= 0.08; }
        ctx.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`;
        const px = x * cell + ((y % 2) * cell) / 2 - cell / 2;
        const py = y * cell + bob;
        ctx.fillRect(px, py, sz, sz);
        if (f.scarf && !mosaicOn) {
          // 머리 위로 흔드는 레드/화이트 머플러
          const sw = cell * 2.6, sy = py - cell * 0.7 + Math.sin(t * 5 + f.ph) * 2.5;
          for (let k = 0; k < 6; k++) {
            ctx.fillStyle = k % 2 ? `rgba(245,242,236,${0.9 * light})` : `rgba(200,16,46,${light})`;
            ctx.fillRect(px - sw / 2 + (k * sw) / 6, sy, sw / 6 + 0.5, cell * 0.35);
          }
        }
      }
    }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // 깃발 (Kop 의 대형 배너 느낌)
    if (!mosaicOn) drawFlags();
    pulse *= 0.985;
  }

  const flags = [0.04, 0.16, 0.8, 0.92].map((x, i) => ({ x: x + (Math.random() - 0.5) * 0.02, ph: Math.random() * 6, c: i % 2 ? WHITE : GOLD }));
  function drawFlags() {
    for (const fl of flags) {
      const bx = fl.x * W, by = H * 0.18;
      const fw = Math.min(90, W * 0.08), fh = fw * 0.55;
      ctx.strokeStyle = 'rgba(90,90,90,0.55)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(bx, by + fh + 30); ctx.lineTo(bx, by - 6); ctx.stroke();
      ctx.beginPath();
      for (let i = 0; i <= 12; i++) {
        const u = i / 12;
        const yy = by + Math.sin(t * 3 + fl.ph + u * 5) * 5 * u;
        i ? ctx.lineTo(bx + u * fw, yy) : ctx.moveTo(bx, yy);
      }
      for (let i = 12; i >= 0; i--) {
        const u = i / 12;
        const yy = by + fh + Math.sin(t * 3 + fl.ph + u * 5) * 5 * u;
        ctx.lineTo(bx + u * fw, yy);
      }
      ctx.closePath();
      ctx.fillStyle = fl.c === GOLD ? 'rgba(200,16,46,0.95)' : 'rgba(245,242,236,0.92)';
      ctx.fill();
      ctx.fillStyle = fl.c === GOLD ? 'rgba(246,235,97,0.95)' : 'rgba(200,16,46,0.95)';
      ctx.font = `${Math.round(fh * 0.5)}px "Bebas Neue", Impact, sans-serif`;
      ctx.textBaseline = 'middle';
      ctx.fillText(fl.c === GOLD ? 'LFC' : 'KOP', bx + fw * 0.18, by + fh * 0.52 + Math.sin(t * 3 + fl.ph + 2.5) * 2.5);
    }
  }

  function loop(now) {
    if (running) draw(now);
    requestAnimationFrame(loop);
  }

  resize();
  addEventListener('resize', () => { clearTimeout(resize._t); resize._t = setTimeout(resize, 150); });
  new IntersectionObserver(([e]) => { running = e.isIntersecting; }).observe(canvas);
  if (reduce) { draw(0); } else { requestAnimationFrame(loop); }

  return {
    setMosaic(on, text = 'YNWA') {
      mosaicOn = on;
      // 카드섹션 모드에서는 스탠드가 화면 전체로 커지므로 크기를 다시 잡는다
      requestAnimationFrame(() => { resize(); if (on) buildMosaic(text); if (reduce) draw(performance.now() + 10000); });
    },
    celebrate() { pulse = 1; for (const f of fans) if (Math.random() < 0.15) f.flash = 1; },
  };
}
