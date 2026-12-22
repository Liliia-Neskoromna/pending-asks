import { atom, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { PendingAsk } from '../types'
import { PANE, QUESTION_TOOLS } from './constants'
import { chatLabel, describe, humanize } from './labels'
import { answersDir, pendingDir } from './paths'
import { hidden, pressed } from './state'

const all = atom({ plugin: 'pending-asks', key: 'all' } as const, [])
const done = atom({ plugin: 'pending-asks', key: 'done' } as const, {})

async function readList($: EngineInterface, file: string): Promise<PendingAsk[]> {
  try {
    const list = JSON.parse(await $.fs.read(file))
    return Array.isArray(list) ? (list as PendingAsk[]) : []
  } catch {
    return []
  }
}

async function ownFile($: EngineInterface) {
  return `${await pendingDir($)}/${await $.session.id()}.json`
}

async function readOwn($: EngineInterface) {
  return readList($, await ownFile($))
}

export async function writeOwn($: EngineInterface, list: PendingAsk[]) {
  const file = await ownFile($)
  if (list.length > 0) await $.fs.write(file, JSON.stringify(list))
  else if (await $.fs.exists(file)) await $.process.run(['rm', '-f', file])
}

let queue: Promise<unknown> = Promise.resolve()

function changeOwn($: EngineInterface, change: (list: PendingAsk[]) => PendingAsk[]) {
  const run = queue.then(async () => {
    const own = await readOwn($)
    const updated = change(own)
    if (updated === own) return false
    await writeOwn($, updated)
    return true
  })
  queue = run.catch(() => undefined)
  return run
}

export async function refresh($: EngineInterface) {
  const dir = await pendingDir($)
  const files = (await $.fs.list(dir).catch(() => []))
    .filter(entry => entry.kind === 'file' && entry.name.endsWith('.json'))
  const lists = await Promise.all(files.map(entry => readList($, `${dir}/${entry.name}`)))
  const raw = lists.flat()
  for (const id of hidden) {
    if (!raw.some(item => item.id === id)) {
      hidden.delete(id)
      pressed.delete(id)
    }
  }
  const merged = raw.filter(item => !hidden.has(item.id))
  await update($, all, prev => {
    const animating = prev.filter(
      item => pressed.has(item.id) && !hidden.has(item.id) && !merged.some(one => one.id === item.id),
    )
    return [...merged, ...animating].sort((a, b) => a.since - b.since)
  })
}

export async function refreshIfShown($: EngineInterface) {
  const panes = await $.ui.panes()
  if (panes.some(pane => pane.id === PANE && pane.isPlaced)) await refresh($)
}

export async function addPending(
  $: EngineInterface,
  id: string,
  tool: string,
  input: unknown,
  chatOnly = false,
) {
  const since = await $.clock.now()
  const kind = QUESTION_TOOLS.includes(tool) ? 'question' : 'permission'
  const item: PendingAsk = {
    id,
    sessionId: await $.session.id(),
    chat: await chatLabel($),
    kind,
    what: (kind === 'permission' && !hasDescription(input) && (await humanWhat($, tool, input))) || describe(tool, input),
    since,
    chatOnly,
  }
  if (!(await changeOwn($, own => (own.some(one => one.id === id) ? own : [...own, item])))) return
  await refresh($)
}

const hasDescription = (input: unknown) =>
  typeof (input as { description?: unknown } | undefined)?.description === 'string'

function humanWhat($: EngineInterface, tool: string, input: unknown) {
  return Promise.race([
    humanize(
      $,
      'Назви дію, яку виконає інструмент, одним реченням у формі наказу, наприклад «Видалити файл X». Не оцінюй, чи потрібен дозвіл.',
      `${tool}: ${JSON.stringify(input)}`,
    ).catch(() => undefined),
    new Promise<undefined>(resolve => $.clock.after(2000, () => resolve(undefined))),
  ])
}

export async function removePending($: EngineInterface, id: string) {
  const changed = await changeOwn($, own =>
    own.some(item => item.id === id) ? own.filter(item => item.id !== id) : own,
  )
  if (changed) await refresh($)
}

export async function waitForAnswer($: EngineInterface, id: string, signal: AbortSignal) {
  const file = `${await answersDir($)}/${id}`
  while (!signal.aborted) {
    if (await $.fs.exists(file)) {
      const value = (await $.fs.read(file)).trim()
      await $.process.run(['rm', '-f', file])
      return value
    }
    await $.process.run(['sleep', '1'])
  }
  return undefined
}

const DAY = 24 * 60 * 60 * 1000

export async function cleanAnswers($: EngineInterface) {
  const dir = await answersDir($)
  const now = await $.clock.now()
  const stale = (await $.fs.list(dir).catch(() => []))
    .filter(entry => entry.kind === 'file' && entry.mtimeMs < now - DAY)
    .map(entry => `${dir}/${entry.name}`)
  if (stale.length > 0) await $.process.run(['rm', '-f', ...stale])
}

export function answer($: EngineInterface, id: string, value: string) {
  if (pressed.has(id)) return
  pressed.add(id)
  void update($, done, map => ({ ...map, [id]: value }))
  void answersDir($).then(dir => $.fs.write(`${dir}/${id}`, value))
  $.clock.after(1000, () => {
    hidden.add(id)
    void update($, all, list => list.filter(item => item.id !== id))
    void update($, done, map => Object.fromEntries(Object.entries(map).filter(([key]) => key !== id)))
  })
}
