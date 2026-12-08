import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const output = new URL('dist/pages/', root)
await mkdir(output, { recursive: true })
const html = await readFile(new URL('src/web/index.html', root), 'utf8')
const page = process.argv.includes('--full') ? html : html
  .replace('<html lang="zh-CN">', '<html lang="zh-CN" data-mode="replay">')
  .replace('研究工作台</div>', '公告回放镜像</div>')
  .replace('id="paste" type="button">粘贴分析', 'id="paste" type="button">实时分析入口')
await Promise.all([
  ...['src/web/styles.css', 'src/web/app.js', 'src/data.js', 'src/engine.js'].map((path) =>
    copyFile(new URL(path, root), new URL(path.split('/').at(-1), output))),
  writeFile(new URL('index.html', output), page),
])
