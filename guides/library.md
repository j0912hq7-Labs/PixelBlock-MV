# 零件清单

由 `scripts/make_library_doc.mjs` 从引擎生成，加了新零件后重跑。样张：`node scripts/gallery.mjs <data.json> <输出文件夹> sets|media|trans|actors|weather|captions [portrait]`。

## 像素剧场

### 场景 `set`
| 名字 | 是什么 | 适合 |
|---|---|---|
| `study_hall` | 自习室 / 教室（正面） | 学习、等待、沉默、群体 |
| `study_back` | 自习室（从后排看黑板） | 看着前方、同伴背影 |
| `corridor` | 走廊 + 楼梯 | 相遇、来回、课间 |
| `stairs` | 楼梯间（斜向台阶） | 擦肩、上下、层级 |
| `kiosk` | 小卖部 / 便利店 | 热闹、零食、短暂自由 |
| `street_shops` | 夜街店铺（横向卷轴） | 同行、回家、路过 |
| `rooftop` | 天台 | 独白、眺望、约定 |
| `bedroom` | 卧室 / 书桌 | 独处、写信、失眠 |
| `living` | 客厅沙发 | 争吵、和好、看电视 |
| `seaside` | 海边 | 告白、出走、回忆 |
| `park_tree` | 山坡大树 | 季节、成长、等人 |
| `platform` | 站台 + 列车 | 离别、出发、错过 |
| `train_in` | 车厢内 | 途中、疲惫、发呆 |
| `courtyard` | 古风庭院（月洞门） | 古风、相思、等候 |
| `snow_village` | 雪村 | 冬天、思念、归来 |
| `stage` | 演出舞台 | 副歌、合唱、释放 |
| `record_shop` | 唱片店 / 书店 | 相识、爱好、旧时光 |
| `apartment` | 公寓立面（窗格） | 孤独与群像、窗里的人 |
| `field_stars` | 草地星空 | 愿望、尾声、片名 |
| `void` | 纯色空场 | 大字、图表、抽象 |
| `eaves` | 屋檐滴水与石头 | 水滴石穿、等待、日复一日 |
| `yard` | 韩屋院子（酱缸台、磨刀石） | 老人、手艺、往事 |
| `studio` | 陶艺工坊 | 练习、手艺、此刻 |
| `kiln_hill` | 登窑（窑火） | 煎熬、长夜、火候 |
| `scholar` | 书生夜读 | 苦读、雪夜、萤火 |
| `mountain` | 挡路的大山 | 困难、搬山、代代相传 |
| `plain` | 开阔的原野 | 抵达、丰收、自由 |
| `track` | 跑道与观众席 | 比较、落后、竞争 |
| `skystairs` | 云中台阶 | 一步一步、成长 |

时间 `tod`：`day` `noon` `dusk` `evening` `night` `deep` `dawn` `snow` `rain` `memory`　道具 `props`：`desk` `chair` `clock` `fan` `vending` `bench` `plant` `shelf` `speaker` `bed` `table` `streetsign` `tv` `cat` `boxes` `bike` `jar` `rock` `snail` `wheel` `lowdesk` `whetstone`

### 媒介形式 `media`
每种形式一首歌里尽量只用一次；再用就要换结果。
| 名字 | 是什么 | 适合 | 范围 |
|---|---|---|---|
| `dialog` | RPG 对话框 | 内心独白、旁白、一句关键的话 | 叠加 |
| `rpg_battle` | RPG 战斗 | 对抗、压力、考试、恋爱攻略 | 整屏 |
| `select` | 角色选择 | 选择、身份、命运、一群人 | 整屏 |
| `rhythm` | 跳舞机 / 节奏游戏 | 副歌、卡点、默契 | 整屏 |
| `chat` | 手机聊天 | 对话、没回的消息、约定 | 叠加 |
| `manga` | 漫画分格 | 冲突、快节奏、同时发生 | 整屏 |
| `photos` | 散落照片 | 回忆、清点、过去 | 叠加 |
| `board` | 黑板算式 / 板书 | 计算、理由、列清单 | 整屏 |
| `bigtype` | 大字 | 全歌最重的一个词（≤ 2 次） | 整屏 |
| `popup` | 老系统弹窗 | 错误、提醒、拒绝 | 叠加 |
| `split` | 分屏 / 横切面 | 两个人同一时刻、隔着墙 | 整屏 |
| `calendar` | 日历翻页 | 过了很多天、倒数、每天 | 叠加 |
| `meter` | 进度条 / 仪表 | 积累、耗尽、程度 | 叠加 |
| `letter` | 信纸 / 纸条 | 没说出口的话、传纸条 | 叠加 |
| `route` | 地铁线路 / 路线 | 回家、远近、人生阶段 | 叠加 |
| `craft` | 合成公式 | 定义、因果、A 加 B 得到 C | 叠加 |
| `player` | 磁带 / 播放器 | 片头片尾、歌名、听歌 | 叠加 |
| `score_hud` | 街机 HUD（SCORE / LV / EXP） | 竖屏三段式、闯关 | 叠加 |
| `ecg` | 心电 / 声波线 | 心跳、呼吸、安静 | 叠加 |
| `maze` | 俯视迷宫 / 大地图 | 找路、迷茫、抵达 | 整屏 |
| `trim` | 一笔画成（线条生长） | 缘分、连接、轮廓、路线 | 叠加 |
| `title` | 片名卡 | 开头、段落名、结尾 | 叠加 |

### 人物
动作 `pose`：`stand` `still` `walk` `run` `carry` `wave` `cheer` `jump` `point` `reach` `offer` `think` `shy` `cry` `hold` `phone` `read` `sing` `guitar` `drum` `keys` `dance` `bow` `shiver` `stretch` `lookup` `shock` `shrug` `tug` `sit` `sitside` `write` `legshake` `nap` `wake` `eat` `crouch` `lie` `hug` `grind` `throwpot` `dig` `hammer` `drink` `overhead` `push` `back` `backwalk`
眼睛 `eyes`：`open` `closed` `happy` `sad` `wide` `down` `wink` `angry` `heart` `star` `dead` `side` `sleepy`　嘴 `mouth`：`smile` `flat` `open` `sing` `frown` `o` `grin` `wave` `cat` `none`

### 转场 `in`
| 名字 | 效果 | 默认秒数 |
|---|---|---|
| `iris` | 圆形收放 | 0.7 |
| `iris_heart` | 心形收放 | 0.8 |
| `iris_star` | 星形收放 | 0.8 |
| `dissolve` | 像素溶解 | 0.5 |
| `dither` | Bayer 抖动叠化 | 0.6 |
| `sweep` | 抖动斜扫 | 0.55 |
| `checker` | 棋盘翻格 | 0.5 |
| `mosaic` | 马赛克 | 0.5 |
| `push` | 推移 | 0.4 |
| `blinds` | 百叶窗 | 0.45 |
| `bars` | 交错横条 | 0.45 |
| `clock` | 时钟扫 | 0.6 |
| `shatter` | 碎格掉落 | 0.6 |
| `tear` | 撕纸 | 0.6 |
| `door` | 开门 | 0.6 |
| `colorwipe` | 色带横扫 | 0.5 |
| `channel` | 换台（撕行 + 雪花） | 0.35 |
| `crt_off` | 关机再开机 | 0.7 |
| `flash` | 一拍闪白 | 0.2 |
| `melt` | 像素下坠 | 0.7 |
| `ripple` | 水纹 | 0.6 |
| `grid_in` | 格子逐块长出 | 0.55 |

天气 `weather`：`rain` `snow` `petals` `leaves` `dust` `fireflies` `embers` `bubbles` `confetti` `notes` `hearts` `fog`　图标：`heart` `broken` `note` `note2` `bang` `ask` `dots` `sweat` `anger` `bulb` `zzz` `star` `rain` `sun` `moon` `flower` `check` `cross` `up` `eye` `coin` `phone` `food` `bolt` `music`　画面质感 `look`：`crt` `vhs` `letterbox` `dim` `mono` `handheld`

## 方块世界（`voxkit.js`）

光照风格 `style`：`morning` `noon` `rainy` `moon` `snowy` `sunrise` `sunset` `void`
方块颜色 `K`：`plaster` `paper` `paperOff` `wood` `beam` `floor` `tile` `tile2` `ridge` `thatch` `thatch2` `rock` `rock2` `cobble` `snow` `ice` `clay` `mud` `soil` `ember` `fire` `sunb` `aqua` `jar` `jarL` `jarD` `jarHi` `red` `track` `white` `gwheat` `steel` `steelL` `steelD` `handle` `bamboo` `grassY` `grassA` `grassS`
树叶 `LEAF`：`green` `light` `pine` `cherry` `maple` `gold` `bare` `snow`　手持物 `item`：`axe` `needle` `hammer` `chisel` `lantern` `book` `basket` `bowl` `soil` `brush` `flag`
建造：`tree(w,x,y,z,kind)` `hanok(w,x0,x1,z0,z1,g)` `cottage(w,x,z,g)` `giwa(…)` `dome(w,x,y,z,rx,ry,rz,id)` `jarCells(h)`
道具：`jarAt(pos,h,{lid})` `snailAt(pos,yaw,t)` `dropAt(pos,k)` `splashAt(pos,u,{r,n,h,s})` `cubeAt(pos,size,color,glow)` `boxAt(key,boxes,pos)` `flowerAt(pos,color,h)` `sparks(pos,t)` `gleam(pos,q,r)`
机位：`dolly(起点,终点,看向起,看向止,fov)` `orbit(中心,半径,高度,角度起,角度止,fov)`
人物：`voxPerson({ top, bot, shoe, hair, style: short|bun|bald|long, band, gat, beard, apron, skirt, scarf, pack })`
随时间变化：`Edits` 的 `place`（长出来）和 `mine`（裂开、掉落、被收走）
