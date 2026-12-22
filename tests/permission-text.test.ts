import { expect, mock, test } from 'claude-code/testing'
import type { ModelCompleteResult, On } from 'claude-code'

const HOME = '/home/test'
const BASE = `${HOME}/.claude/pending-asks`
const PENDING = `${BASE}/pending/chat-1.json`
const ANSWER = `${BASE}/answers/toolu_1`

type Card = { id: string; kind: string; what: string }
type Reply = { value: ModelCompleteResult } | { deny: string }
type Haiku = () => Reply | Promise<Reply>

const PANE = {
  plugin: 'pending-asks',
  component: 'Pane',
  requestId: 'pending-asks',
  surface: 'desktop',
  props: {
    title: 'Запитання від агентів',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

const world = (on: On, haiku: Haiku, hook?: string) => {
  const files = new Map<string, string>()
  const pendingWrites: string[] = []
  const calls = { haiku: 0 }
  const clock = mock.clock(on, { now: 1000 })

  on('session.id', () => ({ value: 'chat-1' }))
  on('session.root', () => ({ value: '/repo' }))
  on('session.messages', () => ({ value: [] }))
  on('ui.panes', () => ({ value: [] }))
  on('process.run', async (_, e) => {
    if (e.argv[0] === 'rm') for (const path of e.argv.slice(2)) files.delete(path)
    if (e.argv[0] === 'sleep') await clock.sleep(1000)
    return {
      value: {
        exitCode: 0,
        stdout: e.argv[0] === 'printenv' ? `${HOME}\n` : '',
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    }
  })
  on('fs.exists', (_, e) => ({ value: files.has(e.path) }))
  on('fs.read', (_, e) => (files.has(e.path) ? { value: files.get(e.path) ?? '' } : { deny: 'ENOENT' }))
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    if (e.path === PENDING) pendingWrites.push(e.text)
    return { value: undefined }
  })
  on('fs.list', (_, e) => ({
    value: [...files.keys()]
      .filter(path => path.startsWith(`${e.path}/`))
      .map(path => ({ name: path.slice(e.path.length + 1), kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false })),
  }))
  on('model.complete', () => {
    calls.haiku += 1
    return haiku()
  })
  on('tool.check', () => (hook ? { decision: 'ask', hook } : { decision: 'ask' }))

  const firstCard = () => (JSON.parse(pendingWrites[0] ?? '[]') as Card[])[0]
  const lastCards = () => JSON.parse(pendingWrites.at(-1) ?? '[]') as Card[]

  return { files, pendingWrites, calls, clock, firstCard, lastCards }
}

const HAIKU_TEXT = (): Reply => ({
  value: {
    isAnswered: true,
    text: 'Текст від Haiku',
    usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  },
})
const BASH_INPUT = { command: 'rm -rf build' }

test('a permission with a description shows it and does not ask Haiku', async ($, on) => {
  const w = world(on, HAIKU_TEXT)
  w.files.set(ANSWER, 'allow')

  const verdict = await $.tool.check({
    tool: 'Bash',
    input: { ...BASH_INPUT, description: 'Видалити папку build' },
    tool_use_id: 'toolu_1',
    approver: 'person',
  })

  expect(w.firstCard()).toEqual(expect.objectContaining({ id: 'toolu_1', what: 'Видалити папку build' }))
  expect(w.calls.haiku).toBe(0)
  expect(verdict.decision).toBe('allow')
})

test('a permission without a description shows what Haiku answered in time', async ($, on) => {
  const w = world(on, HAIKU_TEXT)
  w.files.set(ANSWER, 'allow')

  await $.tool.check({ tool: 'Bash', input: BASH_INPUT, tool_use_id: 'toolu_1', approver: 'person' })

  expect(w.firstCard()).toEqual(expect.objectContaining({ id: 'toolu_1', what: 'Текст від Haiku' }))
  expect(w.calls.haiku).toBe(1)
})

test('a permission whose Haiku is late after 2 seconds shows the raw command', async ($, on) => {
  let clock: ReturnType<typeof mock.clock> | undefined
  const w = world(on, async () => {
    await clock?.sleep(5000)
    return HAIKU_TEXT()
  })
  clock = w.clock
  w.files.set(ANSWER, 'allow')

  const check = $.tool.check({ tool: 'Bash', input: BASH_INPUT, tool_use_id: 'toolu_1', approver: 'person' })
  await w.clock.settle()
  expect(w.pendingWrites).toEqual([])
  await w.clock.advance(2000)
  await check

  expect(w.firstCard()).toEqual(expect.objectContaining({ id: 'toolu_1', what: 'Bash: rm -rf build' }))
})

test('a permission whose Haiku fails shows the raw command', async ($, on) => {
  const w = world(on, () => ({ deny: 'model unavailable' }))
  w.files.set(ANSWER, 'allow')

  await $.tool.check({ tool: 'Bash', input: BASH_INPUT, tool_use_id: 'toolu_1', approver: 'person' })

  expect(w.firstCard()).toEqual(expect.objectContaining({ id: 'toolu_1', what: 'Bash: rm -rf build' }))
  expect(w.calls.haiku).toBe(1)
})

test('a question shows its first question and does not ask Haiku', async ($, on) => {
  const w = world(on, HAIKU_TEXT)
  on('tool.call', () => ({ result: {} }))

  await $.tool.call({
    tool: 'AskUserQuestion',
    questions: [
      {
        question: 'Яку гілку взяти?',
        header: 'Гілка',
        options: [
          { label: 'master', description: 'Основна' },
          { label: 'develop', description: 'Розробка' },
        ],
        multiSelect: false,
      },
    ],
  })

  expect(w.firstCard()).toEqual(expect.objectContaining({ kind: 'question', what: 'Яку гілку взяти?' }))
  expect(w.calls.haiku).toBe(0)
})

test('the same call asked twice leaves one card', async ($, on) => {
  const w = world(on, HAIKU_TEXT)
  const input = { ...BASH_INPUT, description: 'Видалити папку build' }

  const first = $.tool.check({ tool: 'Bash', input, tool_use_id: 'toolu_1', approver: 'person' })
  const second = $.tool.check({ tool: 'Bash', input, tool_use_id: 'toolu_1', approver: 'person' })
  await w.clock.settle()

  expect(w.lastCards().filter(card => card.id === 'toolu_1')).toHaveLength(1)

  w.files.set(ANSWER, 'allow')
  await w.clock.advance(1000)
  w.files.set(ANSWER, 'allow')
  await w.clock.advance(1000)
  await Promise.all([first, second])
})

test('a permission asked by a PreToolUse hook offers only the chat', async ($, on) => {
  const w = world(on, HAIKU_TEXT, 'PreToolUse')
  const input = { ...BASH_INPUT, description: 'Видалити папку build' }

  const check = $.tool.check({ tool: 'Bash', input, tool_use_id: 'toolu_1', approver: 'person' })
  await w.clock.settle()
  const ui = await $.ui.mount(PANE)

  expect(await ui.find({ key: 'allow-toolu_1' })).toBe(undefined)
  expect(await ui.find({ key: 'deny-toolu_1' })).toBe(undefined)
  expect((await ui.find({ type: 'Text', text: /захисний хук/ }))?.text).toBe(
    'Дозвіл просить захисний хук — підтвердь у чаті',
  )

  await ui.press({ key: 'chat-toolu_1' })
  await w.clock.advance(1000)

  expect((await check).decision).toBe('ask')
  await ui.unmount()
})

test('an ordinary permission offers all three buttons', async ($, on) => {
  const w = world(on, HAIKU_TEXT)
  const input = { ...BASH_INPUT, description: 'Видалити папку build' }

  const check = $.tool.check({ tool: 'Bash', input, tool_use_id: 'toolu_1', approver: 'person' })
  await w.clock.settle()
  const ui = await $.ui.mount(PANE)

  expect(await ui.findAll({ type: 'Button' })).toHaveLength(3)
  expect(await ui.find({ type: 'Text', text: /захисний хук/ })).toBe(undefined)

  await ui.press({ key: 'allow-toolu_1' })
  await w.clock.advance(1000)

  expect((await check).decision).toBe('allow')
  await ui.unmount()
})
