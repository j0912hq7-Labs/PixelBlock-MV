---
name: pixelblock-mv
description: 用用户提供的音频和歌词，在本机制作像素动画与三维方块交替的音乐视频。适用于写逐句分镜、制作字幕、分别构图横竖屏、绘制封面、剪短片和检查导出成片。
---

# 像素风方块MV · PixelBlock MV

把一首歌拍成两个彼此呼应的世界。用方块交代空间、人物距离与运镜，用像素表现表情、文字和细小的动作。让观众认得出同一个人、同一件道具和同一个地点。

## 从哪儿开始

本文件和同级的 `scripts/`、`example/`、`engine/`、`guides/` 一起使用。使用支持 SKILL.md 的本地工具时，把完整项目放入它的技能目录，文件夹命名为 `pixelblock-mv`。也可以直接按 [README](README.md) 运行命令。下文命令从项目根目录执行。

1. 先确认要用的录音、歌词、语言、标题、时长与画幅。仅试用示例时运行 `node scripts/init.mjs work/lightkeeper`。没有自己的歌曲时可以制作无声样片。
2. 每支片单独建一个新工程，例如 `node scripts/init.mjs work/my-video`。源文件的本地副本放在该工程的 `sources/`，仅修改工程里的 `shared/`。保留用户原件和已有成片。
3. 按[音频与字幕指南](guides/audio.md)生成节拍、逐句时间、段落、字体和 `shared/data.json`。有手工时间就先用。若有本地人声和识别模型，可先取得词级时间，再逐句听校。字幕保留用户提供的原文。
4. 用 `scripts/mix_plan.py` 算出两种画风的时长建议。它写入 `shared/mix-plan.json`。把确认的次序、动作和起始点写进 `shared/show.js`。模板不会自动读懂歌词或写出新故事。

## 导演与画面

- 先写一句故事，再记下人物、反复出现的小道具和结尾如何回应开场。每句歌词安排一个观众能指出来的事件。关键词落下时动作发生，再次唱到副歌时改变结果、人物或景别。
- 完整双画风版本用方块开场，按时长计算方块占 45%–55%，同一画风最多连三镜。每 2–3 秒给出可见变化。动作也能完成变化，无需每次都切镜。转场选至少三种，避免连续重复和密集闪光。
- [分镜写法](guides/storyboard.md)说明时间引用、图层和机位。[零件清单](guides/library.md)列出场景、动作和转场。用原创角色、道具与纹理。像素层使用整数坐标和 6 像素网格，保持边缘清楚。画面只依赖时间和明确输入，避免系统时钟和未固定的随机数。
- 横竖版共用时间轴。给方块镜头写 `camP`，给像素镜头写竖屏布局。竖版将人物关键动作和字幕留在 180×320 逻辑画面的 y 37–262 内。字幕跟着演唱出现，检查标点、长句、缺字和空白段。
- 在工程的 `shared/cover.js` 画两种构图。在 `shared/shorts.js` 选择能独立成立的段落。整首歌可选十条互有区别的片段，短素材按实际内容决定数量。示例只演示两条。

## 渲染与检查

```powershell
$p = 'work/my-video'
node scripts/audit_cam.mjs "$p"
foreach ($o in 'landscape','portrait') {
  node scripts/stills.mjs "$p" $o "$p/qa/$o" --per 2
  node scripts/stills.mjs "$p" $o "$p/exports/covers" --show cover.js --t 0 --one 1 --cols 1
}
```

先检查两组分镜表，修正遮挡、字幕位置、空镜和雷同画面。再逐条执行下面的命令。含方块的渲染会在终端显示一次性本机地址，打开后保持页面直到该命令完成。

```powershell
node scripts/render.mjs "$p" landscape "$p/exports/landscape.mp4"
node scripts/render.mjs "$p" portrait "$p/exports/portrait.mp4"
node scripts/shorts.mjs "$p" "$p/exports/shorts"
foreach ($o in 'landscape','portrait') {
  python -X utf8 scripts/audit_film.py "$p/exports/$o.mp4" "$p/shared/data.json" --sheet "$p/qa/review-$o"
}
```

审计有意无声的影片时加 `--silent`。检查音视频起止、帧率、黑帧、停顿与亮度突变。逐张看联系表，再原速看两版，带声检查字幕与动作落点，逐条看短片首尾。检查没有通过就回到相应步骤修正。交付本地路径，分别列明自动检查、实际观看和未验证项。
