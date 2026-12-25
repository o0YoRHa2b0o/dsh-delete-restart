/**
 * dsh-delete-restart — Host half.
 *
 * Two capabilities for the DSH desktop app (verified against 0.4.0-alpha.1):
 *  1. Full app restart: a detached helper terminates the Electron main process
 *     and relaunches the app executable. Only available when this Host runs as
 *     the desktop child (ELECTRON_RUN_AS_NODE + live parent IPC channel).
 *  2. Session quick delete: archive the session through the workspace registry
 *     and move its durable log artifact into a plugin-owned trash directory;
 *     restore moves it back, purge removes it permanently.
 *
 * Private-field touches are marked FRAGILE and may need review after a DSH
 * upgrade.
 */
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'

export const name = 'dsh-delete-restart'

/**
 * Services are injected through a scoped ctx.inject in apply: a plugin-level
 * inject list can be dropped right after mount on some DSH versions, so the
 * scoped form is kept as the safe pattern here.
 */
export const inject = []

export const Config = z.object({
  /** Maximum trash entries kept; the oldest overflow is purged automatically. */
  trashLimit: z.natural().min(1).max(200).default(20),
  /** Delay before the restart helper terminates the app, so the HTTP reply flushes. */
  restartDelayMs: z.natural().min(0).max(10000).default(800),
})

const SCOPED_SERVICES = ['webServer', 'sessionPersistence', 'agents', 'storageDomain']
const ROUTE_PREFIX = '/dsh-delete-restart'
const MAX_BODY_BYTES = 65536
const SESSION_ID_RE = /^(session-)?[0-9a-fA-F-]{4,64}$/
const HERE = dirname(fileURLToPath(import.meta.url))

/** DSH home: $DSH_HOME override, else ~/.dsh (same precedence as dsh-home-paths). */
function dshHome() {
  const override = process.env.DSH_HOME
  return override !== undefined && override !== '' ? override : join(homedir(), '.dsh')
}
function stateRoot() { return join(dshHome(), 'dsh-delete-restart') }
function trashRoot() { return join(stateRoot(), 'trash') }
function trashFile() { return join(stateRoot(), 'trash.json') }
function trashSessionDir(id) { return join(trashRoot(), id) }

/** DSH >= 0.2 lists snapshots ({ header }); older versions list bare headers. */
function compatHeader(item) { return item.header ?? item }

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > MAX_BODY_BYTES) {
        req.destroy()
        reject(new Error('request body too large'))
      }
    })
    req.on('end', () => {
      if (data.length === 0) return resolve({})
      try { resolve(JSON.parse(data)) } catch { reject(new Error('invalid JSON body')) }
    })
    req.on('error', reject)
  })
}

function respond(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

/**
 * Reject cross-site calls. These routes delete data and restart the app, so a
 * page the user happens to have open must not be able to trigger them.
 *
 * A browser sends Origin on every cross-site POST, so a foreign page is caught
 * by comparing it against Host. `Origin: null` (sandboxed iframes, data:/file:
 * documents) is never sent by the DSH window, which loads from
 * http://127.0.0.1:<port>/, so it counts as foreign as well.
 *
 * Without Origin the Referer decides, but only when it is a usable URL that
 * names another host: an absent, empty or unparsable Referer carries no
 * evidence of a foreign page and must not lock out the app's own calls.
 */
function isCrossSite(req) {
  const headers = req.headers ?? {}
  const host = typeof headers.host === 'string' ? headers.host : ''
  const origin = headers.origin
  if (origin !== undefined) {
    if (origin === 'null' || host === '') return true
    try {
      return new URL(origin).host !== host
    } catch {
      return true
    }
  }
  const referer = headers.referer
  if (typeof referer !== 'string' || referer === '' || host === '') return false
  try {
    return new URL(referer).host !== host
  } catch {
    return false
  }
}

function parseSessionIds(body) {
  const raw = Array.isArray(body?.sessionIds) ? body.sessionIds
    : typeof body?.sessionId === 'string' ? [body.sessionId] : []
  const ids = raw.filter((id) => typeof id === 'string' && SESSION_ID_RE.test(id))
  return [...new Set(ids)]
}

/** Move a directory, falling back to copy+remove across devices. */
async function moveDir(from, to) {
  try {
    await rename(from, to)
  } catch (error) {
    if (error.code !== 'EXDEV') throw error
    await cp(from, to, { recursive: true })
    await rm(from, { recursive: true, force: true })
  }
}

/** Whether restart is possible: desktop Host child of the Electron main process. */
function restartSupported() {
  return process.env.ELECTRON_RUN_AS_NODE === '1' && process.connected === true
}

/**
 * Spawn the detached restart helper. The helper kills ONLY the main PID (no
 * tree kill): the Host shuts itself down gracefully on parent disconnect, and
 * renderer/GPU children exit with the browser process. Killing the tree would
 * also kill this helper, whose parent chain leads back to main.
 */
function launchRestartHelper(delayMs) {
  const helper = join(HERE, 'restart-helper.cjs')
  const child = spawn(process.execPath, [helper, String(process.ppid), process.execPath, String(delayMs)], {
    detached: true,
    stdio: 'ignore',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  })
  child.unref()
}

function setup(ctx, config) {
  const trashLimit = config?.trashLimit ?? 20
  const restartDelayMs = config?.restartDelayMs ?? 800
  let entries = []
  let restartPending = false

  const loadEntries = async () => {
    try {
      const parsed = JSON.parse(await readFile(trashFile(), 'utf8'))
      entries = Array.isArray(parsed?.entries) ? parsed.entries : []
    } catch { entries = [] }
  }
  const persistEntries = async () => {
    await mkdir(stateRoot(), { recursive: true })
    const tmp = `${trashFile()}.tmp`
    await writeFile(tmp, JSON.stringify({ version: 1, entries }, null, 2), 'utf8')
    await rename(tmp, trashFile())
  }

  let mutationTail = Promise.resolve()
  const withMutationLock = (operation) => {
    const result = mutationTail.then(operation, operation)
    mutationTail = result.then(() => void 0, () => void 0)
    return result
  }

  /** Lazily resolved: the registry activates late on some versions. */
  const workspaceRegistry = () => {
    const registry = ctx.get('workspaceRegistry')
    if (registry === undefined) throw new Error('workspace registry not ready')
    return registry
  }

  const workspaceDomain = () => ctx.storageDomain?.get('workspace')

  /**
   * FRAGILE: the registry caches its state; writing the durable domain alone
   * leaves the cache stale. Keep both in lockstep through the private field.
   * Review after a DSH upgrade.
   */
  const syncRegistryState = (next) => {
    const registry = ctx.get('workspaceRegistry')
    if (registry !== undefined && 'state' in registry) registry.state = next
  }

  const archivedIds = () => workspaceDomain()?.global.get()?.archivedSessionIds ?? []

  const ensureArchived = async (id) => {
    await workspaceRegistry().archiveSession(id)
    const domain = workspaceDomain()
    if (domain !== undefined) {
      const current = domain.global.get()
      if (!current.archivedSessionIds.includes(id)) {
        const next = { ...current, archivedSessionIds: [...current.archivedSessionIds, id] }
        await domain.global.set(next)
        syncRegistryState(next)
      }
    }
  }

  const unarchive = async (id) => {
    const domain = workspaceDomain()
    if (domain === undefined) return
    const state = domain.global.get()
    if (!state.archivedSessionIds.includes(id)) return
    const next = { ...state, archivedSessionIds: state.archivedSessionIds.filter((x) => x !== id) }
    await domain.global.set(next)
    syncRegistryState(next)
  }

  /** Locate the durable artifact directory of one session, when available. */
  const artifactDir = async (id) => {
    const meta = (await ctx.sessionPersistence.list()).map(compatHeader).find((h) => h.id === id)
    // FRAGILE: locate became private in 0.2.x but remains at runtime.
    const location = meta !== undefined ? ctx.sessionPersistence.locate?.(meta) : undefined
    return { meta, dir: location !== undefined ? dirname(location.path) : undefined }
  }

  const purgeEntry = async (entry) => {
    await rm(trashSessionDir(entry.sessionId), { recursive: true, force: true }).catch(() => {})
    if (entry.originalPath !== undefined) {
      await rm(entry.originalPath, { recursive: true, force: true }).catch(() => {})
    }
  }

  /** Delete one session: refuse running work, archive, move artifact to trash. */
  const deleteOne = async (id) => {
    const agent = ctx.agents.get(id)
    if (agent?.status === 'running') return { sessionId: id, ok: false, error: 'session-live' }
    const { meta, dir } = await artifactDir(id)
    const wasArchived = archivedIds().includes(id)
    let artifactMoved = false
    try {
      await ensureArchived(id)
      if (agent === undefined && dir !== undefined && existsSync(dir)) {
        await mkdir(trashRoot(), { recursive: true })
        await rm(trashSessionDir(id), { recursive: true, force: true })
        await moveDir(dir, trashSessionDir(id))
        artifactMoved = true
      }
      const existing = entries.findIndex((e) => e.sessionId === id)
      const entry = {
        sessionId: id,
        title: meta?.title ?? '',
        cwd: meta?.cwd,
        originalPath: dir,
        deletedAt: Date.now(),
      }
      let next = existing >= 0
        ? entries.map((e, i) => (i === existing ? entry : e))
        : [...entries, entry]
      let overflow = []
      if (next.length > trashLimit) {
        overflow = next.slice(0, next.length - trashLimit)
        next = next.slice(next.length - trashLimit)
      }
      entries = next
      await persistEntries()
      for (const gone of overflow) await purgeEntry(gone)
      return { sessionId: id, ok: true }
    } catch (error) {
      // Best-effort rollback so a failed delete leaves the session usable.
      if (artifactMoved && dir !== undefined && existsSync(trashSessionDir(id)) && !existsSync(dir)) {
        await mkdir(dirname(dir), { recursive: true }).catch(() => {})
        await moveDir(trashSessionDir(id), dir).catch(() => {})
      }
      if (!wasArchived) await unarchive(id).catch(() => {})
      ctx.logger.warn(`[dsh-delete-restart] delete failed for ${id}:`, error)
      return { sessionId: id, ok: false, error: 'delete-failed' }
    }
  }

  const restoreOne = async (id) => {
    const entry = entries.find((e) => e.sessionId === id)
    const from = trashSessionDir(id)
    if (entry !== undefined && existsSync(from)) {
      if (entry.originalPath === undefined) return { sessionId: id, ok: false, error: 'no-original-path' }
      if (existsSync(entry.originalPath)) {
        await rm(from, { recursive: true, force: true })
      } else {
        await mkdir(dirname(entry.originalPath), { recursive: true })
        await moveDir(from, entry.originalPath)
      }
    }
    await unarchive(id)
    if (entry !== undefined) {
      entries = entries.filter((e) => e.sessionId !== id)
      await persistEntries()
    }
    return { sessionId: id, ok: true }
  }

  const register = (path, handler) => ctx.effect(
    () => ctx.webServer.register({
      kind: 'exact',
      path: `${ROUTE_PREFIX}${path}`,
      handler: (req, res) => {
        if (isCrossSite(req)) return respond(res, 403, { ok: false, error: 'cross-site-request' })
        return handler(req, res)
      },
    }),
    `dsh-delete-restart: route ${path}`,
  )

  register('/capabilities', async (req, res) => {
    if (req.method !== 'GET') return respond(res, 405, { ok: false, error: 'method-not-allowed' })
    respond(res, 200, { ok: true, restart: restartSupported(), trashLimit })
  })

  register('/restart', async (req, res) => {
    if (req.method !== 'POST') return respond(res, 405, { ok: false, error: 'method-not-allowed' })
    if (!restartSupported()) return respond(res, 501, { ok: false, error: 'restart-only-in-desktop' })
    if (restartPending) return respond(res, 409, { ok: false, error: 'restart-already-pending' })
    restartPending = true
    try {
      launchRestartHelper(restartDelayMs)
      respond(res, 200, { ok: true })
    } catch (error) {
      restartPending = false
      ctx.logger.warn('[dsh-delete-restart] restart spawn failed:', error)
      respond(res, 500, { ok: false, error: 'restart-spawn-failed' })
    }
  })

  register('/delete', async (req, res) => {
    if (req.method !== 'POST') return respond(res, 405, { ok: false, error: 'method-not-allowed' })
    let body
    try { body = await readJsonBody(req) } catch { return respond(res, 400, { ok: false, error: 'bad-request' }) }
    const ids = parseSessionIds(body)
    if (ids.length === 0) return respond(res, 400, { ok: false, error: 'invalid-session-id' })
    const results = []
    for (const id of ids) {
      results.push(await withMutationLock(() => deleteOne(id)).catch((error) => {
        ctx.logger.warn('[dsh-delete-restart] delete failed:', error)
        return { sessionId: id, ok: false, error: 'delete-failed' }
      }))
    }
    respond(res, 200, { ok: results.every((r) => r.ok), results })
  })

  register('/restore', async (req, res) => {
    if (req.method !== 'POST') return respond(res, 405, { ok: false, error: 'method-not-allowed' })
    let body
    try { body = await readJsonBody(req) } catch { return respond(res, 400, { ok: false, error: 'bad-request' }) }
    const ids = parseSessionIds(body)
    if (ids.length === 0) return respond(res, 400, { ok: false, error: 'invalid-session-id' })
    const results = []
    for (const id of ids) {
      results.push(await withMutationLock(() => restoreOne(id)).catch((error) => {
        ctx.logger.warn('[dsh-delete-restart] restore failed:', error)
        return { sessionId: id, ok: false, error: 'restore-failed' }
      }))
    }
    respond(res, 200, { ok: results.every((r) => r.ok), results })
  })

  register('/purge', async (req, res) => {
    if (req.method !== 'POST') return respond(res, 405, { ok: false, error: 'method-not-allowed' })
    let body
    try { body = await readJsonBody(req) } catch { return respond(res, 400, { ok: false, error: 'bad-request' }) }
    const ids = parseSessionIds(body)
    if (ids.length === 0) return respond(res, 400, { ok: false, error: 'invalid-session-id' })
    await withMutationLock(async () => {
      for (const id of ids) {
        const entry = entries.find((e) => e.sessionId === id)
        if (entry === undefined) continue
        await purgeEntry(entry)
        entries = entries.filter((e) => e.sessionId !== id)
      }
      await persistEntries()
    }).catch((error) => ctx.logger.warn('[dsh-delete-restart] purge failed:', error))
    respond(res, 200, { ok: true })
  })

  register('/trash', async (req, res) => {
    if (req.method !== 'GET') return respond(res, 405, { ok: false, error: 'method-not-allowed' })
    respond(res, 200, { ok: true, entries, limit: trashLimit })
  })

  return { loadEntries }
}

export function apply(ctx, config) {
  ctx.inject(SCOPED_SERVICES, (scoped) => {
    const { loadEntries } = setup(scoped, config)
    scoped.effect(() => {
      loadEntries().catch((error) => {
        scoped.logger.warn('[dsh-delete-restart] trash state load failed:', error)
      })
    }, 'dsh-delete-restart: setup')
  })
}