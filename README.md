# Power Atlas · AI 시스템 전력 설계

[Power Atlas 열기](https://bang001.github.io/power-atlas/) · [배포 기록](https://github.com/bang001/power-atlas/actions/workflows/pages.yml)

[![배포 상태](https://github.com/bang001/power-atlas/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/bang001/power-atlas/actions/workflows/pages.yml)

AI 추론 워크로드와 하드웨어 구성을 선택해 GPU 보드, 랙, 공유 설비의 전력을 추정하는 웹 도구입니다. 시나리오별로 전력 공급과 냉각 용량, 랙 공간과 중량 제약을 검토할 수 있습니다. 결과는 입력 조건에 따른 추정치입니다.

## 로컬 실행

저장소 루트에서 Python 3으로 정적 서버를 실행한 뒤 [Power Atlas](http://127.0.0.1:8000/dist/)를 엽니다. 별도 빌드나 패키지 설치가 필요하지 않습니다.

```sh
python -m http.server 8000 --bind 127.0.0.1
```

## 자동 배포

`main`에 커밋을 푸시하거나 풀 리퀘스트를 병합하면 [GitHub Actions](.github/workflows/pages.yml)가 Node.js 24에서 회귀 테스트와 정적 파일 검사를 실행합니다. 모두 통과하면 `dist/`의 내용만 GitHub Pages에 배포합니다. 검사에 실패하면 기존 배포가 유지됩니다.

- 직접 재배포하려면 **Actions → Deploy Power Atlas → Run workflow**에서 `main`을 선택합니다.
- 프로젝트 주소에 `/power-atlas/`가 포함되므로 이미지, 폰트, 스크립트는 상대 경로로 연결합니다.
- [기존 ChatGPT 사이트](https://power-atlas-rack-modeling.bang001.chatgpt.site)는 별도로 운영하며 이 워크플로가 갱신하지 않습니다.

## 프로젝트 구성

- `dist/index.html`과 `dist/app.js`에서 입력 화면과 분석 결과를 관리합니다.
- `dist/models.js`와 `dist/phase-model.js`에서 하드웨어 및 워크로드별 추정 모델을 확인할 수 있습니다.
- `dist/isometric-view.js`는 랙 배치도를, `dist/scenarios.js`는 시나리오 관리를 담당합니다.
- `dist/fonts/`에 IBM Plex Mono와 Pretendard 폰트 및 각 라이선스가 포함되어 있습니다.

## 검증

Node.js 24 기준으로 저장소 루트에서 아래 명령을 실행합니다.

```sh
node --test tests/*.test.cjs
```

시나리오 불러오기는 위 로컬 서버를 실행한 상태에서 [브라우저 테스트](http://127.0.0.1:8000/tests/scenario-apply.browser.html)로 확인할 수 있습니다.
