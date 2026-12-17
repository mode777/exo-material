import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN_PORT = Number(process.env.EXO_PLUGIN_PORT ?? '4174')
const PLUGIN_HOST = process.env.EXO_PLUGIN_HOST ?? '127.0.0.1'
const PLUGIN_BASE = '/exo-material/'
const distRoot = resolve(fileURLToPath(new URL('../plugin/dist/', import.meta.url)))

const CONTENT_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.wasm', 'application/wasm'],
  ['.hdr', 'application/octet-stream'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.md', 'text/markdown; charset=utf-8'],
])

function sendText(res, status, body, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  })
  res.end(body)
}

function resolveRequestPath(pathname) {
  if (pathname === '/exo-material') return { redirect: '/exo-material/' }
  if (!pathname.startsWith(PLUGIN_BASE)) return { error: 404 }
  let relative
  try {
    relative = decodeURIComponent(pathname.slice(PLUGIN_BASE.length))
  } catch {
    return { error: 400 }
  }
  if (relative.includes('\0')) return { error: 400 }
  if (relative === '') return { relative: 'plugin.html' }
  const target = resolve(distRoot, relative)
  if (target !== distRoot && !target.startsWith(`${distRoot}${sep}`)) return { error: 403 }
  return { target }
}

async function serveFile(req, res, pathname) {
  const resolved = resolveRequestPath(pathname)
  if (resolved.redirect) {
    res.writeHead(301, { Location: resolved.redirect, 'Cache-Control': 'no-store' })
    res.end()
    return
  }
  if (resolved.error) {
    const body =
      resolved.error === 404
        ? 'Not found\n'
        : resolved.error === 403
          ? 'Forbidden\n'
          : 'Bad request\n'
    sendText(res, resolved.error, body)
    return
  }

  let filePath = resolved.target
  if (!filePath) {
    const fallback = resolve(distRoot, resolved.relative)
    if (fallback !== distRoot && !fallback.startsWith(`${distRoot}${sep}`)) {
      sendText(res, 403, 'Forbidden\n')
      return
    }
    filePath = fallback
  }

  let info
  try {
    info = await stat(filePath)
  } catch {
    sendText(res, 404, 'Not found\n')
    return
  }
  if (info.isDirectory()) {
    const indexFile = resolve(filePath, 'index.html')
    try {
      info = await stat(indexFile)
      filePath = indexFile
    } catch {
      sendText(res, 404, 'Not found\n')
      return
    }
  }
  if (!info.isFile()) {
    sendText(res, 404, 'Not found\n')
    return
  }

  const contentType = CONTENT_TYPES.get(extname(filePath).toLowerCase()) ?? 'application/octet-stream'
  const headers = {
    'Content-Type': contentType,
    'Content-Length': info.size,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  }
  res.writeHead(200, headers)
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  const stream = createReadStream(filePath)
  stream.on('error', () => {
    if (!res.headersSent) sendText(res, 500, 'Internal server error\n')
    else res.destroy()
  })
  stream.pipe(res)
}

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, 'Method not allowed\n', { Allow: 'GET, HEAD' })
    return
  }
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`)
    await serveFile(req, res, url.pathname)
  } catch (error) {
    console.error('E2E plugin server error:', error)
    if (!res.headersSent) sendText(res, 500, 'Internal server error\n')
    else res.destroy()
  }
})

server.listen(PLUGIN_PORT, PLUGIN_HOST, () => {
  console.log(`E2E plugin server listening on http://${PLUGIN_HOST}:${PLUGIN_PORT}${PLUGIN_BASE}`)
})

function shutdown() {
  server.close(() => process.exit(0))
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
