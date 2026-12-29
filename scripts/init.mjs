// Create a standalone editable project. Never overwrite an existing directory.
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { timeline } from '../example/timeline.js'
import { writePng } from './px_png.mjs'
import { makeFilm } from '../engine/film.js'
const root=fileURLToPath(new URL('../',import.meta.url))
const [dest,...extra]=process.argv.slice(2)
if (!dest || extra.length || ['--help','-h'].includes(dest)) {
  console.log('Usage: node scripts/init.mjs work/lightkeeper')
  process.exit(dest && !extra.length ? 0 : 1)
}
const dir=path.resolve(dest)
const shared=path.join(dir,'shared')
try {
  const source=path.join(root,'engine')
  if (dir.startsWith(source+path.sep)) throw new Error('Choose a directory outside engine/.')
  await fs.mkdir(path.dirname(dir),{recursive:true})
  await fs.mkdir(dir)
  for (const child of ['sources','shared','exports','qa']) await fs.mkdir(path.join(dir,child))
  await fs.cp(source,path.join(shared,'lib'),{recursive:true,filter:p=>p===source||/\.(js|json)$/.test(p)})
  await fs.writeFile(path.join(shared,'package.json'),'{"type":"module"}\n')
  for (const file of ['show.js','worlds.js','harbor.js','cover.js','shorts.js']) {
    await fs.copyFile(path.join(root,'example',file), path.join(shared,file))
  }
  const data=timeline()
  await fs.writeFile(path.join(shared,'data.json'),JSON.stringify(data,null,2)+'\n')
  const {default:cover}=await import('../example/cover.js')
  for (const orient of ['landscape','portrait']) {
    const film=makeFilm(cover,data,orient)
    writePng(path.join(dir,'exports',orient+'.png'),film.render(0),{scale:film.U})
  }
  console.log('Created '+dir+'\nOpen exports/landscape.png or exports/portrait.png to see the first artwork.')
  console.log('To render the 12-second silent study, run:\nnode scripts/render.mjs "'+dest+'" landscape "'+path.join(dest,'exports','film.mp4')+'"')
} catch(e) {
  console.error(e.code==='EEXIST' ? 'That path already exists. Choose a new project directory.' : e.message)
  process.exitCode=1
}
