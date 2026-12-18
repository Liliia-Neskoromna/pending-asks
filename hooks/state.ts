import { atom } from 'claude-code'

export const all = atom({ plugin: 'pending-asks', key: 'all' } as const, [])
export const done = atom({ plugin: 'pending-asks', key: 'done' } as const, {})

export const pressed = new Set<string>()
export const hidden = new Set<string>()
export const asked = new Set<string>()
export const waiting = new Set<string>()
