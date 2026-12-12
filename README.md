# Pixel Game Test

AI 이미지로 만든 진짜 픽셀아트 브라우저 게임 두 개. 플레이: **https://bear2u.github.io/Pixelgame-test/**

| 게임 | 바로 가기 | 내용 |
|---|---|---|
| Meadow Run | [meadow-run/](https://bear2u.github.io/Pixelgame-test/meadow-run/) | `pixel-game` 스킬 시험 게임. 딱정벌레(AI 이미지 → `pixel-asset`) 두 마리, 열매 12개. 플레이 검사 14/14, 화면 검사 52/52 |
| Forest Way Home | [forest/](https://bear2u.github.io/Pixelgame-test/forest/) | 숲속 오두막까지. 고슴도치 몬스터, 리프트, 도토리 15개. 화면 검사 43/43 |

각 게임은 HTML 한 파일로 빌드됩니다(`meadow-run/meadow-run.html`, `forest/forest.html`, 각 2.6MB). 서버 없이 파일만 열어도 실행됩니다.

- 조작: 방향키 / WASD 이동, Space / Z 점프, M 소리. 휴대폰은 가로 화면에서 화면 버튼.
- 만든 방법: [bear2u/Pixel-game-skills](https://github.com/bear2u/Pixel-game-skills) (스킬, 가이드, 실제로 겪은 문제)
- 엔진: [pixelcore](https://github.com/xikhar/pixelcore) (MIT), 빌드된 파일 안에 포함

## 구조와 배포

```
games/<id>/      게임 소스 (index.html, main.js, plan.json, level.json, sprites/, engine/ …)
site/            첫 화면 (index.html, img/)
tools/           build-site.sh, pixelcore의 build-single.mjs (MIT, LICENSE 포함)
.github/workflows/pages.yml
```

`main`에 푸시하면 GitHub Actions가 `tools/build-site.sh`로 게임마다 HTML 한 파일을 만들고 Pages에 배포합니다. 로컬에서 같은 결과: `bash tools/build-site.sh _site` (Node 22 이상).
게임 추가: `games/<id>/`에 폴더를 넣고 `site/index.html`에 카드를 하나 더하면 됩니다.
