import { read } from 'claude-code'
import type { Register } from 'claude-code'

import { ISSUES, PANE, QUESTION_TOOLS, TITLE } from './constants'
import { rememberTitle } from './labels'
import { failed, log, writeReport } from './log'
import { drawPane } from './pane'
import { addPending, cleanAnswers, refresh, refreshIfShown, removePending, waitForAnswer, writeOwn } from './store'
import { asked, waiting } from './state'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await writeOwn($, [])
    void cleanAnswers($)
    await $.command.register({
      name: 'pending-asks',
      description: 'Показати дозволи й питання з усіх чатів, що чекають відповіді',
    })
    await $.command.register({
      name: 'pending-asks-report',
      description: 'Зберегти журнал pending-asks для звіту про помилку',
    })
    $.clock.every(3000, () => void refreshIfShown($))
    void refresh($)
    void $.ui.open({ id: PANE, title: TITLE })

    return next(e)
  }).catch(($, e, next) => failed($, e, next, 'session.start'))

  on('classic.SessionStart', async ($, e, next) => {
    rememberTitle(e.session_title)
    return next(e)
  }).catch(($, e, next) => failed($, e, next, 'classic.SessionStart'))

  on('classic.UserPromptSubmit', async ($, e, next) => {
    rememberTitle(e.session_title)
    return next(e)
  }).catch(($, e, next) => failed($, e, next, 'classic.UserPromptSubmit'))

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
    const report = await writeReport($)

    return { text: `Журнал збережено в ${report}. Прикріпи файл до нового issue: ${ISSUES}` }
  }).catch(($, e, next) => failed($, e, next, 'command.run'))

  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    if (verdict.decision !== 'ask' || !e.approver || !e.tool_use_id) return verdict
    if (QUESTION_TOOLS.includes(e.tool)) return verdict
    await addPending($, e.tool_use_id, e.tool, e.input, verdict.hook === 'PreToolUse')
    await log($, `ask ${e.tool_use_id} ${e.tool} approver=${e.approver} hook=${verdict.hook ?? 'none'}`)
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
    if (!QUESTION_TOOLS.includes(e.tool)) return next(e)
    await addPending($, e.tool_use_id, e.tool, e)
    try {
      return await next(e)
    } finally {
      await removePending($, e.tool_use_id)
    }
  }).catch(($, e, next) => failed($, e, next, 'tool.call'))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) =>
    drawPane(
      $,
      $.ui.resolve(e),
      (await read($, { plugin: 'pending-asks', key: 'all' })) ?? [],
      (await read($, { plugin: 'pending-asks', key: 'done' })) ?? {},
    ),
  ).catch(($, e, next) => failed($, e, next, 'ui.render'))
}
