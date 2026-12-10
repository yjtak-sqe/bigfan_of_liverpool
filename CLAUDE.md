# CLAUDE.md — bigfan_of_liverpool 작업 가이드

이 저장소는 사용자의 개인 리버풀 팬 페이지입니다. 사용자는 한국어로 소통하며, Claude를 통해 내용을 주기적으로 갱신합니다.

## 구조
- `index.html`, `assets/` — 정적 웹페이지 (빌드 없음, ES 모듈)
- `scripts/collect.mjs` — 수집기. GitHub Actions(`.github/workflows/collect.yml`)가 15분마다 실행해 결과를 **`data` 브랜치**에 강제 푸시(커밋 1개 유지). main 에 데이터 파일을 커밋하지 말 것.
- `config/sources.json` — 피드·기자 티어·디렉토리
- `assets/js/espn.js` — ESPN 경기·순위·상세 정리 (수집기와 페이지가 같이 씀 → DOM·Node 전용 기능 쓰지 말 것). 수집이 20분 넘게 밀리면 페이지가 이걸로 ESPN을 직접 불러 일정·결과·순위를 갱신
- `content/briefing.json` — Claude가 직접 쓰는 브리핑 (사람이 읽는 요약)
- `content/tactics.json` — 싱크로율 키워드, 용어 사전, 선수/상대팀 한글 표기
- `scripts/naver-cafe.mjs` — 네이버 카페(lfckorea) 최신 공개글. NAVER API HUB 검색 API 결과를 data 브랜치 `cafe.json` 에 그대로 저장 (시크릿 `NAVER_API_HUB_CLIENT_ID`·`NAVER_API_HUB_CLIENT_SECRET`)
- `scripts/translate.mjs` — 영어 제목·요약 자동 번역 (Microsoft Translator F0, 시크릿 `MS_TRANSLATOR_KEY`·`MS_TRANSLATOR_REGION`). 캐시는 data 브랜치 `translations.json`

## 브리핑 업데이트 요청을 받으면
1. 웹 검색으로 최신 결과·순위·감독 발언·부상·이적 소식을 확인 (현재 시즌·감독을 기억에 의존하지 말 것)
2. `content/briefing.json` 의 `updated`(KST ISO), `edition`, `headline`, `lead`, `cards`, `fixtures`(KST), `watchPoints`, `sources` 갱신
3. 사실은 출처와 일치하게, 문장은 직접 쓴 한국어로. 기사 문장을 옮겨 적지 말 것. 추측·의견은 '관전 포인트'에만.
4. 커밋 메시지 예: `briefing: 12/6 첼시전 리뷰 반영`

## 관전평 저장 요청을 받으면
사용자가 붙여넣은 JSON(`notes` 배열)을 `content/my-notes/YYYY-MM.json` 에 합쳐 저장 (matchId 기준 중복 제거).

## 주의
- 구단 엠블럼/리버버드 로고, 선수 사진은 넣지 않는다 (직접 만든 `assets/img/emblem.svg` 사용).
- The Sun 은 `blockedPublishers` 로 제외 유지.
- `cafe.json`(네이버 검색 API 결과)은 화면 표시 전용. 네이버 검색 API 약관상 브리핑·요약·분석·번역에 쓰지 말고, 다른 콘텐츠와 섞지 말 것. 카페 '팬 여론'은 사용자가 직접 공유한 캡처·글로만 정리하고 원문·닉네임은 옮기지 않는다.
- 수집 스크립트 수정 후에는 `node --check scripts/collect.mjs` 로 확인.
