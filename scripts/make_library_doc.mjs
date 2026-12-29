// make_library_doc.mjs — writes guides/library.md from the engine itself, so the list never drifts.  node scripts/make_library_doc.mjs <out.md>
import fs from 'node:fs'; const L = new URL('../engine/', import.meta.url).href, { MEDIA } = await import(L + 'media.js'), { TRANS } = await import(L + 'trans.js'), { SETS, PROPS, SKY } = await import(L + 'sets.js'); await import(L + 'sets_trad.js');
const { POSES, EYES, MOUTHS } = await import(L + 'actor.js'), { WEATHER, ICON, LOOKS } = await import(L + 'stagefx.js'), V = await import(L + 'voxkit.js'), code = a => a.map(x => '`' + x + '`').join(' '), T = (h, r) => `| ${h.join(' | ')} |\n|${h.map(() => '---').join('|')}|\n` + r.map(x => `| ${x.join(' | ')} |`).join('\n') + '\n';
fs.writeFileSync(process.argv[2], `# 零件清单

由 \`scripts/make_library_doc.mjs\` 从引擎生成，加了新零件后重跑。样张：\`node scripts/gallery.mjs <data.json> <输出文件夹> sets|media|trans|actors|weather|captions [portrait]\`。

## 像素剧场

### 场景 \`set\`
${T(['名字', '是什么', '适合'], Object.entries(SETS).map(([k, s]) => ['`' + k + '`', s.label, s.use]))}
时间 \`tod\`：${code(Object.keys(SKY))}　道具 \`props\`：${code(Object.keys(PROPS))}

### 媒介形式 \`media\`
每种形式一首歌里尽量只用一次；再用就要换结果。
${T(['名字', '是什么', '适合', '范围'], Object.entries(MEDIA).map(([k, m]) => ['`' + k + '`', m.label, m.use, m.full ? '整屏' : '叠加']))}
### 人物
动作 \`pose\`：${code(Object.keys(POSES))}
眼睛 \`eyes\`：${code(EYES)}　嘴 \`mouth\`：${code(MOUTHS)}

### 转场 \`in\`
${T(['名字', '效果', '默认秒数'], Object.entries(TRANS).map(([k, t]) => ['`' + k + '`', t.label, t.dur]))}
天气 \`weather\`：${code(Object.keys(WEATHER))}　图标：${code(Object.keys(ICON))}　画面质感 \`look\`：${code(Object.keys(LOOKS))}

## 方块世界（\`voxkit.js\`）

光照风格 \`style\`：${code(Object.keys(V.SKIES))}
方块颜色 \`K\`：${code(Object.keys(V.K))}
树叶 \`LEAF\`：${code(Object.keys(V.LEAF))}　手持物 \`item\`：${code(Object.keys(V.VITEMS))}
建造：\`tree(w,x,y,z,kind)\` \`hanok(w,x0,x1,z0,z1,g)\` \`cottage(w,x,z,g)\` \`giwa(…)\` \`dome(w,x,y,z,rx,ry,rz,id)\` \`jarCells(h)\`
道具：\`jarAt(pos,h,{lid})\` \`snailAt(pos,yaw,t)\` \`dropAt(pos,k)\` \`splashAt(pos,u,{r,n,h,s})\` \`cubeAt(pos,size,color,glow)\` \`boxAt(key,boxes,pos)\` \`flowerAt(pos,color,h)\` \`sparks(pos,t)\` \`gleam(pos,q,r)\`
机位：\`dolly(起点,终点,看向起,看向止,fov)\` \`orbit(中心,半径,高度,角度起,角度止,fov)\`
人物：\`voxPerson({ top, bot, shoe, hair, style: short|bun|bald|long, band, gat, beard, apron, skirt, scarf, pack })\`
随时间变化：\`Edits\` 的 \`place\`（长出来）和 \`mine\`（裂开、掉落、被收走）
`); console.log('written', process.argv[2]);
