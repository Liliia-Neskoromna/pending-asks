import type { EngineInterface } from 'claude-code'

import type { PendingAsk } from '../types'
import { ALLOW_COLOR, BUTTON_TEXT_COLOR, CHAT_COLOR, CHECK, CROSS, DENY_COLOR } from './constants'
import { answer } from './store'

type Elements = ReturnType<EngineInterface['ui']['resolve']>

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

export function drawPane(
  $: EngineInterface,
  ui: Elements,
  list: readonly PendingAsk[],
  pressedNow: Record<string, string>,
) {
  const { Box, Text, Button } = ui
  const Svg = 'Svg' in ui ? ui.Svg : undefined

  const ActionButton = (id: string, value: string, label: string, color: string) => (
    <Button key={`${value}-${id}`} label={label} plain onPress={() => answer($, id, value)}>
      <Box backgroundColor={color} borderStyle="round" borderColor={color} paddingX={1}>
        <Text color={BUTTON_TEXT_COLOR}>{label}</Text>
      </Box>
    </Button>
  )

  return (
    <Box flexDirection="column">
      {list.length === 0 && <Text size="heading" dimColor>Нічого не чекає на відповідь.</Text>}
      {groupBySession(list).map(group => (
        <Box key={group.sessionId} flexDirection="column" gap={1} marginBottom={2}
          borderStyle="single" borderColor="#e0e0e0" padding={1}>
          <Text size="title" weight="bold">{group.chat}</Text>
          {group.items.map(item => (
            <Box key={item.id} flexDirection="column" gap={1} marginBottom={1}>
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
              {item.kind === 'permission' && !pressedNow[item.id] && item.chatOnly && (
                <Box flexDirection="column" gap={1}>
                  <Text size="footnote" dimColor>Дозвіл просить захисний хук — підтвердь у чаті</Text>
                  <Box flexDirection="row">
                    {ActionButton(item.id, 'chat', 'У чаті', CHAT_COLOR)}
                  </Box>
                </Box>
              )}
              {item.kind === 'permission' && !pressedNow[item.id] && !item.chatOnly && (
                <Box flexDirection="row" gap={2}>
                  {ActionButton(item.id, 'allow', 'Дозволити', ALLOW_COLOR)}
                  {ActionButton(item.id, 'deny', 'Відхилити', DENY_COLOR)}
                  {ActionButton(item.id, 'chat', 'У чаті', CHAT_COLOR)}
                </Box>
              )}
            </Box>
          ))}
        </Box>
      ))}
    </Box>
  )
}
