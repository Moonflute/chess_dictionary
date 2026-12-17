# 체스 오프닝 사전

[체스 오프닝 사전 열기](https://moonflute.github.io/chess_dictionary/)

체스판에서 다음 수를 비교하고, 오프닝 이름으로 대표 수순과 백·흑의 계획을 찾아보는 한국어 사전이다. 3,865개 원본 수순을 검색할 수 있고, 13개 계열에서 대표 변형 51개와 비교 수순 30개, 실전 대국 13국을 학습할 수 있다.

## 앱 설치와 오프라인 사용

- 오른쪽 위 물음표를 눌러 ‘사용법’을 연다. ‘앱 설치’ 버튼이 보이면 눌러 설치한다. 브라우저에 따라 설치 메뉴의 이름과 위치가 다르다.
- [iPhone과 iPad](https://support.apple.com/ko-kr/guide/iphone/iph42ab2f3a7/ios)에서는 Safari 공유 메뉴에서 ‘홈 화면에 추가’를 선택한다. ‘웹 앱으로 열기’가 보이면 켠다. [Android](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=ko)에서는 Chrome 메뉴의 ‘홈 화면에 추가’에서 설치한다.
- 처음에는 인터넷에 연결한 상태에서 설치한 앱을 열고 ‘사용법’에 ‘오프라인 준비 완료’가 표시되는지 확인한다. 이후 오프닝 탐색, 기보 재생, 해설, 연습과 복습은 연결 없이 쓸 수 있다. 외부 참고 링크와 영상은 인터넷이 필요하다.
- 새 버전이 준비되면 사전 탭과 앱 창을 모두 닫고 다시 연다. 브라우저가 저장 공간을 비우면 다음 접속 시 사전 자료를 다시 내려받는다. 사이트 데이터를 직접 삭제하면 저장한 수순과 복습 기록도 지워질 수 있다.

## 실행

Node.js 24와 npm 환경에서 확인했다. 처음 설치할 때 `npm ci`를 실행한다. 의존성이 이미 설치되어 있으면 `npm run dev`로 시작한다.

| 명령 | 용도 |
|---|---|
| `npm run dev` | 색인을 생성한 뒤 Vite 개발 서버 실행 |
| `npm run data:build` | 원본 데이터와 해설을 검증하고 앱용 JSON 재생성 |
| `npm run data:check` | 원본으로 재구성한 결과와 현재 JSON의 일치 여부 확인 |
| `npm test` | CSV 보존, 기보·전환·검색·학습 수순, 설치 아이콘과 오프라인 요청 처리 검증 |
| `npm run icons:build` | `public/favicon.svg`와 매니페스트의 배경색으로 `public/icons/`의 PNG 4개 재생성 |
| `npm run study:check` | 대표 수순에서 실전 표본이 있는 100개 국면의 주요 후보 378개와 대국 PGN을 검사하고 누락된 해설을 빈도순으로 출력 |
| `npm run videos:check` | 강의별 채널과 연결 대상, ID, 날짜, 중복을 검사. 인자로 별도 JSON 경로를 주면 게시 목록을 바꾸지 않고 후보만 점검 |
| `npm run lint` | 정적 검사 |
| `npm run build` | 데이터 재생성 후 `dist/` 빌드와 서비스 워커 생성 |
| `npm run preview` | 빌드 결과를 `/chess_dictionary/` 경로에서 미리보기 |

## 사용

- 기물을 누르면 이동할 수 있는 칸이 점으로, 잡을 수 있는 칸이 원으로 표시된다. 도착 칸을 누르거나 기물을 끌어서 둔다. 사전에 없는 합법수도 둘 수 있다.
- 후보 수에 마우스를 올리면 이동 방향이 보인다. 체스판에 키보드 초점이 있을 때는 방향키와 Enter로 기물을 움직이고, 판 밖에서는 좌우 방향키로 기보를 넘긴다.
- 상단에서 흑백과 원목 테마를 전환한다. 브라우저 저장소를 쓸 수 있으면 선택한 테마가 다음 방문에도 유지된다.
- 탐색 예시로 `1.e4 e5 2.Nf3 Nc6` 뒤에 `3.Bc4`, `3.Bb5`, `3.d4`를 비교한다.
- ‘사전 순서’에서는 주요 갈림길에서 먼저 공부할 수를 앞에 둔다. 표본이 있는 국면에서는 ‘실전 빈도 · 전체’ 또는 레이팅 구간을 골라 사람들이 실제로 둔 수와 결과를 볼 수 있다. 예를 들어 `1.e4 c5`에서 두 목록을 비교해 본다. 빈도와 승률만으로 최선의 수를 판단할 수는 없다.
- 오프닝 사전에서 한글 주요 계열명, 영문명, ECO 코드나 수순으로 찾는다. 대표 수순에서 ‘이 위치에서 두기’로 탐색하고 ‘내 기보로 복귀’로 돌아간다. 탐색 상태는 현재 탭의 메모리에만 보존된다.
- ‘이탈리안 게임’에서 피아니시모·클래시컬·투 나이츠·에반스 갬빗의 수순과 계획을 비교한다. ‘Ng5 비교’에서는 흑의 세 번째 수에 따라 누가 g5를 지키는지 확인한다. ‘실전 대국’에서는 칼센이 언제 d4를 뒀고 니먼이 어떻게 대응했는지 살펴본다.
- ‘루이 로페즈’에서는 브레이어·베를린·교환·오픈 디펜스를 비교한다. ‘e5 비교’에서 `4.Bxc6 dxc6` 뒤 바로 폰을 잡는 경우와 캐슬링 후 잡는 경우, h파일이 열리는 함정을 확인한다.
- ‘스카치 게임’에서는 클래시컬·미제스·스카치 갬빗·괴링 갬빗을 비교한다. ‘c6 교환’에서 `5.Nxc6 Qf6` 뒤 f2 메이트를 막는 수와 `5.Be3`을 먼저 뒀을 때의 차이를 확인한다.
- ‘실전 대국’ 탭에서 주요 장면을 골라 보거나 한 수씩 끝까지 재생한다. 13국 모두 ‘전체 PGN 저장’으로 주석 없는 기보를 내려받을 수 있다. 대표 변형과 실전이 중간에 갈라지면 마지막으로 일치하는 수까지 연결한다.
- ‘수순 연습’에서 양쪽, 백만, 흑만 중 하나를 선택한다. 한쪽을 고르면 상대 수를 자동으로 둔다. 처음부터 연습하거나 해설에서 보고 있던 장면부터 시작할 수 있다. 실전은 수별 해설이 있는 초반까지 연습한다.
- 선택한 수순과 다른 합법수도 악수로 판정하지 않는다. 연습을 마치면 기보와 다르게 둔 장면과 힌트를 본 장면만 ‘다시 풀기’에 남긴다. ‘수순 저장’으로 모아 둔 변형은 ‘저장한 수순’에서 연다. 기록은 해당 브라우저의 로컬 저장소에만 남는다.

## 데이터 편집

대표 수순 위에서 리체스 래피드 표본이 200판 이상인 국면마다 전체 선택률 5% 이상인 후보를 검사한다. v0.8에서 55개 국면의 144개 후보를 추가로 설명했다. 같은 국면을 여러 수순으로 지나면 한 번만 센다. 후보 목록과 실제 착수 후에 모두 해설이 있어야 검사를 통과한다. 표본 빈도와 학습용 추천 순서는 구분한다.

v0.7은 1.d4 Nf6 2.c4 뒤의 킹스 인디언·님조 인디언·그륀펠드·퀸스 인디언을 각각 세 변형과 비교 수순 두 개, 실전 한 국으로 구성한다. 대회명과 선수, 라운드, 결과를 담은 원 기보와 해설 구간을 구분한다.

v0.6은 퀸스 갬빗 수락·거절·슬라브·세미슬라브, 런던 시스템의 네 전개 순서와 두 세계선수권 대국을 다룬다. Qf3로 a8을 노리는 전술과 런던의 b2 수비를 보드에서 비교할 수 있다.

프렌치·카로칸·스칸디나비안에서는 흑의 d5 전진과 c8 비숍 전개 시점을 비교한다. 세 계열의 실전은 2023년 7국, 2013년 2국, 1995년 PCA 세계선수권 14국이다.

학습 계열의 순서는 `content/guides.json`을 따른다. 각 ID에 대응하는 `content/<ID>.json`에 대표 변형, 비교 수순과 실전을 둔다. `npm run data:build`는 `data/sources/*-tactics.json`의 오프라인 엔진 분석도 재생한다. 검증 기록은 앱에 싣지 않는다.

시실리안은 나이도프·드래곤·스베시니코프·알라핀·클로즈드·스미스 모라·보들러·로솔리모와 d5 비교 수순, 카루아나–칼센 2018 세계선수권 8국을 제공한다. 이전에 설명이 부족했던 12개 국면에서 5% 이상 등장한 50개 후보의 착수 전후 해설을 검사한다.

- `data/sources/lichess/`에 [Lichess Chess Openings](https://github.com/lichess-org/chess-openings/tree/48a8c0e733facfdc9a3723fe882e51ec28014074)의 CC0 원본 5개와 출처·해시를 보관한다. 같은 커밋에서 받은 파일로만 판본을 갱신하고 원본 집계 변화를 확인한다.
- `data/sources/legacy/openings_db.csv`는 최초 파일 보존본이다. `public/openings_db.csv`는 쉼표를 복구한 기존 20행이다. 오프닝 판정에는 국면 색인을 사용한다.
- `content/lessons.json`에 대표 수순과 양측 계획·참고 링크를, `content/notes.json`에 수순별 추가 해설을 둔다. 키는 수순 ID와 착수 순번(반수)·SAN이다. 예를 들어 I1의 `7 c3`은 백의 4번째 수다. 공통 수순은 한 번만 등록한다.
- `content/candidates.json`에 국면을 나타내는 SAN 수순과 각 후보의 짧은 설명을 순서대로 둔다. 같은 국면에 도달한 모든 수순에서 공유한다. 이탈리안·루이 로페즈·스카치 478개 수순에서 3수째부터 4수째까지 28개 갈림길의 114개 후보 모두에 착수 전후 해설이 있는지 테스트한다.
- 위 범위와 세 계열 학습 기보의 3~8수에서 표본이 충분한 31개 국면을 따로 검사한다. 전체 표본에서 국면별 선택률이 5% 이상인 122개 수에 모두 해설을 연결했다. 이 중 사전 경로에 없는 43개는 실전 목록과 직접 착수에서 볼 수 있다. 사전 후보와 실전 후보는 서로 겹친다.
- `content/italian.json`, `content/ruy-lopez.json`, `content/scotch.json`에서 각 계열의 대표 변형 4개, 비교 수순 3개, 실전 대국 1개를 편집한다. 기존 여섯 수순은 ID로 재사용한다. 추가 수순은 공통 시작 뒤에 `tail`을 붙이거나 `record`로 대국 원본을 지정한다. `start`와 `stops`는 반수 단위다. 대표 변형만 사전 후보를 늘리고 실수 예시는 그 수순을 실제로 뒀을 때 해설을 표시한다.
- `data/sources/championships.json`에는 대회 정보와 좌표 기보(UCI)를 보관한다. 빌드 시 처음부터 재생해 SAN으로 변환한다. 기본적으로 `follows`가 가리키는 대표 수순 전체가 실전 앞부분과 일치해야 한다. 더 일찍 갈라질 때만 마지막 공통 반수 `shared`를 지정한다. `annotated`까지 한 수씩 해설하고 이후에는 주요 장면에 해설을 붙인다. 앱에서 내보낸 PGN은 다시 읽어 전 수순과 결과를 대조한다.
- `content/references.json`에 참고한 이론 자료와 기보의 URL, 용도, 확인일, 사용 범위를 남긴다. [Wikibooks](https://en.wikibooks.org/wiki/Chess_Opening_Theory/1._e4/1...e5/2._Nf3/2...Nc6/3._Bc4)와 [Chess.com](https://www.chess.com/openings/Giuoco-Piano-Game) 등의 자료를 대조하고 한국어 해설은 새로 작성했다. 전략 해설은 시범 자료로 추가 검토가 필요하다.
- `content/videos.json`의 `channels`에 사용자가 선정한 채널의 `id`와 `name`을 기록한다. 개관 강의는 `family`에 계열 ID를, 변형 강의는 `line`에 수순 ID를 넣는다. 둘 중 하나만 지정한다. `videos`의 나머지 필드는 `channel`(채널 ID), `videoId`, `title`, `point`(학습 내용), `checked`(확인일), `status`다. 검토 전에는 `draft`로 두고 실제 영상을 대조한 뒤 `reviewed`로 바꾼다. 확인한 구간만 `start`에 초로 기록한다. 허용된 채널의 검토 완료 영상만 노출한다. 미선정 후보는 `work/`에 따로 두고 `npm run videos:check -- work/video-candidates.json`으로 검사할 수 있다. 이 명령은 실제 영상 재생과 내용 검토를 대신하지 않는다.
- `scripts/build-data.js`와 `scripts/build-study.js`가 원본을 검사하고 `public/data/openings.json`을 생성한다. 직접 수정하지 않는다. 조회에는 기물 배치·차례·캐슬링·합법 앙파상 칸을 사용하며 재생과 무르기에는 실제 기보를 사용한다.

## 실전 통계

[Lichess의 2025년 9월 공개 기보](https://huggingface.co/datasets/Lichess/standard-chess-games/tree/de4e636eddf568a9394cc01fb0b9e1da04a6babf/data/year=2025/month=09)에서 12개 시간 구간을 정해 각 64,000판을 읽었다. [CC0](https://database.lichess.org/#standard_games) 자료를 2026-12-15 UTC에 집계했다. 시간대에 따라 결과가 달라질 수 있고 한 달 전체나 최근 유행을 대표하지 않는다.

- 768,000판 중 일반 레이팅 래피드(`Rated Rapid game`)로 정상 종료 또는 시간패한 104,398판을 사용했다. 대회, 봇, 중복 기보, 레이팅이나 결과가 불명확한 기보는 제외한다.
- 한 판에서 첫 8수(16반수)까지 재생한다. 같은 국면은 첫 방문에서 실제로 다음 수를 둔 경우만 센다. 사전 밖 착수도 분모에 포함한다. **두는 사람**의 레이팅에 따라 1200 미만, 1200~1599, 1600~1999, 2000 이상으로 나눈다.
- 전체에서 200판 이상인 321개 국면을 저장했다. 선택한 구간에서 200판 미만이면 사전 순서를 사용한다. 각 수의 표본이 50판 미만이면 승무패 비율을 생략한다. 결과 표시는 백승·무승부·흑승 순이다.
- `data/sources/rapid.json`에 원본 버전과 파일별 SHA-256, 읽은 블록의 범위와 해시, 집계 내역을 둔다. `positions`는 국면 키와 UCI 수에 레이팅 네 구간의 백승·무·흑승 건수 12개를 연결한다. 계정명, 대국 ID, 개별 기보는 저장하지 않는다.

일반 빌드와 배포는 저장된 집계본을 사용한다. 원자료를 다시 집계할 때만 Python 3.10 환경에서 다음 순서로 실행한다. 월별 파일의 일부를 네트워크로 내려받으며 집계본을 갱신한다.

```sh
python -m pip install chess==1.11.2 requests==2.33.1 pyarrow==24.0.0
npm run data:build
python scripts/sample-rapid.py
npm run data:build
npm run data:check
npm test
```

## 대회 기보와 전술 검증

- [칼센–니먼, 2025 세계 래피드 11라운드](https://lichess.org/broadcast/fide-world-rapid-blitz-championships-2025-rapid-open-1-30/round-11/iJTEu9lB/bZXt15xh)의 Lichess 중계 기보를 60.Kc6까지 재생했다. 시계와 원 주석을 제거하고 SAN을 정리했다. 이 기보는 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/)으로 제공하며 PGN에 원본과 라이선스 주소를 포함한다.
- [피셔–스파스키, 1972 세계선수권 10국](https://historicchessgames.com/games/world-championship-1972-fischer-spassky-10/)은 브레이어의 `10.d4`에서 이어진다. 56수 전체를 [별도 기록](https://en.wikipedia.org/wiki/World_Chess_Championship_1972)과 대조했다. 20수까지 한 수씩 설명하고 이후에는 f7에서의 교환과 룩의 침투 등을 짚는다.
- [카스파로프–카르포프, 1990 세계선수권 16국](https://historicchessgames.com/games/world-championship-1990-kasparov-karpov-16/)은 미제스의 `8...Nb6`에서 이어진다. 102수 전체를 [별도 기록](https://en.wikipedia.org/wiki/World_Chess_Championship_1990)과 대조하고 `59...exf4+`의 체크를 확인했다. 16수까지 한 수씩 설명하고 이후에는 e폰의 전진과 킹의 활동 등을 짚는다.
- 이탈리안 외 12국은 [Historic Chess Games 이용 조건](https://historicchessgames.com/terms/)에 따라 개별 기보를 교육용으로 사용했다. 각 대국의 원문 링크는 `content/references.json`에 있다. 착수와 대국 정보를 대조하고 한국어 해설을 작성했다.
- `data/sources/*-tactics.json`은 [Stockfish 19 WASM](https://www.npmjs.com/package/stockfish/v/19.0.2)의 단일 스레드 버전으로 22개 국면을 깊이 18, MultiPV 3으로 분석한 기록이다. 각 후보에서 최대 8반수와 백 기준 평가를 남겼다. 테스트는 기보 합법성과 핵심 응수를 대조한다. 엔진과 평가 수치는 사이트에 싣지 않는다.

## 배포

v0.9의 앱 ID는 GitHub Pages 프로젝트 경로인 `/chess_dictionary/`다. 배포 경로를 옮기면 `vite.config.js`의 기본 경로와 `public/manifest.webmanifest`의 ID를 함께 확인한다. 서비스 워커는 HTTPS 또는 localhost의 배포 빌드에서 등록한다. 개발 서버에서는 등록하지 않는다.

`npm run build`의 마지막 단계에서 `scripts/build-offline.js`가 실제 JS·CSS 파일명과 사전 데이터, 아이콘, 앱 화면의 해시를 사용해 `dist/sw.js`를 만든다. 새 파일을 모두 저장한 뒤 이전 버전의 창이 닫히면 새 캐시로 전환한다. 사전 범위의 캐시만 정리하고 다른 프로젝트의 캐시와 개인 연습 기록은 유지한다.

[Moonflute/chess_dictionary](https://github.com/Moonflute/chess_dictionary)의 `main`에 푸시하면 [Pages 워크플로](.github/workflows/pages.yml)가 Node.js 24 환경에서 의존성 설치, 데이터 생성과 검증, 테스트, 정적 검사, 빌드를 수행한다. 모든 검사를 통과하면 `dist/`만 GitHub Pages에 게시한다. 배포 경로는 `/chess_dictionary/`이며 번들에 포함된 라이브러리의 라이선스는 [licenses.txt](https://moonflute.github.io/chess_dictionary/licenses.txt)에서 확인할 수 있다.
