import { readdir } from 'node:fs/promises'

export const root = new URL('../', import.meta.url)

export async function webAssets(full) {
  const files = [
    ['index.html', 'src/web/index.html', 'text/html'],
    ['styles.css', 'src/web/styles.css', 'text/css'],
    ['app.js', 'src/web/app.js', 'text/javascript'],
    ['data.js', 'src/data.js', 'text/javascript'],
    ['engine.js', 'src/engine.js', 'text/javascript'],
  ]
  if (!full) return files
  files.push(
    ['material.js', 'src/web/material.js', 'text/javascript'],
    ['vendor/pdf.min.mjs', 'node_modules/pdfjs-dist/legacy/build/pdf.min.mjs', 'text/javascript'],
    ['vendor/pdf.worker.min.mjs', 'node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'text/javascript'],
    ['vendor/pdfjs-LICENSE.txt', 'node_modules/pdfjs-dist/LICENSE', 'text/plain'],
    ['vendor/fflate.js', 'node_modules/fflate/esm/browser.js', 'text/javascript'],
    ['vendor/fflate-LICENSE.txt', 'node_modules/fflate/LICENSE', 'text/plain'],
  )
  for (const folder of ['cmaps', 'standard_fonts']) {
    const source = 'node_modules/pdfjs-dist/' + folder + '/'
    for (const file of await readdir(new URL(source, root))) {
      files.push(['vendor/' + folder + '/' + file, source + file, 'application/octet-stream', true])
    }
  }
  return files
}
