import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { PendingAsk } from '../types'

const PANE = 'pending-asks'
const TITLE = 'Запитання від агентів'
const ISSUES = 'https://github.com/Liliia-Neskoromna/pending-asks/issues/new'
const QUESTION_TOOLS = ['AskUserQuestion', 'ExitPlanMode']
const all = atom({ plugin: 'pending-asks', key: 'all' } as const, [])
const done = atom({ plugin: 'pending-asks', key: 'done' } as const, {})

const cut = (text: string, size: number) =>
  text.length > size ? `${text.slice(0, size - 1)}…` : text

const describe = (tool: string, input: unknown): string => {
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

const humanize = async ($: EngineInterface, task: string, text: string) => {
  const reply = await $.model.complete({
    model: 'haiku',
    prompt: `${task} Відповідай лише результатом, українською, до 8 слів, без лапок.\n\n${cut(text, 2000)}`,
  })
  return reply.isAnswered ? cut(reply.text.trim(), 80) : undefined
}

let title: string | undefined

const appTitle = async ($: EngineInterface) => {
  const { stdout } = await $.process.run(['printenv', 'HOME'])
  const project = (await $.session.root()).replace(/[^A-Za-z0-9]/g, '-')
  const file = `${stdout.trim()}/.claude/projects/${project}/${await $.session.id()}/custom-title.json`
  try {
    return (JSON.parse(await $.fs.read(file)) as { customTitle?: string }).customTitle || undefined
  } catch {
    return undefined
  }
}

const chatLabel = async ($: EngineInterface) => {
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

let home: string | undefined
let baseDir: string | undefined

const base = async ($: EngineInterface) => {
  if (!baseDir) {
    const { stdout } = await $.process.run(['printenv', 'HOME'])
    home = stdout.trim()
    baseDir = `${home}/.claude/pending-asks`
  }
  return baseDir
}

const log = async ($: EngineInterface, line: string) => {
  const file = `${await base($)}/log.txt`
  const old = (await $.fs.exists(file)) ? (await $.fs.read(file)).split('\n').filter(Boolean).slice(-999) : []
  const entry = `${new Date(await $.clock.now()).toISOString()} ${await $.session.id()} ${line}`
  await $.fs.write(file, `${[...old, entry].join('\n')}\n`)
}

const scrub = (text: string) => (home ? text.split(home).join('~') : text).replace(/\s+/g, ' ')

const failed = async ($: EngineInterface, e: any, next: any, event: string) => {
  await log($, `error ${event} ${next.error.kind} ${scrub(next.error.message ?? '')}`)
  return next(e)
}

const pendingDir = async ($: EngineInterface) => `${await base($)}/pending`
const answersDir = async ($: EngineInterface) => `${await base($)}/answers`

const readList = async ($: EngineInterface, file: string): Promise<PendingAsk[]> => {
  try {
    const list = JSON.parse(await $.fs.read(file))
    return Array.isArray(list) ? (list as PendingAsk[]) : []
  } catch {
    return []
  }
}

const ownFile = async ($: EngineInterface) => `${await pendingDir($)}/${await $.session.id()}.json`

const readOwn = async ($: EngineInterface) => readList($, await ownFile($))

const writeOwn = async ($: EngineInterface, list: PendingAsk[]) => {
  const file = await ownFile($)
  if (list.length > 0) await $.fs.write(file, JSON.stringify(list))
  else if (await $.fs.exists(file)) await $.process.run(['rm', '-f', file])
}

const refresh = async ($: EngineInterface) => {
  const dir = await pendingDir($)
  const files = (await $.fs.list(dir).catch(() => []))
    .filter(entry => entry.kind === 'file' && entry.name.endsWith('.json'))
  const lists = await Promise.all(files.map(entry => readList($, `${dir}/${entry.name}`)))
  const merged = lists
    .flat()
    .filter(item => !hidden.has(item.id))
  await update($, all, prev => {
    const animating = prev.filter(
      item => pressed.has(item.id) && !hidden.has(item.id) && !merged.some(one => one.id === item.id),
    )
    return [...merged, ...animating].sort((a, b) => a.since - b.since)
  })
}

const addPending = async (
  $: EngineInterface,
  id: string,
  tool: string,
  input: unknown,
) => {
  const own = await readOwn($)
  if (own.some(item => item.id === id)) return
  const item: PendingAsk = {
    id,
    sessionId: await $.session.id(),
    chat: await chatLabel($),
    kind: QUESTION_TOOLS.includes(tool) ? 'question' : 'permission',
    what: describe(tool, input),
    since: await $.clock.now(),
  }
  await writeOwn($, [...own, item])
  await refresh($)
  if (item.kind === 'permission') {
    void humanize($, 'Опиши, на що агент просить дозволу.', `${tool}: ${JSON.stringify(input)}`)
      .then(what => (what ? replaceWhat($, id, what) : undefined))
  }
}

const replaceWhat = async ($: EngineInterface, id: string, what: string) => {
  const own = await readOwn($)
  if (!own.some(item => item.id === id)) return
  await writeOwn($, own.map(item => (item.id === id ? { ...item, what } : item)))
  await refresh($)
}

const removePending = async ($: EngineInterface, id: string) => {
  const own = await readOwn($)
  if (!own.some(item => item.id === id)) return
  await writeOwn($, own.filter(item => item.id !== id))
  await refresh($)
}

const waitForAnswer = async ($: EngineInterface, id: string, signal: AbortSignal) => {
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

const pressed = new Set<string>()
const hidden = new Set<string>()
const asked = new Set<string>()
const waiting = new Set<string>()

const CHECK = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><rect width="28" height="28" rx="8" fill="#b9f6ca"/><path d="M8 14.5l4 4 8-9" fill="none" stroke="#1b1b1b" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="30" stroke-dashoffset="30"><animate attributeName="stroke-dashoffset" to="0" dur="0.4s" fill="freeze"/></path></svg>`
const CROSS = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28"><rect width="28" height="28" rx="8" fill="#ffcdd2"/><path d="M9.5 9.5l9 9M18.5 9.5l-9 9" fill="none" stroke="#1b1b1b" stroke-width="3" stroke-linecap="round" stroke-dasharray="26" stroke-dashoffset="26"><animate attributeName="stroke-dashoffset" to="0" dur="0.4s" fill="freeze"/></path></svg>`

const answer = ($: EngineInterface, id: string, value: string) => {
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

const groupBySession = (list: readonly PendingAsk[]) => {
  const groups = new Map<string, { sessionId: string; chat: string; items: PendingAsk[] }>()
  for (const item of list) {
    const group = groups.get(item.sessionId) ?? { sessionId: item.sessionId, chat: item.chat, items: [] }
    groups.set(item.sessionId, { ...group, items: [...group.items, item] })
  }
  return [...groups.values()]
}

const askedAt = (since: number) =>
  new Date(since).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await writeOwn($, [])
    await $.command.register({
      name: 'pending-asks',
      description: 'Показати дозволи й питання з усіх чатів, що чекають відповіді',
    })
    await $.command.register({
      name: 'pending-asks-report',
      description: 'Зберегти журнал pending-asks для звіту про помилку',
    })
    $.clock.every(3000, () => void refresh($))
    void refresh($)
    void $.ui.open({ id: PANE, title: TITLE })

    return next(e)
  }).catch(($, e, next) => failed($, e, next, 'session.start'))

  on('session.attach', async ($, e, next) => {
    const attached = await next(e)
    void $.ui.open({ id: PANE, title: TITLE })

    return attached
  }).catch(($, e, next) => failed($, e, next, 'session.attach'))

  on('session.end', async ($, e, next) => {
    await writeOwn($, [])

    return next(e)
  }).catch(($, e, next) => failed($, e, next, 'session.end'))

  on('command.run', { command: 'pending-asks' }, async $ => {
    await refresh($)
    await $.ui.open({ id: PANE, title: TITLE })

    return { text: `Панель «${TITLE}» відкрито.` }
  }).catch(($, e, next) => failed($, e, next, 'command.run'))

  on('command.run', { command: 'pending-asks-report' }, async $ => {
    const dir = await base($)
    const file = `${dir}/log.txt`
    const lines = (await $.fs.exists(file)) ? (await $.fs.read(file)).split('\n').filter(Boolean) : []
    await $.fs.write(`${dir}/report.txt`, `${lines.slice(-300).join('\n')}\n`)

    return { text: `Журнал збережено в ${scrub(dir)}/report.txt. Прикріпи файл до нового issue: ${ISSUES}` }
  }).catch(($, e, next) => failed($, e, next, 'command.run'))

  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    if (verdict.decision !== 'ask' || !e.approver || !e.tool_use_id) return verdict
    if (QUESTION_TOOLS.includes(e.tool)) return verdict
    await addPending($, e.tool_use_id, e.tool, e.input)
    await log($, `ask ${e.tool_use_id} ${e.tool} approver=${e.approver}`)
    asked.add(e.tool_use_id)
    waiting.add(e.tool_use_id)
    try {
      const picked = await waitForAnswer($, e.tool_use_id, next.signal)
      await log($, `answer ${e.tool_use_id} ${picked ?? 'none'} aborted=${next.signal.aborted}`)
      return picked === 'allow' || picked === 'deny'
        ? { decision: picked, reason: 'Відповідь з панелі «Запитання від агентів»' }
        : verdict
    } finally {
      waiting.delete(e.tool_use_id)
      await removePending($, e.tool_use_id)
    }
  }).catch(($, e, next) => failed($, e, next, 'tool.check'))

  on('tool.run', async ($, e, next) => {
    if (asked.delete(e.tool_use_id)) {
      await log($, `run ${e.tool_use_id} first=${waiting.has(e.tool_use_id) ? 'chat' : 'panel'}`)
    }
    return next(e)
  }).catch(($, e, next) => failed($, e, next, 'tool.run'))

  on('tool.call', async ($, e, next) => {
    if (QUESTION_TOOLS.includes(e.tool)) {
      await addPending($, e.tool_use_id, e.tool, e)
    }
    try {
      return await next(e)
    } finally {
      await removePending($, e.tool_use_id)
    }
  }).catch(($, e, next) => failed($, e, next, 'tool.call'))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Box, Text, Button } = ui
    const Svg = 'Svg' in ui ? ui.Svg : undefined
    const list = await read($, all)
    const pressedNow = await read($, done)

    return (
      <Box flexDirection="column">
        {list.length === 0 && <Text size="heading" dimColor>Нічого не чекає на відповідь.</Text>}
        {groupBySession(list).map(group => (
          <Box key={group.sessionId} flexDirection="column" gap={1} marginBottom={2}
            borderStyle="single" borderColor="#e0e0e0" padding={1}>
            <Text size="title" weight="bold">{group.chat}</Text>
            {group.items.map(item => (
              <Box flexDirection="column" gap={1} marginBottom={1}>
                <Text size="heading">
                  {item.kind === 'question' ? 'Питання' : 'Дозвіл'} · {item.what}
                </Text>
                <Text size="footnote" dimColor>{askedAt(item.since)}</Text>
                {item.kind === 'permission' && pressedNow[item.id] === 'allow' && (
                  Svg
                    ? <Svg source={CHECK} alt="Дозволено" width={28} height={28} isInteractive />
                    : <Text size="footnote" dimColor>Дозволено</Text>
                )}
                {item.kind === 'permission' && pressedNow[item.id] === 'deny' && (
                  Svg
                    ? <Svg source={CROSS} alt="Відхилено" width={28} height={28} isInteractive />
                    : <Text size="footnote" dimColor>Відхилено</Text>
                )}
                {item.kind === 'permission' && pressedNow[item.id] === 'chat' && (
                  <Text size="footnote" dimColor>Відповідь у чаті</Text>
                )}
                {item.kind === 'permission' && !pressedNow[item.id] && (
                  <Box flexDirection="row" gap={2}>
                    <Button key={`allow-${item.id}`} label="Дозволити" plain onPress={() => answer($, item.id, 'allow')}>
                      <Box backgroundColor="#b9f6ca" borderStyle="round" borderColor="#b9f6ca" paddingX={1}>
                        <Text color="#1b1b1b">Дозволити</Text>
                      </Box>
                    </Button>
                    <Button key={`deny-${item.id}`} label="Відхилити" plain onPress={() => answer($, item.id, 'deny')}>
                      <Box backgroundColor="#ffcdd2" borderStyle="round" borderColor="#ffcdd2" paddingX={1}>
                        <Text color="#1b1b1b">Відхилити</Text>
                      </Box>
                    </Button>
                    <Button key={`chat-${item.id}`} label="У чаті" plain onPress={() => answer($, item.id, 'chat')}>
                      <Box backgroundColor="#eeeeee" borderStyle="round" borderColor="#eeeeee" paddingX={1}>
                        <Text color="#1b1b1b">У чаті</Text>
                      </Box>
                    </Button>
                  </Box>
                )}
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    )
  }).catch(($, e, next) => failed($, e, next, 'ui.render'))
}
