import type { EngineInterface } from 'claude-code'

let home: string | undefined
let baseDir: string | undefined

export async function homeDir($: EngineInterface) {
  if (!home) home = (await $.process.run(['printenv', 'HOME'])).stdout.trim()
  return home
}

export async function base($: EngineInterface) {
  if (!baseDir) baseDir = `${await homeDir($)}/.claude/pending-asks`
  return baseDir
}

export async function pendingDir($: EngineInterface) {
  return `${await base($)}/pending`
}

export async function answersDir($: EngineInterface) {
  return `${await base($)}/answers`
}

export const scrub = (text: string) => (home ? text.split(home).join('~') : text).replace(/\s+/g, ' ')
