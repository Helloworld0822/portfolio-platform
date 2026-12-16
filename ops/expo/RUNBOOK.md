# 전시 부스 운영 런북

명령은 모두 `portfolio-expo` 저장소 루트에서 실행한다.

**현장 리허설 미실시.** 아래 주소는 점검 대상이며 실제 서비스 가동 여부는 확인하지 않았다.

스택박스는 공개 승인 전까지 비공개 시연만 허용한다. 공개 카드, QR, 상태 점검 목록에서 제외한다. 비공개 시연이 불가능하면 생략한다.

## 배포 전 준비 (아직 미완)

- 상태 워커: `ops/expo/wrangler.jsonc`의 KV id가 아직 `REPLACE_WITH_KV_ID`다. `wrangler kv namespace create expo-status`로 만든 id를 넣기 전에는 배포되지 않는다.
- 이 워크트리의 변경(허브 라우트, 오프라인 자료, 운영 스크립트, 포스터)은 아직 커밋되지 않았다. 배포 전에 커밋해야 배포본에 반영된다.

## 전날 리허설과 당일 시작

- [ ] `bash ops/expo/expo-mode.test.sh` 통과 (모의 검사, 실제 클라우드 호출 없음)
- [ ] 실행 전 `targets.mjs`의 공개 대상이 아래 7개인지 확인한다. `expo-mode.sh`의 `on` 대상은 `mines-api`, `chatgend-api`, `dayflow-api` 3개여야 한다. 범위가 다르면 실행을 보류한다.
- [ ] `bash ops/expo/expo-mode.sh on` 실행 후 3개 모두 `min-instances=1`과 `warm 2xx` 출력을 확인한다.
  - 대상이 하나라도 미배포 상태면 변경 없이 종료한다. `warm` 검사 실패 시에는 최솟값이 1로 남는다.
- [ ] https://status.helloworld0822.xyz/status.json 에서 공개 대상 7개의 `at`과 `up`을 기록한다. Worker는 마지막 성공 결과가 90초보다 오래되면 `up: false`로 반환한다.
- [ ] 휴대폰으로 포스터 QR을 찍어 `/expo`를 연다. 각 카드에서 아래 체험을 직접 확인한다.
- [ ] `warm 2xx`나 `up: true`만으로 체험 가능하다고 판단하지 않는다. 실패한 체험은 방문자에게 알리고 대체 설명으로 전환한다.
- [ ] 전날 리허설 직후에는 아래 종료 절차의 `off`만 실행한다.

## 서비스별 상태 확인 주소

| 프로젝트 | 방문 주소 | 상태 확인 주소 |
|---|---|---|
| 유로벡터 | https://neurovector-sim.forge-lang.org/#/home | https://neurovector-backend.forge-lang.org/health |
| 포지랭 | https://forge-lang.org/play | https://forge-lang.org/ |
| 포트폴리오 | https://portfolio.helloworld0822.xyz/ | 같은 주소 |
| ChatGend | https://chatgend.helloworld0822.xyz/ | https://chatgend-api.helloworld0822.xyz/health |
| DayFlow | https://dayflow.helloworld0822.xyz/ | https://dayflow-api.helloworld0822.xyz/health |
| 멀티 지뢰찾기 | https://mines.helloworld0822.xyz/ | https://mines-api.helloworld0822.xyz/ |
| 맞팔탐정 | https://instadetective.helloworld0822.xyz/ | 같은 주소 |

## 서비스별 체험 확인과 장애 시 대체

| 프로젝트 | 직접 확인할 동작 | 실패 시 대체 진행 |
|---|---|---|
| 유로벡터 | 시뮬레이션을 실행하고 결과를 확인한다. | 종이에 입력과 결과를 그려 시뮬레이션 과정을 설명한다. |
| 포지랭 | 예제 코드를 실행하고 출력을 확인한다. | 짧은 예제를 종이에 적고 예상 출력을 함께 계산한다. |
| 포트폴리오 | 프로젝트 소개와 연결된 페이지를 연다. | 관심 분야를 묻고 위 표에서 직접 확인한 프로젝트 주소를 안내한다. |
| ChatGend | 예시 질문을 보내 AI 응답을 확인한다. | 질문에 조건을 추가하며 예상 답변이 어떻게 달라질지 설명한다. |
| DayFlow | 예시 할 일로 AI 일정 생성을 확인한다. | 할 일 세 개를 받아 우선순위에 따라 종이 시간표에 배치한다. |
| 멀티 지뢰찾기 | 두 기기로 같은 방에 들어가 열린 칸이 동기화되는지 확인한다. | 종이에 3×3 판을 그려 두 사람이 번갈아 안전한 칸을 찾게 한다. |
| 맞팔탐정 | 가상 계정 자료로 맞팔 판별 결과를 확인한다. | 오프라인 자료 `docs/expo/offline/index.html`을 브라우저로 연다. 없으면 가상의 팔로워와 팔로잉 목록을 적고 양쪽에 있는 이름을 표시한다. |

## 종료

1. `bash ops/expo/expo-mode.sh off` 실행 후 6개 대상(`mines-api`, `chatgend-api`, `dayflow-api`, `stackbox-api`, `stackbox-web`, `stackbox-worker`)의 출력을 확인한다. 배포된 서비스는 최소 인스턴스를 0으로 낮추고 미배포 서비스는 건너뛴다. **트래픽을 차단하지 않으며 비용 0원을 보장하지 않는다.** 요청 처리와 외부 서비스 이용으로 비용이 발생할 수 있다.
2. 전시가 완전히 끝나면 삭제 대상 확인: `bash ops/expo/teardown.sh` (dry run, 삭제 안 함)
3. 목록이 맞으면 `bash ops/expo/teardown.sh --confirm`
   - `expo=2026` 라벨이 붙은 Cloud Run 서비스만 지운다.
   - Cloudflare Pages, Worker, DNS, Neon, Upstash, OpenAI 전시용 키는 직접 정리한다.

## 결정 포인트

- `warm` 검사 실패: 해당 체험을 중단하고 대체 진행으로 전환한다. 직접 동작을 확인한 뒤에만 재개한다.
- 비용 이상 징후: `off` 실행 후에도 요청량과 외부 API 사용량을 확인한다. 트래픽 차단이 필요하면 운영 담당자에게 별도로 요청한다.
- 삭제(`teardown.sh --confirm`)는 되돌릴 수 없다. dry run 결과를 확인한 뒤에만 실행한다.
