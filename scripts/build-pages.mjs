import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { root, webAssets } from './web-assets.mjs'

const output = new URL('dist/pages/', root)
const full = process.argv.includes('--full')
const html = await readFile(new URL('src/web/index.html', root), 'utf8')
const page = full ? html : html
  .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-mode="replay">')
  .replace('研究工作台</div>', '公告回放镜像</div>')
  .replace('id="paste" type="button">粘贴分析', 'id="paste" type="button">实时分析入口')
await Promise.all((await webAssets(full)).map(async ([name, path]) => {
  const dest = new URL(name, output)
  await mkdir(new URL('.', dest), { recursive: true })
  if (name === 'index.html') await writeFile(dest, page)
  else await copyFile(new URL(path, root), dest)
}))
