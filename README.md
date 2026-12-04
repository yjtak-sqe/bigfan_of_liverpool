# 🔴 BIGFAN OF LIVERPOOL — 나만의 안필드

> 안필드의 함성을, 내 손 안에. 리버풀 뉴스 · 인사이더 · 경기 · 스탯 · 전술 비교까지 **자동으로 업데이트**되는 개인 덕질 페이지.

![stack](https://img.shields.io/badge/stack-HTML%20%2B%20Vanilla%20JS-c8102e) ![data](https://img.shields.io/badge/data-GitHub%20Actions%20%E2%86%92%20data%20branch-111) ![ynwa](https://img.shields.io/badge/-YNWA-c8102e)

## 무엇을 하나요?

| 섹션 | 내용 | 데이터 |
|---|---|---|
| 🏟️ **히어로 (My Anfield)** | 플러드라이트·관중석 애니메이션, 다음 경기 카운트다운 / 라이브 스코어, Kop 카드섹션 모드 | ESPN |
| 📰 **오늘의 브리핑** | Claude가 여러 매체를 읽고 쓴 매치데이 프로그램 스타일 요약 | `content/briefing.json` |
| 🗓️ **경기센터 (Main Stand)** | 최근 폼, 시즌 기록, 다가오는 일정(KST), 결과, 경기별 스탯·타임라인·포메이션·라인업·경기 후 반응 | ESPN |
| 🗞️ **뉴스·인사이더 (The Kop)** | 공식·현지 기자·분석·유튜브·국내 언론을 신뢰도 티어로 분류, 인사이더 레이더, 새 소식 알림 | RSS · Google News · YouTube · Reddit |
| 🧠 **전술실 (The Boot Room)** | 내 관전평(점유·슈팅 체감, MOTM, 키워드, 평점) → 실제 스탯과 경기 후 기사 키워드로 **싱크로율** 계산, 쉬운 전술 용어 사전 | ESPN + 수집 기사 |
| 📊 **스쿼드 스탯** | 골·도움·xG·xA·출전시간·폼 정렬 테이블, 부상/결장 현황 | Fantasy Premier League |
| 🏆 **순위표** | 프리미어리그 / 챔피언스리그 | ESPN |
| 🎙️ **인사이더 티어 & 소스** | 기자 티어 리스트, 공식·데이터·팬 채널·국내 시청처 디렉토리, 수집 상태 모니터 | `config/sources.json` |

## 어떻게 '실시간'으로 업데이트되나요?

```
GitHub Actions (15분마다, .github/workflows/collect.yml)
  └─ scripts/collect.mjs
       ├─ 뉴스: BBC·Guardian·Echo·Sky·This Is Anfield RSS, Google News(영/한, 기자별 쿼리), YouTube 채널, Reddit
       ├─ 경기: ESPN 일정·결과·경기 상세(스탯/라인업/이벤트)·순위
       ├─ 선수: FPL 공식 API (기록 + 부상 뉴스)
       └─ 경기 후 반응: 종료 80분~4일 사이 기사 자동 매칭 → 키워드/선수 언급 집계
  └─ 결과를 'data' 브랜치에 저장 (커밋 1개로 덮어써서 저장소가 커지지 않음)

경기 시작 30분 전 ~ 종료 25분 후: 같은 작업 안에서 90초 간격 '라이브 모드'

웹페이지 (index.html)
  └─ raw.githubusercontent.com 의 data 브랜치 JSON 을 1분(경기 중 30초)마다 확인
       → 새 기사 감지 시 토스트 알림, 골이 들어가면 관중석이 들썩
```

* 서버·DB 없음. 전부 GitHub 무료 기능으로 동작합니다. (자동 번역만 선택 사항으로 Microsoft 번역 키를 씁니다 ↓)
* GitHub의 cron은 몇 분씩 밀릴 수 있어요. 바로 갱신하려면 **Actions → Collect Liverpool data → Run workflow**.
* 공개 저장소에서 60일간 활동이 없으면 GitHub가 예약 작업을 멈출 수 있어요. 그땐 Actions 탭에서 다시 켜면 됩니다.

## 영어 기사 자동 번역 (선택)

수집기가 영어 기사 제목·요약을 **Microsoft Translator 무료 등급(F0, 월 200만 자)**으로 미리 번역해 두고, 페이지는 한국어 제목을 먼저 보여줍니다(원문은 카드의 '원문 보기'). 키가 없으면 지금처럼 원문 + 구글 번역 링크로 동작합니다.

1. [Azure 포털](https://portal.azure.com)에서 **리소스 만들기 → Translator** → 가격 책정 계층 **Free F0**, 지역은 예: Korea Central
2. 만든 리소스의 **키 및 엔드포인트**에서 `키 1` 과 `위치/지역` 확인
3. GitHub 저장소 **Settings → Secrets and variables → Actions → New repository secret**
   * `MS_TRANSLATOR_KEY` = 키 1
   * `MS_TRANSLATOR_REGION` = 위치/지역 (예: `koreacentral`)
4. 다음 수집부터 번역 시작. 처음엔 쌓인 기사(약 10만 자)를 15분마다 4만 자씩 나눠 번역해요.

* 번역 캐시는 data 브랜치 `translations.json`. 같은 문장은 다시 번역하지 않아요.
* 월 190만 자에서 스스로 멈춰 무료 한도를 넘지 않게 했어요 (`MS_TRANSLATOR_MONTHLY_LIMIT` 로 조정).
* 선수·상대팀 이름은 `content/tactics.json` 의 한글 표기대로 옮기도록 번역기에 사전을 같이 보냅니다.
* 상태는 페이지 하단 **수집 상태 → 🌐 자동 번역 (Microsoft)** 에서 확인.

## 네이버 카페 최신 공개글 (선택)

뉴스 섹션 아래에 리버풀 팬카페(`cafe.naver.com/lfckorea`)의 최신 공개글 목록을 보여줍니다. **네이버 검색 API(카페글 검색)** 결과를 그대로 표시하는 방식이라, 회원 전용 글은 나오지 않을 수 있어요.

1. [네이버 클라우드 플랫폼](https://www.ncloud.com) 콘솔에서 **NAVER API HUB** 이용 신청
2. Application 등록(검색 API 사용) → **Client ID / Client Secret** 확인
3. GitHub 저장소 **Settings → Secrets and variables → Actions** 에
   * `NAVER_API_HUB_CLIENT_ID` = Client ID
   * `NAVER_API_HUB_CLIENT_SECRET` = Client Secret
4. 다음 수집부터 표시 (15분마다 약 10회 호출, 하루 한도 25,000회)

* 네이버 검색 API 약관(2026-09-07 개정)에 맞춰 결과는 **가공 없이 별도 칸**에 출처·원본 링크와 함께 보여주고, 이 데이터는 뉴스·번역·분석·브리핑에 **쓰지 않습니다**.
* 카페·검색어는 `config/sources.json` → `naverCafe` 에서 바꿀 수 있어요.

## 웹페이지로 열기 (GitHub Pages)

1. 저장소 **Settings → Pages**
2. **Source: Deploy from a branch**, **Branch: `main` / `(root)`** → Save
3. 1~2분 뒤 `https://<계정>.github.io/bigfan_of_liverpool/` 에서 열림

로컬에서 보기: `npm run serve` 후 `http://localhost:8080` (수집 데이터는 GitHub의 data 브랜치에서 읽어옵니다)

## 커스터마이즈

| 하고 싶은 것 | 고칠 곳 |
|---|---|
| 뉴스 소스 추가/삭제, 티어 조정 | `config/sources.json` → `feeds` (`enabled:false` 로 끄기) |
| 유튜브 채널이 엉뚱하게 잡힘 | 해당 feed 에 `"channelId": "UC..."` 직접 지정 |
| 기자 티어 리스트 | `config/sources.json` → `people` |
| 전술 키워드·용어 사전·선수 한글 이름 (번역 표기에도 쓰임) | `content/tactics.json` |
| 자동 번역 동작 (한도·속도) | `scripts/translate.mjs`, 워크플로 env |
| 브리핑 | `content/briefing.json` (Claude에게 "브리핑 업데이트해줘") |
| 색상·폰트 | `assets/css/style.css` 의 `:root` |

## Claude와 같이 쓰는 법

이 저장소는 Claude가 계속 관리하도록 만들어졌습니다. 예를 들어:

- "브리핑 최신으로 업데이트해줘" → 웹 조사 후 `content/briefing.json` 갱신
- "첼시전 끝났는데 전문가 평가 정리해줘" → 경기 후 반응을 읽고 브리핑에 매치 리포트 추가
- "Tier 1 기자 하나 더 추가해줘" / "국내 유튜버 ○○ 추가해줘" → `config/sources.json` 수정
- 전술실에서 **📋 전체 내보내기** → 붙여넣고 "관전평 저장해줘" → `content/my-notes/` 에 영구 기록

## 원칙

- **비공식 팬 페이지**입니다. Liverpool FC와 무관하며, 구단 엠블럼·로고는 사용하지 않고 직접 만든 엠블럼을 씁니다.
- 기사·영상은 제목과 짧은 요약만 보여주고 원문으로 연결합니다. 저작권은 각 매체에 있습니다.
- 선수 사진은 쓰지 않고 등번호 아바타로 대신합니다.
- 리버풀 팬 문화를 존중해 **The Sun** 기사는 수집하지 않습니다.
- 티어는 리버풀 팬 커뮤니티의 통념을 참고한 주관적 분류입니다. 언제든 바꾸세요.

**YNWA** 🔴
