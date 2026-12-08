import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import './build.mjs'

const { default: worker } = await import('../dist/server/index.js')
const host = '127.0.0.1'
const port = Number(process.env.PORT || 4173)
const origin = 'http://' + host + ':' + port
createServer(async (incoming, outgoing) => {
  try {
    const request = new Request(origin + incoming.url, {
      method: incoming.method,
      headers: incoming.headers,
      ...(!['GET', 'HEAD'].includes(incoming.method) && {
        body: Readable.toWeb(incoming),
        duplex: 'half',
      }),
    })
    const result = await worker.fetch(request, process.env)
    outgoing.writeHead(result.status, Object.fromEntries(result.headers))
    if (result.body) Readable.fromWeb(result.body).pipe(outgoing)
    else outgoing.end()
  } catch {
    if (!outgoing.headersSent) outgoing.writeHead(500)
    outgoing.end()
  }
}).listen(port, host, () => console.log(origin))
