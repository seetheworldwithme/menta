import { request, type IncomingMessage, type ServerResponse, type OutgoingHttpHeaders } from 'node:http'
import type { Duplex } from 'node:stream'
const forbidden = new Set(['host','cookie','authorization','proxy-authorization','proxy-connection','forwarded','connection','upgrade','keep-alive','transfer-encoding','te','trailer','origin','x-menta-runtime-key'])
export function requestHeaders(req: IncomingMessage, additions: OutgoingHttpHeaders): OutgoingHttpHeaders {
  const blocked = new Set([...forbidden, ...String(req.headers.connection ?? '').toLowerCase().split(',').map(s => s.trim())])
  return { ...Object.fromEntries(Object.entries(req.headers).filter(([k]) => !blocked.has(k) && !k.startsWith('x-forwarded-') && !k.startsWith('sec-fetch-'))), ...additions }
}
export function forward(req: IncomingMessage, res: ServerResponse, target: URL, headers: OutgoingHttpHeaders): void {
  const upstream = request(target, { method: req.method, headers: requestHeaders(req, headers), timeout: 600_000 }, response => {
    const clean = Object.fromEntries(Object.entries(response.headers).filter(([k]) => !['set-cookie','connection','transfer-encoding','access-control-allow-origin','access-control-allow-credentials','clear-site-data'].includes(k)))
    res.writeHead(response.statusCode ?? 502, { ...clean, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' })
    response.pipe(res); response.on('error', () => res.destroy())
  })
  upstream.on('timeout', () => upstream.destroy()); upstream.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end() })
  req.on('aborted', () => upstream.destroy()); res.on('close', () => upstream.destroy()); req.pipe(upstream)
}
export function upgrade(req: IncomingMessage, socket: Duplex, head: Buffer, target: URL, headers: OutgoingHttpHeaders): void {
  const upstream = request(target, { headers: requestHeaders(req, { ...headers, connection: 'Upgrade', upgrade: 'websocket' }), timeout: 15_000 })
  upstream.on('upgrade', (response, peer, pending) => {
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' + Object.entries(response.headers).filter(([key]) => ['upgrade','connection','sec-websocket-accept','sec-websocket-protocol','sec-websocket-extensions'].includes(key)).map(([k,v]) => `${k}: ${v}\r\n`).join('') + '\r\n')
    if (pending.length) socket.write(pending); if (head.length) peer.write(head)
    peer.pipe(socket); socket.pipe(peer); peer.on('error', () => socket.destroy()); socket.on('error', () => peer.destroy()); socket.on('close', () => peer.destroy())
  })
  upstream.on('response', () => socket.destroy()); upstream.on('error', () => socket.destroy()); upstream.on('timeout', () => upstream.destroy()); upstream.end()
}
