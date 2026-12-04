# Jimin OS 홈 리서치: 질문하기 전에 다음 일을 알려주는 비서

기준일: 2026-12-02 (한국시간). 대화 「AI 비서 디자인 사이트」에서 제안한 ‘챗봇이 아닌 개인 OS’를, 공개 공식 자료와 저장소(`7bacd1d` 기반 작업 트리의 작업 시작 시점)를 대조해 좁혔다. 제품 실사용 비교나 사용자 테스트는 하지 않았다. 외부 사례는 화면을 복제하기 위한 것이 아니라 정보 순서·행동·통제 기준을 확인하기 위한 것이다.

## 결론

홈에서 첫눈에 읽혀야 할 것은 ‘비서에게 무엇을 물어볼까?’가 아니라 **‘내가 지금 확인할 일이 무엇이고, 어디로 가면 되는가?’**다. 연결된 업무에서 확인한 한 가지를 먼저 보여주고, 기존 상세로 이어지는 주 행동 하나를 둔다. 받은편지함은 전체 목록을 확인하고 처리하는 곳으로 유지한다. 비서 입력창은 이 흐름에 나란히 놓이는 보조 도구다. 개인 OS라는 인상은 채팅창 크기나 장식이 아니라 **질문 없이 얻는 요약, 근거로 이어지는 링크, 결정 후 실제로 바뀐 상태**에서 나온다.

## 공식 사례와 적용 판단

| 사례 | 공식 자료에서 확인한 패턴 | Jimin OS 판단 |
| --- | --- | --- |
| [Lindy — Daily Brief](https://docs.lindy.ai/features/meeting-assistant/daily-brief), [Kai — Day-to-day with Kai](https://hirekai.ai/) | Lindy는 설정한 루틴에 맞춰 일정·우선순위·미처리 업무를 먼저 요약한다. Kai는 메일과 회의의 제안을 각 항목에 붙여, 그 자리에서 수락·수정·거절하게 한다. | 첫 화면에 지금 확인할 사실 하나를 올리고 기존 업무 맥락으로 이동한다. 외부 알림 루틴을 새로 만들거나, 스냅샷을 읽은 것만으로 ‘비서가 처리했어요’라고 하지 않는다. |
| [Akiflow — Rituals](https://product.akiflow.com/help/articles/0805246-rituals), [Linear — Triage Intelligence](https://linear.app/docs/triage-intelligence) | Akiflow는 받은편지함·할 일을 확인한 다음 오늘 집중할 일을 고르게 한다. Linear는 새 이슈에 담당·팀·관련 이슈 등을 제안하며, 사람은 이유를 확인하고 수락하거나 거절할 수 있다. | 건수보다 지금 확인할 요청 한 건과 이유가 먼저다. ‘확인 대기’와 ‘등록 가능’은 구분하고 제안은 원래 검토 화면에서 다룬다. Linear의 일부 자동 적용 설정은 이 범위에 가져오지 않는다. |
| [Raycast — Quickstart](https://manual.raycast.com/quickstart), [Martin — 앱 출시 기록](https://www.trymartin.com/blog/martin-web-app-and-v2-mobile-app) | Raycast는 빠른 명령과 긴 AI 대화를 구분한다. Martin은 빠른 요청에 단축 버튼을 두고, 메일·문자처럼 중요한 실행 앞에서는 세부 내용을 확인하게 한다. | ‘오늘 일정 정리’, ‘마감할 일 찾기’처럼 현재 비서가 처리하는 2~3개 요청으로 사용법을 보여준다. 보조 항목은 초안을 채우거나 기존 화면으로 이동할 수 있지만 자동 전송·승인을 하지 않는다. 기존 입력과 단축키 흐름을 유지한다. |
| [Agentic UX — 패턴](https://agentic-ux.com/), [Manus — Task Lifecycle](https://open.manus.im/docs/v2/task-lifecycle), [Genspark — Realtime Voice](https://www.genspark.ai/helpcenter/realtime-voice) | Agentic UX는 실행 전 계획, 진행 중 상태, 이후 결과와 복구를 구분한다. Manus API는 실행 중과 사용자 응답 대기를 별도로 반환한다. Genspark는 백그라운드 작업 상태와 결과 접근을 별도 패널에 둔다. | 오래 걸리는 작업은 실제 상태가 있는 경우에만 표시하고, 이어서 할 행동을 붙인다. 홈에 새 실행 로그를 복제하거나 퍼센트·완료·되돌리기를 지어내지 않는다. |
| [Microsoft HAX — 기능 범위](https://www.microsoft.com/en-us/haxtoolkit/guideline/make-clear-what-the-system-can-do/), [행동의 영향](https://www.microsoft.com/en-us/haxtoolkit/guideline/convey-the-consequences-of-user-actions/), [Google PAIR — 오류와 복구](https://pair.withgoogle.com/guidebook-v2/chapter/errors-failing/) | HAX는 가능한 입력 예시와 행동 전후의 결과 설명을 제안한다. PAIR는 문맥이 확실할 때만 선제적으로 추천하고 오류가 나면 다음 경로를 제공하라고 권한다. | 현재 조회 범위가 비었는지, 조회를 못 했는지, 지난 정보만 남았는지 구분한다. 일감이나 일정이 없는 것처럼 말하지 않고, 사용자가 이어갈 수 있는 재시도 또는 설정 경로를 제공한다. |
| [shadcn/ui — Confirmation](https://ui.shadcn.com/docs/ai-elements/base/confirmation), [Trace](https://ui.shadcn.com/docs/components/base/trace) | Confirmation은 실행 전에 허용·거절을 받은 뒤 결과로 넘어간다. Trace는 진행·대기·오류와 상세를 펼칠 수 있는 행을 제공한다. | 기존 React UI에서 상태와 상호작용의 구조만 참고한다. 라이브러리 설치, UI 코드나 이미지 복사, 내부 추론 표시, 별도 대화용 승인함은 하지 않는다. |

## 저장소와 맞닿는 지점

- [홈 화면](../../apps/desktop/src/components/HomeWorkspace.tsx)은 시간대 인사, 오늘 일감, 받은편지함, 비서 입력, 전달 오류, 일정·마감 요약을 따로 보여준다. [대화 입력 문구](../../apps/desktop/src/copy/homeChatEntry.ts)도 ‘새 대화’에 초점을 둔다. [홈 API](../../apps/api/src/lib.rs#L692)는 일정·일감·유입·추천·전달 기록을 이미 제공한다. 첫 변경에는 새 생성 API나 기록이 필요하지 않다. 홈 전체의 갱신 시각은 응답에 없으므로 ‘몇 분 전 업데이트’ 문구도 근거 없이 추가하지 않는다.
- [받은편지함의 `pending` 필터](../../apps/desktop/src/components/HomeInflowReview.tsx#L1182)는 ‘등록할 수 있음’을 확인하는 조건이 아니다. 분석 실패와 새 일감이 아닌 경우도 별도로 처리한다. `확인할 요청 N건`은 현재 받은편지함 범위에서 말할 수 있지만, 같은 숫자를 `승인할 요청 N건`이라고 하지 않는다. 분석이 불완전한 요청을 보여줄 때에는 원문 확인으로 연결한다.
- [대화 작업의 기존 승인](../../apps/desktop/src/components/ConversationWorkspace.tsx#L991)은 `waiting_approval` 상태의 해당 작업에만 표시되며 [서버 처리](../../apps/api/src/lib.rs#L6450)는 해당 작업 ID에 대한 결정을 받는다. 홈에서 알리는 것과 실제 실행을 승인하는 것은 별개다. 등록·일정 변경·외부 발송 등 영향이 다른 동작은 각 기존 경로에서 결정한다.
- [작업 운영 리서치](2026-12-01-work-orchestration.md)에서 제안한 업무 순서·담당 판단을 ‘홈 개편이 해결했다’고 보지 않는다. 확인된 기한과 상태를 정리해 보여주는 것과, 담당자의 가용 시간·선행 관계를 근거로 새 실행 계획을 만드는 것은 다른 기능이다.

## 구현에 넘길 기준

1. **첫 시선:** 홈 상단의 제목과 보조 설명은 한 번에 이해되어야 한다. 주 행동은 실제 확인 대상이 있는 기존 위치로 한 번에 이동한다. 가령 `새 요청을 확인해 주세요` → `요청 확인하기`, `다음 일정은 14:00이에요` → `일정 열기`처럼 말한다. 날짜와 상태가 확실한 것만 고르고, 기존 목록의 정렬 기준을 바꾸거나 근거 없는 긴급도를 부여하지 않는다.
2. **입력은 보조:** 비서 입력은 현재 가능한 일의 예시와 함께 짧게 드러낸다. 예시는 입력을 준비하는지, 기존 화면을 여는지 동작에 맞춰 이름을 붙인다. 긴 대화와 변경 검토는 원래 위치로 이어지고, 홈에는 전용 채팅 타임라인이나 같은 검토 목록을 더하지 않는다.
3. **빈 상태와 오류:** 초기 조회에는 준비 상태, 성공했지만 대상이 없을 때에는 확인할 일이 없다는 상태, 오류 때에는 무엇을 확인하지 못했는지와 다음 단계를 각각 표시한다. 과거 데이터를 유지하는 경우에는 현재 결과로 단정하지 않는다. `대기 중`과 `완료`, 앱에 저장됨과 외부에 전달됨도 같은 상태로 표시하지 않는다.
4. **검증:** 데이터가 있는 경우와 빈 경우, 초기 조회·재조회 실패, 분석 실패 항목, 실제 승인 대기 상태를 각각 확인한다. 모바일·키보드로 첫 행동을 실행해 올바른 기존 대상으로 초점이 가는지와, 홈 방문·예시 선택만으로 업무 변경이 일어나지 않는지를 본다. 장식용 AI 효과나 두 번째 강조색 없이 기존 [디자인 계약](../../DESIGN.md)을 유지한다.
