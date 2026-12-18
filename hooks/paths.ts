import type { EngineInterface } from 'claude-code'

let home: string | undefined
let baseDir: string | undefined

export const homeDir = async ($: EngineInterface) => {
  if (!home) home = (await $.process.run(['printenv', 'HOME'])).stdout.trim()
  return home
}

export const base = async ($: EngineInterface) => {
  if (!baseDir) baseDir = `${await homeDir($)}/.claude/pending-asks`
  return baseDir
}

export const pendingDir = async ($: EngineInterface) => `${await base($)}/pending`
export const answersDir = async ($: EngineInterface) => `${await base($)}/answers`

export const scrub = (text: string) => (home ? text.split(home).join('~') : text).replace(/\s+/g, ' ')
