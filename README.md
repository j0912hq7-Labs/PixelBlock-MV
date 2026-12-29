<a href="https://j0912hq7-labs.github.io/PixelBlock-MV/"><img src="site/media/banner.png" width="100%" alt="像素风方块MV。守灯人提着灯，站在夕阳下的海岛上。"></a>

**中文** · [English](README.en.md) · [한국어](README.ko.md)　　[看《守灯人》 ↗](https://j0912hq7-labs.github.io/PixelBlock-MV/#film) · [下载 ZIP](https://github.com/j0912hq7-Labs/PixelBlock-MV/archive/refs/heads/main.zip) · [给自己的歌做 MV](#song)

# 像素风方块MV · PixelBlock MV

**一首歌，两个世界**　远看，方块搭起整座海岛。走近，像素画出手里那一点灯火。用同一条歌词时间轴编排动作和字幕，横屏和竖屏各有自己的机位。

<sub><a href="LICENSE">MIT（仅限作者原创部分）</a> · <a href="NOTICE.md">许可范围与第三方声明</a></sub>

<a href="https://j0912hq7-labs.github.io/PixelBlock-MV/#film"><img src="site/media/block.webp" width="49%" alt="方块远景 · 环绕海岛"></a> <a href="https://j0912hq7-labs.github.io/PixelBlock-MV/#film"><img src="site/media/landscape.webp" width="49%" alt="像素近景 · 看灯火亮起"></a>

**12 秒无声样片。** 六个镜头，像素与三维方块各 6 秒。在播放器里按镜头跳转，或暂停后切换 16:9 和 9:16，对照同一时刻的两种构图。

## 在本机生成第一张封面

下载并解压，在项目目录打开终端。先装好 **Node.js 22.12 或更高版本**。示例自带点阵字母，无需另外准备音频、字体或 npm 依赖。

```sh
node scripts/init.mjs work/lightkeeper
```

打开 `work/lightkeeper/exports/` 里的 `landscape.png` 和 `portrait.png`。再做一支时换个目录名，初始化命令会保留已有工程。

## 渲染横屏和竖屏

将带有 `libx264` 的 **FFmpeg** 加入 PATH，准备支持 WebGL 的浏览器。下面两行逐条运行。每次将终端显示的本机地址粘贴到浏览器，等命令完成再关闭渲染页。

```sh
node scripts/render.mjs work/lightkeeper landscape work/lightkeeper/exports/landscape.mp4
node scripts/render.mjs work/lightkeeper portrait work/lightkeeper/exports/portrait.mp4
```

导出为 30 fps 的 H.264 视频，横屏 1920×1080，竖屏 1080×1920。网页预览版缩小到 720p，方便在线切换。

<a id="song"></a>

## 给自己的歌做 MV

1. **准备素材。** 用初始化命令新建 `work/my-video`，放入可使用的音频、歌词、逐句时间和本地字体。按[音频与字幕指南](guides/audio.md)生成 `shared/data.json`。这一步还需要 Python 3.10+、FFprobe 和 `requirements.txt` 里的依赖。
2. **写分镜。** 在 `shared/show.js` 里给每句歌词安排一次看得见的变化。示例会随时长循环，换歌后要自己重新编排。可参考[分镜写法](guides/storyboard.md)和[场景与动作清单](guides/library.md)。
3. **看过再导出。** 核对两种构图，用 `cover.js` 调整封面，用 `shorts.js` 选择短片起止点。确认字幕、动作和音乐在原速下都对得上。

### 检查与短片

```sh
node scripts/audit_cam.mjs work/lightkeeper
node scripts/stills.mjs work/lightkeeper landscape work/lightkeeper/qa --t 1,3,5,7,9,11 --cols 3
node scripts/shorts.mjs work/lightkeeper work/lightkeeper/exports/shorts
```

在示例的 `qa/` 里查看分镜表。用 `node --test` 单独运行引擎测试。机位检查只会抽查部分时刻，仍需逐镜看片。

Git 默认忽略 `work/`。请把自己的录音、歌词、字体和生成的字形留在本地，分享前逐项核对使用范围。

---

[MIT 许可证](LICENSE) 仅适用于 j0912hq7-Labs 享有版权且可单独授权的原创部分。第三方内容沿用各自的原许可和署名要求。自行添加的音乐、歌词和字体也适用各自的许可。详见 [许可范围与第三方声明](NOTICE.md)。

[制作技能](SKILL.md) · [创作参考与素材](guides/credits.md) · [更多作品 ↗](https://j0912hq7-labs.github.io/j0912hq7-Labs/)
