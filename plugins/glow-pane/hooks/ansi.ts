// glow's output (SGR colors, OSC 8 links) as rows of styled runs, each row at most `width` cells.

export type Style = {
  color?: string
  backgroundColor?: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strikethrough?: boolean
  inverse?: boolean
  dimColor?: boolean
}
export type Run = { text: string; style: Style }
export type Row = Run[]

const BASE16 = [
  '#000000', '#cd3131', '#0dbc79', '#e5e510', '#2472c8', '#bc3fbc', '#11a8cd', '#e5e5e5',
  '#666666', '#f14c4c', '#23d18b', '#f5f543', '#3b8eea', '#d670d6', '#29b8db', '#ffffff',
]
const hex = (...rgb: number[]): string => `#${rgb.map(n => n.toString(16).padStart(2, '0')).join('')}`

export const color256 = (n: number): string => {
  if (n < 16) return BASE16[n] ?? '#ffffff'
  if (n >= 232) return hex(8 + (n - 232) * 10, 8 + (n - 232) * 10, 8 + (n - 232) * 10)
  const level = (v: number) => (v === 0 ? 0 : 55 + v * 40)
  const c = n - 16
  return hex(level(Math.floor(c / 36)), level(Math.floor(c / 6) % 6), level(c % 6))
}

export const applySgr = (style: Style, params: string): Style => {
  const codes = params.split(/[;:]/).map(Number)
  let s: Style = { ...style }
  for (let i = 0; i < codes.length; i++) {
    const c = codes[i] ?? 0
    if (c === 0) s = {}
    else if (c === 1) s.bold = true
    else if (c === 2) s.dimColor = true
    else if (c === 3) s.italic = true
    else if (c === 4) s.underline = true
    else if (c === 7) s.inverse = true
    else if (c === 9) s.strikethrough = true
    else if (c === 22) { delete s.bold; delete s.dimColor }
    else if (c === 23) delete s.italic
    else if (c === 24) delete s.underline
    else if (c === 27) delete s.inverse
    else if (c === 29) delete s.strikethrough
    else if (c === 39) delete s.color
    else if (c === 49) delete s.backgroundColor
    else if (c >= 30 && c <= 37) s.color = color256(c - 30)
    else if (c >= 90 && c <= 97) s.color = color256(c - 82)
    else if (c >= 40 && c <= 47) s.backgroundColor = color256(c - 40)
    else if (c >= 100 && c <= 107) s.backgroundColor = color256(c - 92)
    else if (c === 38 || c === 48) {
      const isRgb = codes[i + 1] === 2
      const value = isRgb ? hex(codes[i + 2] ?? 0, codes[i + 3] ?? 0, codes[i + 4] ?? 0) : color256(codes[i + 2] ?? 0)
      s[c === 38 ? 'color' : 'backgroundColor'] = value
      i += isRgb ? 4 : 2
    }
  }
  return s
}

const ZERO = /^[\p{M}\u200b-\u200d\ufe0e\ufe0f]/u
const WIDE = /^(?:\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\u303e\u3041-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|[\u{20000}-\u{3fffd}])/u
const cells = (g: string): number => (ZERO.test(g) ? 0 : WIDE.test(g) || g.includes('\ufe0f') ? 2 : 1)
const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })

const TOKEN = /\x1b\[([0-9;:]*)m|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;:?]*[ -/]*[@-~]|\x1b./g
const same = (a: Style, b: Style): boolean => JSON.stringify(a) === JSON.stringify(b)

const trimEnd = (row: Row): Row => {
  const out = [...row]
  while (out.length > 0) {
    const last = out[out.length - 1]!
    if (last.style.backgroundColor || last.style.inverse) break
    const text = last.text.replace(/ +$/, '')
    if (text) {
      out[out.length - 1] = { ...last, text }
      break
    }
    out.pop()
  }
  return out
}

export const parse = (output: string, width: number): Row[] => {
  const rows: Row[] = []
  let style: Style = {}
  for (const line of output.replace(/\r/g, '').replace(/\n+$/, '').split('\n')) {
    let runs: Row = []
    const add = (text: string) => {
      const clean = text.replace(/\t/g, '    ').replace(/[\x00-\x1f\x7f-\x9f]/g, '')
      if (!clean) return
      const last = runs[runs.length - 1]
      if (last && same(last.style, style)) last.text += clean
      else runs.push({ text: clean, style })
    }
    let at = 0
    for (const m of line.matchAll(TOKEN)) {
      add(line.slice(at, m.index))
      if (m[1] !== undefined) style = applySgr(style, m[1])
      at = m.index + m[0].length
    }
    add(line.slice(at))
    runs = trimEnd(runs)

    // A line wider than the pane (a long code line) goes on in the next row: nothing is cut off.
    let row: Row = []
    let used = 0
    for (const run of runs) {
      let text = ''
      for (const { segment } of graphemes.segment(run.text)) {
        const w = cells(segment)
        if (used + w > width && used > 0) {
          if (text) row.push({ text, style: run.style })
          rows.push(row)
          row = []
          text = ''
          used = 0
        }
        text += segment
        used += w
      }
      if (text) row.push({ text, style: run.style })
    }
    rows.push(row)
  }
  while (rows.length > 0 && rows[0]!.length === 0) rows.shift()
  return rows
}
