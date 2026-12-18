// Finds .md paths in a reply and turns those `href` answers for into links.

export const isMd = (path: string): boolean => /\.(?:md|markdown|mdx)$/i.test(path)
export const mayName = (text: string): boolean => /\.(?:md|markdown|mdx)\b/i.test(text)

export const resolve = (raw: string, cwd: string, home: string): string => {
  let p = raw.trim().replace(/^file:\/\//i, '').replace(/#.*$/, '').replace(/:\d+(?:[:-]\d+)?$/, '')
  if (/%[0-9a-f]{2}/i.test(p)) {
    try {
      p = decodeURIComponent(p)
    } catch {
      // a literal % in the name
    }
  }
  if (p === '~' || p.startsWith('~/')) p = home + p.slice(1)
  else if (!p.startsWith('/')) p = `${cwd}/${p}`
  const out: string[] = []
  for (const part of p.split('/')) {
    if (part === '..') out.pop()
    else if (part !== '' && part !== '.') out.push(part)
  }
  return `/${out.join('/')}`
}

export const hrefOf = (path: string): string =>
  `file://${encodeURI(path).replace(/[#?()]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`

// inline code | markdown link or image | URL | bare path
const TOKEN =
  /(`+)([^`\n]+?)\1(?!`)|(!?)\[([^\]\n]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"\n]*")?\)|[a-z][a-z0-9+.-]*:\/\/[^\s<>)\]]+|(?<![\p{L}\p{N}_/.~@+-])((?:~\/|\.{1,2}\/|\/)?(?:[\p{L}\p{N}_.@+-]+\/)*[\p{L}\p{N}_.@+-]+\.(?:md|markdown|mdx)(?::\d+)?)(?![\p{L}\p{N}_/])/giu

type Visit = (raw: string) => string | null

const rewrite = (text: string, href: Visit): string => {
  let fence = ''
  return text
    .split('\n')
    .map(line => {
      const mark = /^\s*(?:>\s*)*(`{3,}|~{3,})/.exec(line)?.[1] ?? ''
      if (fence) {
        if (mark.startsWith(fence)) fence = ''
        return line
      }
      if (mark) {
        fence = mark
        return line
      }
      return line.replace(TOKEN, (all: string, _ticks, code, bang, label, target, bare) => {
        const raw: string | undefined = code ?? (bang ? undefined : target) ?? bare
        if (raw === undefined || (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^file:/i.test(raw))) return all
        if (!isMd(raw.trim().replace(/#.*$/, '').replace(/:\d+(?:[:-]\d+)?$/, ''))) return all
        const to = href(raw)
        return to ? `[${target !== undefined ? label : all}](${to})` : all
      })
    })
    .join('\n')
}

export const namesIn = (text: string): string[] => {
  const found = new Set<string>()
  rewrite(text, raw => {
    found.add(raw)
    return null
  })
  return [...found]
}

export const linkify = (text: string, hrefs: ReadonlyMap<string, string>): string => rewrite(text, raw => hrefs.get(raw) ?? null)
