import { mkdir, readFile, writeFile } from 'node:fs/promises'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')
const assets = Object.fromEntries(await Promise.all([
  ['/', 'src/web/index.html', 'text/html'],
  ['/styles.css', 'src/web/styles.css', 'text/css'],
  ['/app.js', 'src/web/app.js', 'text/javascript'],
  ['/data.js', 'src/data.js', 'text/javascript'],
  ['/engine.js', 'src/engine.js', 'text/javascript'],
].map(async ([route, file, mime]) => [route, [mime, await read(file)]])))
const api = await read('src/server/api.js')
const worker = await read('src/server/worker.js')
const bundled = 'const assets = ' + JSON.stringify(assets) + '\n' + api + '\n' + worker
for (const directory of ['dist/server/', 'dist/.openai/']) {
  await mkdir(new URL(directory, root), { recursive: true })
}
await Promise.all([
  writeFile(new URL('dist/server/index.js', root), bundled),
  writeFile(new URL('dist/.openai/hosting.json', root), await read('.openai/hosting.json')),
])
