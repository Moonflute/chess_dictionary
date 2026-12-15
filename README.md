# 체스 오프닝 사전

[체스 오프닝 사전 열기](https://moonflute.github.io/chess_dictionary/)

체스판에서 다음 수를 비교하고, 오프닝 이름으로 대표 수순과 백·흑의 계획을 찾아보는 한국어 시범판이다.

## 실행

Node.js 24와 npm 환경에서 확인했다. 처음 설치할 때 `npm ci`를 실행한다. 의존성이 이미 설치되어 있으면 `npm run dev`로 시작한다.

| 명령 | 용도 |
|---|---|
| `npm run dev` | 색인을 생성한 뒤 Vite 개발 서버 실행 |
| `npm run data:build` | 원본 데이터와 해설을 검증하고 앱용 JSON 재생성 |
| `npm run data:check` | 원본으로 재구성한 결과와 현재 JSON의 일치 여부 확인 |
| `npm test` | CSV 보존, 기보·전환·검색·학습 수순 검증 |
| `npm run lint` | 정적 검사 |
| `npm run build` | 데이터 재생성 후 `dist/` 빌드 |
| `npm run preview` | 빌드 결과를 `/chess_dictionary/` 경로에서 미리보기 |

## 사용

- 기물을 누르면 이동할 수 있는 칸이 점으로, 잡을 수 있는 칸이 원으로 표시된다. 도착 칸을 누르거나 기물을 끌어서 둔다. 사전에 없는 합법수도 둘 수 있다.
- 후보 수에 마우스를 올리면 이동 방향이 보인다. 체스판에 키보드 초점이 있을 때는 방향키와 Enter로 기물을 움직이고, 판 밖에서는 좌우 방향키로 기보를 넘긴다.
- 상단에서 흑백과 원목 테마를 전환한다. 브라우저 저장소를 쓸 수 있으면 선택한 테마가 다음 방문에도 유지된다.
- 탐색 예시로 `1.e4 e5 2.Nf3 Nc6` 뒤에 `3.Bc4`, `3.Bb5`, `3.d4`를 비교한다.
- 오프닝 사전에서 한글 주요 계열명, 영문명, ECO 코드나 수순으로 찾는다. 대표 수순에서 ‘이 위치에서 두기’로 탐색하고 ‘내 기보로 복귀’로 돌아간다. 탐색 상태는 현재 탭의 메모리에만 보존된다.

## 데이터 편집

- `data/sources/lichess/`에 [Lichess Chess Openings](https://github.com/lichess-org/chess-openings/tree/48a8c0e733facfdc9a3723fe882e51ec28014074)의 CC0 원본 5개와 출처·해시를 보관한다. 같은 커밋에서 받은 파일로만 판본을 갱신하고 원본 집계 변화를 확인한다.
- `data/sources/legacy/openings_db.csv`는 최초 파일 보존본이다. `public/openings_db.csv`는 쉼표를 복구한 기존 20행이다. 오프닝 판정에는 국면 색인을 사용한다.
- `content/lessons.json`에 대표 수순과 양측 계획·참고 링크를, `content/notes.json`에 수순별 추가 해설을 둔다. 키는 수순 ID와 착수 순번(반수)·SAN이다. 예를 들어 I1의 `7 c3`은 백의 4번째 수다. 공통 수순은 한 번만 등록한다.
- `scripts/build-data.js`가 모든 원본을 검사하고 `public/data/openings.json`을 생성한다. 직접 수정하지 않는다. 조회에는 기물 배치·차례·캐슬링·합법 앙파상 칸을 사용하며 재생과 무르기에는 실제 기보를 사용한다.
- 첫 세 계열의 여섯 대표 수순은 전략 해설을 검토 중인 시범 자료다. 통계·엔진 점수·선정 채널 영상은 아직 포함하지 않았다.

## 배포

[Moonflute/chess_dictionary](https://github.com/Moonflute/chess_dictionary)의 `main`에 푸시하면 [Pages 워크플로](.github/workflows/pages.yml)가 Node.js 24 환경에서 의존성 설치, 데이터 생성과 검증, 테스트, 정적 검사, 빌드를 수행한다. 모든 검사를 통과하면 `dist/`만 GitHub Pages에 게시한다. 배포 경로는 `/chess_dictionary/`이며 번들에 포함된 라이브러리의 라이선스는 [licenses.txt](https://moonflute.github.io/chess_dictionary/licenses.txt)에서 확인할 수 있다.
