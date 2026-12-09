import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { root, webAssets } from './web-assets.mjs'

const read = (path) => readFile(new URL(path, root), 'utf8')
const assets = Object.fromEntries(await Promise.all((await webAssets(true)).map(async ([name, file, mime, binary]) => [
  '/' + name, [mime, await readFile(new URL(file, root), binary ? 'base64' : 'utf8'), !!binary],
])))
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
