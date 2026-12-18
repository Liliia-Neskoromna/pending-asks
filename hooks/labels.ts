import type { EngineInterface } from 'claude-code'

import { homeDir } from './paths'

export const cut = (text: string, size: number) =>
  text.length > size ? `${text.slice(0, size - 1)}…` : text

export const describe = (tool: string, input: unknown): string => {
  const args = (input ?? {}) as Record<string, unknown>
  if (tool === 'AskUserQuestion') {
    const first = (args.questions as { question?: string }[] | undefined)?.[0]
    return cut(first?.question ?? 'Питання', 160)
  }
  if (tool === 'ExitPlanMode') return 'Погодити план'
  if (typeof args.description === 'string') return cut(args.description, 140)
  const detail = args.command ?? args.file_path ?? args.url ?? args.pattern
  return typeof detail === 'string' ? `${tool}: ${cut(detail, 140)}` : tool
}

export const humanize = async ($: EngineInterface, task: string, text: string) => {
  const reply = await $.model.complete({
    model: 'haiku',
    prompt: `${task} Відповідай лише результатом, українською, до 8 слів, без лапок.\n\n${cut(text, 2000)}`,
  })
  return reply.isAnswered ? cut(reply.text.trim(), 80) : undefined
}

let title: string | undefined
let sessionTitle: string | undefined

export const rememberTitle = (value: string | undefined) => {
  if (value) sessionTitle = value
}

const appTitle = async ($: EngineInterface) => {
  const project = (await $.session.root()).replace(/[^A-Za-z0-9]/g, '-')
  const file = `${await homeDir($)}/.claude/projects/${project}/${await $.session.id()}/custom-title.json`
  try {
    return (JSON.parse(await $.fs.read(file)) as { customTitle?: string }).customTitle || undefined
  } catch {
    return undefined
  }
}

export const chatLabel = async ($: EngineInterface) => {
  if (sessionTitle) return sessionTitle
  const fromApp = await appTitle($)
  if (fromApp) return fromApp
  if (title) return title
  const root = await $.session.root()
  const folder = root.split('/').filter(Boolean).at(-1) ?? root
  const first = (await $.session.messages()).find(m => m.role === 'user')
  const text = first?.text?.replace(/\s+/g, ' ').trim()
  title = (text && (await humanize($, 'Дай коротку назву чату за першим повідомленням.', text))) || folder
  return title
}
