export type PendingAsk = {
  id: string
  sessionId: string
  chat: string
  kind: 'permission' | 'question'
  what: string
  since: number
  chatOnly: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'pending-asks': { all: PendingAsk[]; done: Record<string, string> }
  }
}
