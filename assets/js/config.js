// 저장소/데이터 위치 설정 — 포크해서 쓰면 owner/repo 만 바꾸면 됩니다.
export const CONFIG = {
  owner: 'yjtak-sqe',
  repo: 'bigfan_of_liverpool',
  dataBranch: 'data',
  teamId: '364',
  pollMs: 60_000,      // 평소 데이터 확인 주기
  livePollMs: 30_000,  // 경기 중 확인 주기
};

// GitHub Pages(…github.io)에서 열면 주소에서 owner/repo 를 자동 추론
(() => {
  const m = location.hostname.match(/^([^.]+)\.github\.io$/i);
  if (m) {
    CONFIG.owner = m[1];
    const seg = location.pathname.split('/').filter(Boolean)[0];
    if (seg) CONFIG.repo = seg;
  }
})();

export const DATA_URLS = (name) => {
  const bust = Math.floor(Date.now() / 60000);
  // 'refs/heads/브랜치' 전체 경로를 써야 raw CDN이 오래된 사본을 붙잡고 있지 않음 (짧은 'data/' 경로는 1시간 넘게 갱신 안 된 사례)
  const raw = `https://raw.githubusercontent.com/${CONFIG.owner}/${CONFIG.repo}/refs/heads/${CONFIG.dataBranch}/${name}?t=${bust}`;
  const local = `./data-out/${name}?t=${bust}`;
  return new URLSearchParams(location.search).has('local') ? [local, raw] : [raw, local];
};
