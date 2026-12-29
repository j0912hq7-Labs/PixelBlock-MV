<a href="https://j0912hq7-labs.github.io/PixelBlock-MV/ko.html"><img src="site/media/banner.png" width="100%" alt="노을 진 섬의 등대 옆에서 등대지기가 작은 불빛을 들고 있습니다."></a>

[中文](README.md) · [English](README.en.md) · **한국어**　　[〈등대지기〉 보기 ↗](https://j0912hq7-labs.github.io/PixelBlock-MV/ko.html#film) · [ZIP 다운로드](https://github.com/j0912hq7-Labs/PixelBlock-MV/archive/refs/heads/main.zip) · [내 노래로 MV 만들기](#song)

# PixelBlock MV · 픽셀과 블록으로 만드는 뮤직비디오

**한 곡, 두 세계**　멀리서는 블록으로 쌓은 등대가 보이고, 가까이 다가가면 등대지기의 손에서 작은 픽셀 불빛이 반짝입니다. 가사 타임라인 하나에 두 장면을 담고, 가로와 세로 화면의 구도는 따로 잡습니다.

<sub><a href="LICENSE">저자 창작물에만 MIT 적용</a> · <a href="NOTICE.md">적용 범위 및 제3자 고지</a></sub>

<a href="https://j0912hq7-labs.github.io/PixelBlock-MV/ko.html#film"><img src="site/media/block.webp" width="49%" alt="블록 · 섬 주위를 도는 카메라"></a> <a href="https://j0912hq7-labs.github.io/PixelBlock-MV/ko.html#film"><img src="site/media/landscape.webp" width="49%" alt="픽셀 · 손에 든 작은 불빛"></a>

**12초 무음 영상입니다.** 여섯 장면 중 픽셀과 블록이 각각 6초씩 이어집니다. 원하는 장면을 고르거나 잠깐 멈춘 뒤 16:9와 9:16을 오가며 같은 순간의 구도를 비교해 보세요.

## 첫 표지 만들기

ZIP 파일을 풀고 프로젝트 폴더에서 터미널을 여세요. **Node.js 22.12 이상**만 있으면 예제를 실행할 수 있습니다. 작은 영문 글꼴이 들어 있어 별도 음원이나 npm 패키지가 필요 없습니다.

```sh
node scripts/init.mjs work/lightkeeper
```

`work/lightkeeper/exports/` 폴더에서 `landscape.png`와 `portrait.png`를 열어 보세요. 기존 작업을 보호하기 위해 새 영상은 다른 폴더 이름으로 시작하세요.

## 가로와 세로 영상 만들기

`libx264`를 지원하는 **FFmpeg**를 PATH에 추가하고 WebGL을 지원하는 브라우저를 준비하세요. 아래 명령을 한 줄씩 실행합니다. 터미널에 표시되는 로컬 주소를 브라우저에서 열고 작업이 끝날 때까지 탭을 열어 두세요.

```sh
node scripts/render.mjs work/lightkeeper landscape work/lightkeeper/exports/landscape.mp4
node scripts/render.mjs work/lightkeeper portrait work/lightkeeper/exports/portrait.mp4
```

H.264 형식으로 초당 30프레임, 가로 1920×1080과 세로 1080×1920으로 출력합니다. 웹에서는 빠르게 전환할 수 있도록 720p 미리보기를 사용합니다.

<a id="song"></a>

## 내 노래로 MV 만들기

1. **소재를 준비합니다.** 새 작업 폴더 `work/my-video`를 만들고 사용할 수 있는 음원과 가사, 행별 시간, 글꼴을 준비하세요. [음원과 자막 안내](guides/audio.md)에 따라 `shared/data.json`을 만듭니다. 이 단계에는 Python 3.10 이상과 FFprobe, `requirements.txt`의 패키지가 필요합니다.
2. **장면을 씁니다.** `shared/show.js`에서 가사 한 줄마다 눈에 보이는 변화를 하나씩 넣으세요. 예제는 음원 길이에 맞춰 반복됩니다. [장면 작성법](guides/storyboard.md)과 [장소와 동작 목록](guides/library.md)을 참고해 곡에 맞게 다시 구성하세요.
3. **편집본을 확인합니다.** 두 화면의 구도를 확인한 뒤 `cover.js`에서 표지를 다듬고 `shorts.js`에서 짧은 영상의 구간을 정하세요. 원래 속도로 들으면서 자막과 동작이 잘 맞는지 확인하세요.

### 구도 확인과 짧은 영상 출력

```sh
node scripts/audit_cam.mjs work/lightkeeper
node scripts/stills.mjs work/lightkeeper landscape work/lightkeeper/qa --t 1,3,5,7,9,11 --cols 3
node scripts/shorts.mjs work/lightkeeper work/lightkeeper/exports/shorts
```

장면 모음은 예제의 `qa/`에서 확인하세요. 엔진 테스트는 `node --test`로 실행합니다. 카메라 검사는 일부 시점만 살펴보므로 전체 움직임도 직접 확인하세요.

기본 설정에서 Git은 `work/`를 제외합니다. 녹음, 가사, 글꼴과 글자 이미지는 로컬에 보관하고 공유 전에 사용 범위를 확인하세요.

---

[MIT 라이선스](LICENSE)는 j0912hq7-Labs가 저작권을 보유하고 별도로 허가할 수 있는 창작물에만 적용됩니다. 제3자 자료에는 원래의 라이선스와 저작자 표시 조건이 그대로 적용됩니다. 직접 추가한 음원, 가사와 글꼴에도 각자의 이용 조건이 적용됩니다. 자세한 내용은 [적용 범위 및 제3자 고지](NOTICE.md)를 참고하세요.

[제작 스킬](SKILL.md) · [참고 자료와 소재](guides/credits.md) · [다른 작업 ↗](https://j0912hq7-labs.github.io/j0912hq7-Labs/ko.html)
