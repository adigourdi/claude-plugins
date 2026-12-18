import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { GlowDoc } from '../types'
import { parse } from './ansi'
import type { Row } from './ansi'
import { hrefOf, isMd, linkify, mayName, namesIn, resolve } from './links'

const PANE = 'glow-pane'
const NONE: GlowDoc = { path: '', stamp: '' }
const HEADER_ROWS = 2
const MAX_WIDTH = 120 // where glow's own auto width stops
const ASK_COLUMNS = 120 // the surface grants at most 45% of the terminal

const doc = atom({ plugin: 'glow-pane', key: 'doc' } as const, NONE, { shape: 'doc-1' })

const homeOf = async ($: EngineInterface): Promise<string> => (await $.env.get('HOME')) ?? ''

const stampOf = async ($: EngineInterface, path: string): Promise<string> => {
  const stat = await $.fs.stat(path).catch(() => null)
  return stat?.kind === 'file' ? `${stat.size}:${stat.mtimeMs}` : ''
}

// The two settings of glow.yml that shape the drawing. glow reads its terminal to settle style `auto`; a pane is
// no terminal, so `auto` is dark here (set `style: light` in glow.yml for both).
const glowConfig = async ($: EngineInterface): Promise<{ style: string; width: number }> => {
  const base = (await $.env.get('XDG_CONFIG_HOME')) || `${await homeOf($)}/.config`
  const text = await $.fs.read(`${base}/glow/glow.yml`).catch(() => '')
  const value = (key: string) => new RegExp(`^${key}:\\s*["']?([^"'#\\n]*)`, 'm').exec(text)?.[1]?.trim() ?? ''
  const style = value('style')
  return { style: !style || style === 'auto' ? 'dark' : style, width: Number(value('width')) || 0 }
}

// Settled at session start. Without glow on the PATH there is no command, no link and no pane.
let hasGlow = false
const OFF = 'off because glow was not found. Install it (https://github.com/charmbracelet/glow#installation), then start a new session.'
const findGlow = ($: EngineInterface): Promise<boolean> =>
  $.process.run(['glow', '--version'], { timeoutMs: 5_000 }).then(
    run => run.exitCode === 0,
    () => false,
  )

type Drawn = { key: string; rows: Row[]; error: string }
let drawn: Drawn = { key: '', rows: [], error: '' }

const draw = async ($: EngineInterface, { path, stamp }: GlowDoc, columns: number): Promise<Drawn> => {
  const key = `${columns}|${stamp}|${path}`
  if (drawn.key === key) return drawn
  const fail = (error: string): Drawn => ({ key, rows: [], error })
  let next: Drawn
  try {
    const { style, width } = await glowConfig($)
    const wrap = Math.min(columns, width || MAX_WIDTH)
    const run = await $.process.run(['glow', '--pager=false', '--images=false', '-s', style, '-w', String(wrap), '-'], {
      stdin: await $.fs.read(path),
      env: { CLICOLOR_FORCE: '1', COLORTERM: 'truecolor' },
      timeoutMs: 15_000,
    })
    next = run.exitCode === 0 ? { key, rows: parse(run.stdout, columns), error: '' } : fail(run.stderr.trim() || `glow exited with ${run.exitCode}`)
  } catch (err) {
    next = fail(err instanceof Error ? err.message : String(err))
  }
  drawn = next
  return next
}

const show = async ($: EngineInterface, path: string): Promise<boolean> => {
  const stamp = await stampOf($, path)
  if (!stamp) return false
  await update($, doc, () => ({ path, stamp }))
  await $.ui.open({ id: PANE, title: path.slice(path.lastIndexOf('/') + 1), focus: true, closeOnEscape: true, columns: ASK_COLUMNS })
  await $.ui.scroll({ in: PANE, to: 'start' }).catch(() => undefined)
  return true
}

const press = async ($: EngineInterface, href: string): Promise<void> => {
  const path = resolve(href, '/', '')
  if (!(await show($, path))) $.ui.toast(`No such file: ${path}`)
}

// A changed file on disk, whoever wrote it, redraws the open pane.
const refresh = async ($: EngineInterface): Promise<void> => {
  const now = await read($, doc)
  if (!now.path || !(await $.ui.panes()).some(pane => pane.id === PANE)) return
  const stamp = await stampOf($, now.path)
  if (stamp && stamp !== now.stamp) await update($, doc, d => (d.path === now.path ? { ...d, stamp } : d))
}

export const register: Register = on => {
  // Where each reply's paths led when first drawn, so a later `cd` does not unlink them.
  const known = new Map<string, Map<string, string>>()

  on('session.start', async ($, e, next) => {
    hasGlow = await findGlow($)
    if (!hasGlow) {
      if (e.isInteractive) $.ui.log(OFF)
      return next(e)
    }
    await $.command.register({ name: 'glow', description: 'Read a markdown file in a side pane, rendered by glow', argumentHint: '[path]' })
    $.clock.every(1_500, () => refresh($).catch(() => undefined))
    $.ui.invalidate('ui.render') // replies drawn before the check, as in a resumed session
    return next(e)
  })

  on('command.run', { command: 'glow' }, async ($, e) => {
    const asked = e.args.trim().replace(/^(["'])(.*)\1$/, '$2').replace(/^@/, '')
    const path = asked ? resolve(asked, await $.session.cwd(), await homeOf($)) : (await read($, doc)).path
    if (!path) return { text: 'Usage: /glow <path>' }
    return { text: (await show($, path)) ? `Opened ${path}` : `No such file: ${path}` }
  })

  // A reply that names .md files that exist: the same reply, with those paths a click away.
  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (!hasGlow || e.surface !== 'terminal' || !e.viewport?.isFullscreen || e.props.isSummary || !mayName(e.props.text)) return next(e)
    const id = `${e.requestId}|${e.props.text.length}`
    const hrefs = known.get(id) ?? new Map<string, string>()
    const missing = namesIn(e.props.text).slice(0, 100).filter(raw => !hrefs.has(raw))
    if (missing.length > 0) {
      const [cwd, home] = await Promise.all([$.session.cwd(), homeOf($)])
      await Promise.all(
        missing.map(async raw => {
          const path = resolve(raw, cwd, home)
          if (await stampOf($, path)) hrefs.set(raw, hrefOf(path))
        }),
      )
    }
    if (hrefs.size === 0) return next(e)
    known.set(id, hrefs)
    const { Box, Markdown, Text } = $.ui.resolve(e)
    return (
      <Box flexDirection="row" marginTop={1}>
        <Box minWidth={2}>
          <Text>{e.props.isFirstOfReply ? '●' : ' '}</Text>
        </Box>
        <Box flexDirection="column" flexGrow={1}>
          <Markdown key="reply" text={linkify(e.props.text, hrefs)} pressableLinks={[...new Set(hrefs.values())]} onLinkPress={link => press($, link.href)} />
        </Box>
      </Box>
    )
  })

  // A Read, Write or Edit of a .md file: the engine's own row, and under it a line that opens the file here.
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const file = (e.props.input as { file_path?: unknown } | null)?.file_path
    if (!hasGlow || e.surface !== 'terminal' || !e.viewport?.isFullscreen || typeof file !== 'string' || !isMd(file)) return next(e)
    if (!['Read', 'Write', 'Edit'].includes(e.props.tool) || e.props.isRunning || e.props.isErrored || !(await stampOf($, file))) return next(e)
    const { Box, Markdown } = $.ui.resolve(e)
    const href = hrefOf(file)
    return (
      <Box flexDirection="column">
        {await next(e)}
        <Box paddingLeft={2}>
          <Markdown key="open" dimColor text={`⎿  [open in glow](${href})`} pressableLinks={[href]} onLinkPress={link => press($, link.href)} />
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const now = await read($, doc)
    if (!now.path) return <Text dimColor>Click a .md path in the conversation, or run /glow with a path.</Text>
    const columns = Math.max(20, e.props.bodyColumns)
    const { rows, error } = await draw($, now, columns)
    const home = await homeOf($)
    const name = (home && now.path.startsWith(`${home}/`) ? `~${now.path.slice(home.length)}` : now.path).replace(/[\x00-\x1f\x7f-\x9f]/g, '')

    // Only the rows near the window are drawn; blank boxes stand for the rest, so the scroll range is the file's.
    const { offset, bodyRows } = e.props.scroll
    const from = Math.max(0, Math.min(rows.length, offset - HEADER_ROWS - 2 * bodyRows))
    const to = Math.min(rows.length, offset + 3 * bodyRows)
    const isFull = e.props.placement === 'full'
    const resize = () =>
      $.ui.open({ id: PANE, title: e.props.title, focus: true, closeOnEscape: true, columns: ASK_COLUMNS, ...(isFull ? {} : { placement: 'full' as const }) })

    return (
      <Box flexDirection="column" width={columns}>
        <Box flexDirection="row" gap={2} height={1} marginBottom={1}>
          <Box flexShrink={1}>
            <Text dimColor wrap="truncate-start">
              {name}
            </Text>
          </Box>
          <Button key="full" plain dimColor hotkey="f" label={isFull ? 'side' : 'full'} onPress={resize} />
          <Button key="close" plain dimColor role="dismiss" hotkey="q" label="close" onPress={() => $.ui.close({ id: PANE })} />
        </Box>
        {error !== '' && <Text color="error">{error.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, '')}</Text>}
        {error === '' && rows.length === 0 && <Text dimColor>Empty file.</Text>}
        {from > 0 && <Box height={from} flexShrink={0} />}
        {rows.slice(from, to).map(row => (
          <Box height={1} flexShrink={0}>
            <Text wrap="truncate-end">{row.length === 0 ? ' ' : row.map(run => <Text {...run.style}>{run.text}</Text>)}</Text>
          </Box>
        ))}
        {to < rows.length && <Box height={rows.length - to} flexShrink={0} />}
      </Box>
    )
  })
}
