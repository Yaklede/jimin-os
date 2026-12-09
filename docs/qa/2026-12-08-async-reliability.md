# 인증·조회·동기화 안정화

Status: verified — not deployed

## 범위와 동의

- 기준: `1c72e98`; 작업 브랜치 `codex/async-reliability-20261208`.
- 사용자 확인: 인증된 요청, 화면별 데이터 조회, 변경 동기화/홈 API 세 interface에서 검증한다.
- 기존 레이아웃, 색상, 빠른 작업, 받은 날짜 달력, 다중 선택, 배정/완료/외부 반영 계약은 유지한다.
- 실제 Chat·ITSM 전송, 운영 DB 변경, 배포는 이 작업에 포함하지 않는다.

## 검증 interface

1. SessionCoordinator + device-session adapter: 회전 경합, 세션 교체, 보안 저장 실패/재실행. 실제 OS keychain 허용 창의 재현과 구분한다.
2. LatestRequestGate + JSON request adapter: 지연/역순 응답, 취소, 본문 정체, 컨텍스트 이동. 최종 화면은 별도 헤드리스 회귀로 확인한다.
3. 동기화 coordinator + 인증된 Home HTTP: 독립 영역 실패, 안전한 cursor 진행, 선택 영역 오류. 운영에 장애를 주입하지 않는다.

## 수직 작업 순서

- 인증 세대/보관 → 유한 JSON 읽기 → 홈/프로젝트/일정의 공통 조회 → 동기화 실패 격리 → 서버 홈 선택 영역 → 전체 회귀.
- 각 새 행동은 먼저 실패 테스트를 확인한 뒤 구현한다. 기존 정적 markup 검사를 실제 비동기 경합 검증으로 간주하지 않는다.

## 변경 내용

### 1. 인증된 요청과 보안 보관

- `SessionCoordinator`가 세션 교체와 갱신을 단독으로 소유한다. 이전 세션의 응답/최종 401이 새 세션을 교체하거나 초기화하지 않는다.
- 동시 401은 한 번의 갱신으로 합친다. 갱신 응답을 잃었다면 일회용 refresh 값을 다시 소비하지 않고 기존 신뢰 네트워크 세션 복구로 이동한다. 서버의 reuse 방어는 바꾸지 않았다.
- 갱신 전 비밀값 없는 쓰기 intent를 남긴다. 보안 보관 실패/중단 뒤 재실행하면 이전 refresh 값을 읽지 않는다. credential은 기존 OS secure store/개발 세션 저장 경계에 그대로 남는다.
- native 보관 작업은 직렬화하고 UI가 기다리는 시간은 5초로 제한한다. 오래된 쓰기가 새 쓰기의 복구 표시나 보관 상태를 해제하지 않는다.

### 2. 화면별 조회

- JSON transport는 헤더와 본문을 합쳐 기본 15초 안에 완료하거나 종료한다. 취소는 네트워크 실패로 오인하지 않고, 시간 초과만으로 쓰기 요청을 재전송하지 않는다.
- `LatestRequestGate.run`이 최신 응답, 취소, 오류, busy 종료를 한 곳에서 관리한다. 화면을 떠나거나 세션을 초기화할 때 gate를 종료한다. 목적지로 미리 불러오던 요청은 해당 화면 진입 시 유지한다.
- 홈, 일정, 프로젝트 목록/일감/리포트/웹훅/연결, 계정 조회에 연결했다. 같은 프로젝트의 이전 응답도 최신 조회를 덮어쓰지 않는다. 정상 조회된 내용은 일시적인 조회 실패 때문에 지우지 않는다.
- 홈은 work brief 생성을 먼저 기다리지 않는다. 프로젝트 목록은 주간 리포트·이력이 끝날 때까지 skeleton으로 묶이지 않는다.
- 달력의 기본 재조회 범위는 현재 선택 값을 읽는다. 늦은 동기화 callback이 캡처했던 이전 달로 되돌리는 경로를 실제 화면에서 재현해 수정했다.

### 3. 변경 동기화와 Home API

- 독립 projection은 모두 실행한다. 일부 조회가 실패해도 다른 projection은 반영되며, 전체 변경 묶음이 반영되기 전에는 cursor를 전진시키지 않는다.
- sync pull에는 45초 제한, 한 번으로 합쳐지는 후속 요청, 세션 초기화 시 소유권 취소를 적용했다. SSE 연결과 재연결 대기도 해제 시 정리한다.
- 개발용 `/server` 상대 주소를 Sync JSON/SSE도 지원한다. 이 경로가 URL 구성 단계에서 실패하던 실제 결함을 공개 API 테스트로 재현했다. 미리보기 SSE는 외부 서버 대신 취소 가능한 로컬 스트림을 사용한다.
- Home의 필수 업무 조회는 실패를 성공 0건으로 바꾸지 않는다. 제안/전송 복구 정보/주간 리포트의 실패는 `unavailableSections`에 명시하고, 정상 업무는 200으로 전달한다. 기존 클라이언트와 호환되는 추가 필드다.
- 필수 병렬 조회는 8초, 부가 조회는 4초로 제한했다. 주간 리포트는 순서를 보존하며 최대 4개씩 병렬로 읽는다. 사용자별 조회 조건과 인증 guard는 그대로다.
- 일부 실패 안내만 기존 Inline Alert로 추가했다. 레이아웃/팔레트/배정·완료·다중 선택·단축키의 기능을 바꾸지 않았다.

## Red → green 증거

| 경계 | 수정 전 확인한 실패 | 수정 후 결과 |
| --- | --- | --- |
| 인증 | 늦은 갱신/이전 인증 실패가 새 세션에 영향 | 세션 교체와 요청 수명 검증 통과 |
| 보관 | 쓰기 중단 뒤 이전 refresh 재사용 가능, 이전 쓰기가 최신 보관 상태를 해제 | 실제 device-session adapter 재실행/쓰기 순서 테스트 통과 |
| 조회 | 헤더 이후 JSON 본문 무한 대기, 역순 응답 | deadline/취소/최신 응답/busy 소유권 테스트 통과 |
| 동기화 | 정체된 pull이 후속 요청을 붙잡음, 일부 실패가 다른 조회를 중단 | 제한 시간/후속 요청/reset/부분 반영 후 cursor 보류 통과 |
| Home HTTP | recommendations 테이블 장애 때 홈 전체가 503 | 동일한 격리 DB 장애에서 200, 본인 일감 유지, 다른 사용자 일감 미노출, unavailableSections 표시 |
| 개발 동기화 | `/server` 주소에서 URL 구성 실패 | 같은 origin의 JSON/SSE 주소 구성 지원 |
| 실제 달력 | 월 변경 중 이전 sync 응답 도착 시 이전 월을 다시 조회 | PC·390px 모두 선택한 월 유지 |

## 검증 결과

- Frontend: Vitest 109개 파일, **685개 통과**. TypeScript 검사와 web build 통과.
- Rust workspace: **523개 통과**, 외부/격리 환경용 16개(신규 Home 시험 포함)는 일반 명령에서 ignored. Home의 신규 DB 시험은 아래 별도 명령으로 실제 실행해 통과했다.
- 실제 격리 PostgreSQL Home HTTP: 선택 영역 장애·사용자 격리 시험 1개 통과. 이 시험은 `scripts/test-postgres-integration.sh`에도 추가했다.
- 추가 헤드리스 장애 시험: PC 1280px와 모바일 390px, **10개 통과**. 늦은 sync/프로젝트 응답, brief/리포트 정체, Home timeout 후 데이터 유지·재시도, 부분 실패 안내, 모바일 가로 넘침을 확인했다.
- 마지막 수정본으로 기존 헤드리스 기능 회귀 **59개 모두 통과**. 별도 장애 시험 10개와 합쳐 **69개 통과**, 실패 0개.
- 오류 안내는 UX Writing 계약의 새 문구 원본 `copy.ts`를 검사하고, 렌더러의 실제 DOM에서는 PC·모바일 부분 실패 상태를 확인했다.

## 재현 명령

```sh
pnpm frontend:format
pnpm frontend:lint
pnpm frontend:test
pnpm frontend:build
cargo fmt --all --check
cargo clippy --locked --workspace --all-targets -- -D warnings
cargo test --locked --workspace
cargo build --locked --workspace
# 전용 로컬 테스트 DB에서만 실행
cargo test --locked -p jimin-api home_optional_failure_preserves_owned_work_and_reports_partial_status -- --ignored --test-threads=1
# 별도 VITE_DESIGN_PREVIEW=1 loopback 서버를 준비한 뒤 실행
node scripts/test-workspace-regressions.cjs
node scripts/test-async-reliability.cjs
```

헤드리스 스크립트의 `JIMIN_PREVIEW_URL`, `PLAYWRIGHT_MODULE`, `PLAYWRIGHT_CHROMIUM_EXECUTABLE`은 설치 환경에 맞게 지정한다. 실제 서버 주소로는 실행하지 않는다.

## 범위와 한계

- 운영에서 최초로 정체됐던 단일 HTTP 요청은 이전 진단에서도 특정하지 못했다. 이번에는 코드에서 직접 재현한 경합/정체 경로를 고쳤으며 운영 재발 여부를 이미 검증했다고 주장하지 않는다.
- 실제 Keychain 허용 창이나 Android WebView의 OS 중단은 실행하지 않았다. native invoke adapter의 지연/실패/재실행과 390px 브라우저 interaction을 검증했다.
- 실제 Chat·ITSM 전송, 운영 DB 변경/마이그레이션, 앱 재시작/설치 및 운영 배포는 하지 않았다. 운영 DB migration은 필요하지 않다.
- web build의 기존 500kB chunk 권고는 남는다. 이번 변경에서 새 런타임 라이브러리를 추가하거나 AI/회의 기능을 빼지 않았다.

## 최종 게이트와 리소스 정리

- Frontend format/lint/test/build, Rust fmt/clippy/test/build, Backend/Design/Interactive UI/UX Writing 게이트, 배포 검사 회귀 4개와 secret scan이 모두 통과했다. 승인 예외는 없다.
- 이번 실행의 headless context/browser는 finally에서 닫았다. 임시 Vite 1459 서버와 `jimin-async-qa-20261208` PostgreSQL 컨테이너를 종료했다. 사용자가 사용하던 1448 서버는 유지했다.
- 실행 로그: `/Users/jimin/.codex/visualizations/2026/07/10/019f4aaf-8eb3-7920-a27b-0ae41399b7b0/async-reliability-20261208/`.
- 변경은 `codex/async-reliability-20261208`에 있으며 이 검증은 운영 배포 완료를 뜻하지 않는다.
