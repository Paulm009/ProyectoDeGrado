#!/usr/bin/env node
/**
 * Arranque de desarrollo tolerante a puertos ocupados.
 *
 * `npm run dev` inicia la API y Vite en los puertos 3000/5173 cuando están
 * libres. Si otro proceso (por ejemplo, otro proyecto) ya los está usando,
 * busca el siguiente puerto disponible para cada servicio y mantiene el proxy
 * de Vite apuntando a la API correcta. Evita el fallo EADDRINUSE y que
 * `concurrently -k` cierre el frontend cuando la API no puede arrancar.
 */
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT_RANGE = 30

function tryListen(port, host) {
  return new Promise((resolve) => {
    const server = net.createServer()
    server.unref()
    server.once('error', () => resolve(false))
    server.listen({ port, host, exclusive: true }, () => {
      server.close(() => resolve(true))
    })
  })
}

async function canListen(port) {
  // En Windows los sockets IPv4 (0.0.0.0) e IPv6 (::) son independientes:
  // comprobamos ambos para no elegir un puerto que Vite o la API no podrán usar.
  if (!(await tryListen(port, '0.0.0.0'))) return false
  return tryListen(port, '::')
}

async function firstFreePort(preferred) {
  for (let port = preferred; port < preferred + PORT_RANGE; port += 1) {
    // eslint-disable-next-line no-await-in-loop
    if (await canListen(port)) return port
  }
  throw new Error(
    `No se encontró un puerto libre entre ${preferred} y ${preferred + PORT_RANGE - 1}.`
  )
}

const preferredApiPort = Number(process.env.API_PORT || process.env.PORT || 3000)
const preferredWebPort = Number(process.env.WEB_PORT || 5173)
const apiPort = await firstFreePort(preferredApiPort)
const webPort = await firstFreePort(preferredWebPort)

const children = []
let shuttingDown = false

function stopChild(child) {
  if (!child || child.exitCode !== null) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    child.kill('SIGTERM')
  }
}

function shutdown(code) {
  if (shuttingDown) return
  shuttingDown = true
  for (const child of children) stopChild(child)
  setTimeout(() => process.exit(code), 400)
}

function launch(label, command, args, env) {
  const child = spawn(command, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: 'inherit',
    windowsHide: true,
  })
  children.push(child)
  child.on('exit', (code, signal) => {
    if (shuttingDown) return
    const reason = signal ? `la señal ${signal}` : `el código ${code}`
    console.error(`[dev] ${label} terminó con ${reason}. Cerrando el resto...`)
    shutdown(code ?? 1)
  })
  return child
}

const apiChanged = apiPort !== preferredApiPort
const webChanged = webPort !== preferredWebPort
if (apiChanged || webChanged) {
  console.log('[dev] Puertos preferidos ocupados; se usan los siguientes disponibles.')
}
console.log(`[dev] API: http://localhost:${apiPort}`)
console.log(`[dev] Web: http://localhost:${webPort} (abre esta URL)`)

launch('API', process.execPath, ['src/server/app.js'], { PORT: String(apiPort) })
launch(
  'WEB',
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--port', String(webPort), '--strictPort'],
  { API_PORT: String(apiPort), PORT: String(apiPort) }
)

process.on('SIGINT', () => shutdown(0))
process.on('SIGTERM', () => shutdown(0))
