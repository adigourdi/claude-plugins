import { describe, expect, test } from 'claude-code/testing'

import { applySgr, color256, parse } from './ansi'
import { GLOW } from './glow.fixture'
import { linkify, namesIn, resolve } from './links'

const textOf = (rows: ReturnType<typeof parse>) => rows.map(row => row.map(run => run.text).join(''))

describe('ansi', () => {
  test('reads glow output: no escapes left, styles kept', () => {
    const rows = parse(GLOW, 40)
    const text = textOf(rows)
    expect(text.join('\n').includes('\x1b')).toBe(false)
    expect(text[0]!.trim()).toBe('Title')
    expect(text.some(line => line.includes('Some bold,'))).toBe(true)
    expect(text.some(line => line.includes('const x = 1'))).toBe(true)
    const runs = rows.flat()
    expect(runs.find(run => run.text === 'bold')?.style.bold).toBe(true)
    expect(runs.find(run => run.text.includes('Title'))?.style.backgroundColor).toBe('#5f5fff')
  })
  test('colors', () => {
    expect(color256(63)).toBe('#5f5fff')
    expect(color256(252)).toBe('#d0d0d0')
    expect(applySgr({}, '38;2;4;181;117;1')).toEqual({ color: '#04b575', bold: true })
    expect(applySgr({ color: '#fff', bold: true }, '')).toEqual({})
  })
  test('a line wider than the pane continues, nothing lost', () => {
    expect(textOf(parse('abcdefghij', 4))).toEqual(['abcd', 'efgh', 'ij'])
    expect(textOf(parse('日本語', 4))).toEqual(['日本', '語'])
  })
})

describe('links', () => {
  const at = (raw: string) => `file://${resolve(raw, '/w', '/h')}`
  const link = (text: string) => linkify(text, new Map(namesIn(text).map(raw => [raw, at(raw)])))
  test('backticked, bare, linked and home paths', () => {
    expect(link('see `docs/a.md`.')).toBe('see [`docs/a.md`](file:///w/docs/a.md).')
    expect(link('see docs/a.md, ok')).toBe('see [docs/a.md](file:///w/docs/a.md), ok')
    expect(link('see [notes](../b.md#x)')).toBe('see [notes](file:///b.md)')
    expect(link('~/c.md:12')).toBe('[~/c.md:12](file:///h/c.md)')
  })
  test('leaves web links, other files, images and fences alone', () => {
    for (const text of ['https://x.y/a.md', '[a](https://x.y/a.md)', '`a.ts`', '![a](a.md)', '```\na.md\n```', 'glow -p']) expect(link(text)).toBe(text)
  })
})
