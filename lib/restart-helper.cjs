/**
 * dsh-delete-restart — detached restart helper (CommonJS, plain Node).
 *
 * Usage: node restart-helper.cjs <mainPid> <exePath> <delayMs>
 *
 * Waits for the reply flush delay, terminates ONLY the Electron main process
 * (no tree kill — the Host child shuts down gracefully on IPC disconnect and
 * renderer/GPU children exit with the browser process; a tree kill would also
 * reach this helper through its parent chain), waits for the process to be
 * gone plus a single-instance-lock grace, then relaunches the app executable
 * with a cleaned environment.
 */
'use strict'
const { spawn } = require('node:child_process')
const { dirname } = require('node:path')

const [pidRaw, exePath, delayRaw] = process.argv.slice(2)
const mainPid = Number(pidRaw)
const delayMs = Number(delayRaw) || 800

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

function run(command, args) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: 'ignore', windowsHide: true })
    child.once('error', () => resolve())
    child.once('close', () => resolve())
  })
}

async function main() {
  if (!Number.isSafeInteger(mainPid) || mainPid <= 0 || typeof exePath !== 'string' || exePath === '') {
    process.exit(1)
  }
  await sleep(delayMs)

  if (process.platform === 'win32') {
    await run('taskkill', ['/F', '/PID', String(mainPid)])
  } else {
    try { process.kill(mainPid, 'SIGTERM') } catch {}
    for (let i = 0; i < 50 && alive(mainPid); i += 1) await sleep(100)
    if (alive(mainPid)) {
      try { process.kill(mainPid, 'SIGKILL') } catch {}
    }
  }

  const deadline = Date.now() + 20000
  while (alive(mainPid) && Date.now() < deadline) await sleep(200)
  // Grace for the OS to release the single-instance lock and file handles.
  await sleep(600)

  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.DSH_DESKTOP_NODE_EXECUTABLE
  delete env.NODE_OPTIONS

  try {
    const child = spawn(exePath, [], {
      detached: true,
      stdio: 'ignore',
      env,
      cwd: dirname(exePath),
    })
    child.unref()
  } catch {
    process.exit(1)
  }
  process.exit(0)
}

main()