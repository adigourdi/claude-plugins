import { expect, mock, test } from 'claude-code/testing'

import { GLOW } from './glow.fixture'

const FILE = '/w/a.md'
const VIEW = { columns: 155, rows: 40, isFullscreen: true } as const
const pane = (offset = 0) =>
  ({
    plugin: 'glow-pane', component: 'Pane', requestId: 'glow-pane', surface: 'terminal', viewport: VIEW,
    props: { title: 'a.md', isFocused: true, bodyColumns: 69, placement: 'dock', scroll: { offset, bodyRows: 10 }, view: {} },
  }) as const

type Calls = { argv: string[][]; opened: string[]; commands: string[]; logs: string[] }
const none = (): Calls => ({ argv: [], opened: [], commands: [], logs: [] })

// The engine under the mod, with a session started on it.
const engine = async ($: any, on: any, calls: Calls, { out = GLOW, hasGlow = true, isInteractive = true } = {}) => {
  mock.clock(on)
  on('session.start', (_: unknown, e: { cwd: string }) => ({ cwd: e.cwd }))
  on('command.register', (_: unknown, e: { name: string }) => {
    calls.commands.push(e.name)
    return { value: { command: e.name } }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('ui.log', (_: unknown, e: { text: string }) => {
    calls.logs.push(e.text)
    return { value: undefined }
  })
  on('session.cwd', () => ({ value: '/w' }))
  on('env.get', (_: unknown, e: { name: string }) => ({ value: e.name === 'HOME' ? '/h' : undefined }))
  on('fs.stat', (_: unknown, e: { path: string }) => (e.path === FILE ? { value: { kind: 'file', size: 9, mtimeMs: 1, isSymlink: false } } : { deny: 'missing' }))
  on('fs.read', (_: unknown, e: { path: string }) => ({ value: e.path.endsWith('glow.yml') ? 'style: "auto"\nwidth: 0\n' : '# Title' }))
  on('process.run', (_: unknown, e: { argv: string[] }) => {
    if (!hasGlow) return { deny: 'spawn glow ENOENT' }
    if (e.argv[1] !== '--version') calls.argv.push([...e.argv])
    return { value: { exitCode: 0, stdout: out, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.open', (_: unknown, e: { id: string }) => {
    calls.opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.scroll', () => ({ value: {} }))
  await $.session.start({ cwd: '/w', surface: 'terminal', isInteractive } as any)
}

const reply = {
  plugin: 'glow-pane', component: 'AssistantMessage', requestId: 'm1', surface: 'terminal', viewport: VIEW,
  props: { text: 'Wrote `a.md` and `gone.md`.', isFirstOfReply: true },
} as any

test('a click on a path in a reply opens the pane, drawn by glow', async ($, on) => {
  const calls = none()
  await engine($, on, calls)
  expect(calls.commands).toEqual(['glow'])
  expect(calls.logs).toEqual([])
  const message = await $.ui.mount(reply)
  const md = await message.find({ key: 'reply' })
  expect(md?.text).toBe('Wrote [`a.md`](file:///w/a.md) and `gone.md`.')
  await message.press({ key: 'reply', link: { href: 'file:///w/a.md' } } as any)
  expect(calls.opened).toEqual(['glow-pane'])

  const ui = await $.ui.mount(pane() as any)
  expect((await ui.find({ type: 'Text', text: /Title/ }))).toBeDefined()
  expect(calls.argv).toEqual([['glow', '--pager=false', '--images=false', '-s', 'dark', '-w', '69', '-']])
  await ui.unmount()
  await message.unmount()
})

test('a long file draws only the rows near the window', async ($, on) => {
  const calls = none()
  on('command.run', () => ({ text: '' }))
  await engine($, on, calls, { out: Array.from({ length: 5000 }, (_, i) => `row-${i}`).join('\n') })
  await $.command.run({ command: 'glow', args: 'a.md' } as any)
  const ui = await $.ui.mount(pane(2500) as any)
  expect(await ui.find({ type: 'Text', text: /^row-2500$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^row-0$/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^row-4999$/ })).toBeUndefined()
  await ui.unmount()
})

test('without glow installed: no command, and replies stay as the engine draws them', async ($, on) => {
  const calls = none()
  on('ui.render', ($: any, e: any) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await engine($, on, calls, { hasGlow: false })
  expect(calls.commands).toEqual([])
  expect(calls.logs.length).toBe(1)
  expect(calls.logs[0]).toContain('glow was not found')
  const message = await $.ui.mount(reply)
  expect(await message.find({ key: 'reply' })).toBeUndefined()
  expect((await message.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await message.unmount()
})

test('without glow in a run nobody watches: no message', async ($, on) => {
  const calls = none()
  await engine($, on, calls, { hasGlow: false, isInteractive: false })
  expect(calls.logs).toEqual([])
})
