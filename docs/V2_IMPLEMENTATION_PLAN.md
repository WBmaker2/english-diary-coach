# AI 영어일기 첨삭 노트 1.1 구현 계획 (백엔드 없음)

| 항목 | 내용 |
| --- | --- |
| 문서 버전 | 1.0 |
| 작성일 | 2026-12-25 |
| 기준 문서 | `docs/design/english-diary-coach.md` (v0.1 초안) |
| 원칙 | 서버·계정·DB·운영자 키 없음. 정적 빌드(PWA) + 브라우저 저장소 + 사용자 Gemini 키(BYOK)만 사용 |

---

## 1. 목표

1.0에서 만든 오프라인 기본 루프(AI 없이도 작성·자가 점검·저장·기록·통계·리포트)를 유지하면서, 백엔드 없이 가능한 개선·발전 항목을 최대한 구현한다.

- 데이터는 계속 브라우저(IndexedDB / localStorage)에만 둔다.
- 외부로 나가는 요청은 사용자가 동의한 Gemini 호출뿐이다.
- 모든 새 기능은 백엔드 없이 파일(JSON/ZIP/PNG)·링크·브라우저 기능만으로 동작해야 한다.

---

## 2. 구현 범위

### 2.1 개선 항목 (품질·안정성·접근성)

| # | 항목 | 구현 내용 | 주요 파일 | 검증 |
| --- | --- | --- | --- | --- |
| A1 | 응답 형식 내성 | 모델이 JSON을 코드 펜스로 감싸도 파싱하도록 보정(스키마 검증은 그대로) | `src/ai/gemini.ts` | 단위 테스트 |
| A2 | PWA 업데이트 배너 | `registerType: "prompt"`로 바꾸고 새 버전 준비 시 하단 배너(새 버전으로 새로고침/나중에) | `vite.config.ts`, `src/ui/pwa-update.ts`, `src/main.ts` | 단위(jsdom) + 기존 오프라인 E2E |
| A3 | 백업 알림 | 일기가 30개 이상이고 마지막 백업/숨김 이후 30개 이상 쌓이면 홈에 백업 배너. 내보내기(JSON/TXT/ZIP) 시 자동 해제 | `src/storage/reminders.ts`, `src/ui/home.ts`, `src/ui/settings.ts` | 단위 + E2E |
| A4 | 1,000개 한도 관리 | 저장 개수 표시, 900개 이상 경고, 오래된 일기 정리 도구(1년 이상·최근 500개 유지·가장 오래된 100개) | `src/domain/cleanup.ts`, `src/storage/idb.ts`, `src/app/store.ts`, `src/ui/settings.ts` | 단위 + E2E |
| A5 | 글자 크기 3단계 | `md / lg / xl`(기본/크게/아주 크게), 설정·가져오기·CSS 반영 | `src/domain/types.ts`, `src/ui/settings.ts`, `src/styles/main.css`, `src/storage/transfer.ts` | 단위 + 320px 넘침 E2E |
| A6 | 모바일 입력 보조 | 입력창 포커스 시 스크롤 여유(`scroll-margin`, `scroll-padding`), 자가 점검 항목별 도움말 접기 | `src/styles/main.css`, `src/domain/self-check.ts`, `src/ui/self-check-panel.ts` | 수동/스타일 확인 |
| A7 | 진단 정보 복사 | 앱 버전·브라우저·개수·설정 요약만 JSON으로 복사(일기 본문·제목·API 키 제외) | `src/domain/diagnostics.ts`, `src/ui/settings.ts` | 단위 + E2E |
| A8 | 빌드 예산 점검 | 초기 HTML+CSS+JS gzip 150KB 이하, CSP·매니페스트 포함 여부 자동 검사 스크립트 | `scripts/check-budget.mjs` | 스크립트 |
| A9 | 교차 브라우저 | Playwright에 WebKit·Firefox 스모크 프로젝트 추가 | `playwright.config.ts`, `tests/e2e/cross-browser.spec.ts` | E2E |
| A10 | 퍼징 단위 테스트 | 문장 분리·diff·가져오기 검증에 무작위 입력 불변성 테스트 | `tests/unit/fuzz.test.ts` | 단위 |

### 2.2 발전 항목 (기능 확장)

| # | 항목 | 구현 내용 | 주요 파일 | 검증 |
| --- | --- | --- | --- | --- |
| B1 | 질문 팩 | 내장 팩 5종(기본 + 시험 기간·방학·여행·진로, 각 30문항), 설정에서 선택 | `src/data/question-packs.json`, `src/domain/prompts.ts`, `src/ui/settings.ts` | 단위 + E2E |
| B2 | 사용자 질문 팩 | JSON 파일 가져오기/내보내기, 현재 팩 삭제, 공유 링크(해시+base64url)로 배포·가져오기 화면(`#/pack`) | `src/domain/pack-codec.ts`, `src/storage/question-packs.ts`, `src/ui/pack-share.ts`, `src/app/store.ts` | 단위 + E2E |
| B3 | 수준 모드 | 입문(2문장)/보통(3문장)/도전(5문장·이유). 질문 선택 풀과 시스템 지시, 화면 안내만 조정 | `src/domain/prompts.ts`, `src/ai/prompt.ts`, `src/ai/gemini.ts`, `src/ui/home.ts`, `src/ui/writer.ts`, `src/ui/settings.ts` | 단위 + E2E |
| B4 | 질문 카드 인쇄 | 현재 질문 팩을 A4 카드로 인쇄하는 화면(`#/question-cards`)과 인쇄 CSS | `src/ui/question-cards.ts`, `src/styles/print.css`, `src/app/router.ts` | E2E |
| B5 | 비교 카드 PNG | 첨삭 전→후(최대 2쌍)를 Canvas로 1080×1350 PNG 저장 | `src/ui/compare-card.ts`, `src/ui/feedback-view.ts` | 단위 + E2E(다운로드) |
| B6 | 8주 태그 추이 | 최근 8주 주별 태그 횟수 히트맵 표(숫자+색, 스크린리더용 캡션) | `src/domain/stats.ts`, `src/ui/stats.ts` | 단위 + E2E |
| B7 | 오류 노트북 | 상위 태그마다 연습 문장 3개를 접어서 제공 | `src/data/tags.ts`, `src/ui/stats.ts` | 단위 |
| B8 | 주간 목표 돌아보기 | 지난주에 세운 목표를 보여 주고 “지켰어요” 자기 체크 저장 | `src/storage/draft.ts`, `src/ui/weekly-report.ts` | 단위 + E2E |
| B9 | 리포트 공유 | Web Share API가 있으면 요약 텍스트 공유(지원 브라우저에서만 버튼 표시) | `src/domain/stats.ts`, `src/ui/weekly-report.ts` | 단위 + E2E(스텁) |
| B10 | ZIP 백업·복원 | 자체 ZIP(STORE) 생성으로 JSON+텍스트+안내 포함, `.zip` 가져오기 지원 | `src/storage/zip.ts`, `src/storage/transfer.ts`, `src/ui/settings.ts` | 단위 + E2E |
| B11 | 익명 반 요약 | 학생이 익명 집계 JSON 내보내기, 교사가 여러 파일을 로컬에서 합쳐 반 통계 보기(`#/class-summary`) | `src/domain/class-summary.ts`, `src/ui/class-summary.ts`, `src/ui/settings.ts` | 단위 + E2E |
| B12 | 표현 노트 | 첨삭의 대안 표현/문장을 “표현 노트”에 담고 `#/notes`에서 모아 보기·검색·삭제·텍스트 복사 | `src/storage/notes.ts`, `src/ui/notes.ts`, `src/ui/feedback-view.ts` | 단위 + E2E |

### 2.3 이번 범위에서 제외(이유 명시)

| 항목 | 제외 이유 |
| --- | --- |
| 실제 Gemini 키 스모크 테스트 | 실제 키가 없어 자동화 불가. 모킹 E2E로 계약을 검증하고 수동 체크리스트를 남김 |
| OpenAI 호환 등 추가 AI 제공자 | 설계 문서의 Gemini BYOK·CSP(`connect-src` 고정)를 유지하기 위해 보류 |
| Web Speech 받아쓰기 | 브라우저 지원·권한 편차가 커서 핵심 흐름 안정성을 해칠 수 있음 |
| 시각 회귀 스냅샷 | 기준 이미지 유지 비용이 크고 CSS 변경 때마다 취약. 대신 320px 넘침·인쇄 미디어 E2E로 대체 |
| 서버 동기화·계정·교사 원격 열람 | 백엔드 없음 원칙의 비목표 |

---

## 3. 데이터·타입 변경

- `Settings`에 `fontSize: "md" | "lg" | "xl"`, `level: "easy" | "normal" | "challenge"`, `questionPack: string` 추가(기본값 `normal`, `default`).
- `PromptPack` 타입 추가: `{ id, name, description, prompts, builtin? }`.
- 저장소 키 추가(모두 localStorage):
  - `english-diary-coach:v1:customPacks` — 사용자 질문 팩
  - `english-diary-coach:v1:weeklyGoalCheck` — 주별 목표 자기 체크
  - `english-diary-coach:v1:backupReminder` — 백업 알림 기준 개수
  - `english-diary-coach:v1:expressionNotes` — 표현 노트
- IndexedDB 버전은 1 유지(스토어 변경 없음). 일괄 삭제 트랜잭션만 추가.
- 내보내기 JSON `settings`에 새 설정 3개 포함(키·초안은 계속 제외).

---

## 4. 구현 순서

1. **기반 정리**: 타입·설정 확장, 질문 팩 데이터, 프롬프트/수준 로직, AI 요청 보강, 관련 단위 테스트 갱신
2. **저장소 확장**: ZIP, 커스텀 팩 저장·코덱, 백업 알림, 목표 체크, 표현 노트, 일괄 삭제, 스토어 메서드
3. **도메인 확장**: 8주 추이, 공유 텍스트, 정리 선택, 익명 반 요약, 진단, 태그 연습·체크리스트 도움말, 단위 테스트
4. **UI 확장**: 설정, 홈, 작성, 첨삭, 통계, 리포트, 질문 카드, 팩 공유, 반 요약, 표현 노트, PWA 배너
5. **스타일**: 새 컴포넌트(라이트/다크/모바일/인쇄), `xl` 글자 크기
6. **검증**: 단위 전체, 빌드, E2E(기존 22개 + 신규), WebKit/Firefox 스모크, 예산 스크립트, 320px 넘침 확인, 수동 화면 점검
7. **문서**: `README.md`, `docs/UPDATELOG.md`, 이 문서 갱신, 버전 1.1.0

---

## 5. 완료 기준

- [x] `npm test` 전체 통과(신규 도메인·스토리지·코덱·ZIP·퍼징 포함)
- [x] `npm run build` 통과, `npm run check:budget` 통과(첫 화면 gzip 약 69KB / 150KB)
- [x] 기존 E2E 22개 + 신규 E2E 통과, WebKit/Firefox 스모크 통과
- [x] 320px 폭(`xl` 글자 크기 포함)에서 가로 스크롤 없음
- [x] 오프라인에서 신규 기능(질문 팩 전환, 수준 모드, 질문 카드, 반 요약·표현 노트 화면 등)이 로컬로 동작
- [x] 내보내기(JSON/TXT/ZIP)·진단·반 요약에 API 키와 일기 본문이 의도치 않게 들어가지 않음
- [x] `docs/UPDATELOG.md`에 1.1.0 변경 내역 기록

## 6. 구현 결과 메모

- 2.1/2.2의 A1~A10, B1~B12 항목을 모두 구현했다. 2.3의 제외 항목은 계획대로 진행하지 않았다(실제 Gemini 키 스모크 테스트는 수동 확인 필요).
- 구현 중 발견해 함께 고친 것:
  - 통계의 스크린리더용 표(`.sr-only`)와 8주 추이 표가 320px·아주 큰 글자에서 문서 가로 넘침을 만들던 문제 → `.sr-only` 래퍼 div, `.trend-scroll`의 `position: relative`·`min-width: 0`으로 수정.
  - 질문 카드 인쇄 CSS에서 2열 그리드가 `display:block !important`에 덮이지 않도록 별도 규칙 추가.
  - WebKit 스모크 테스트에서 서비스 워커가 `page.route` 모킹을 가리는 문제 → WebKit/Firefox 프로젝트는 `serviceWorkers: "block"`으로 실행(오프라인 동작은 chromium 스펙에서 검증).
