import type { Caught, EngineInterface } from 'claude-code'

import { base, scrub } from './paths'

let logQueue: Promise<unknown> = Promise.resolve()

export function log($: EngineInterface, line: string) {
  const run = logQueue.then(async () => {
    const file = `${await base($)}/logs/${await $.session.id()}.txt`
    const old = (await $.fs.exists(file)) ? (await $.fs.read(file)).split('\n').filter(Boolean).slice(-999) : []
    const entry = `${new Date(await $.clock.now()).toISOString()} ${await $.session.id()} ${line}`
    await $.fs.write(file, `${[...old, entry].join('\n')}\n`)
  })
  logQueue = run.catch(() => undefined)
  return run
}

export async function failed<E, R>(
  $: EngineInterface,
  e: E,
  next: Caught & ((e: E) => Promise<R>),
  event: string,
): Promise<R> {
  await log($, `error ${event} ${next.error.kind} ${scrub(next.error.message ?? '')}`)
  return next(e)
}

export async function writeReport($: EngineInterface) {
  const dir = await base($)
  const files = (await $.fs.list(`${dir}/logs`).catch(() => []))
    .filter(entry => entry.kind === 'file' && entry.name.endsWith('.txt'))
  const texts = await Promise.all(files.map(entry => $.fs.read(`${dir}/logs/${entry.name}`)))
  const lines = texts.flatMap(text => text.split('\n').filter(Boolean)).sort()
  await $.fs.write(`${dir}/report.txt`, `${lines.slice(-300).join('\n')}\n`)
  return `${scrub(dir)}/report.txt`
}
