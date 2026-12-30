/** Works out plain arithmetic exactly, because small models guess at it. Returns null for anything else. */
export function solveSum(question: string): string | null {
  const text = question.toLowerCase().replace(/^\s*(what('?s| is)|calculate|solve|how much is|find)\b/, '').replace(/[?=]+\s*$/, '').trim()
  if (/^(9|26)\s*\/\s*11$|^24\s*\/\s*7$/.test(text)) return null
  const sum = text.replace(/\bplus\b/g, '+').replace(/\bminus\b/g, '-').replace(/\b(times|multiplied by|into)\b|×|(?<=\d\s*)x(?=\s*\d)/g, '*').replace(/\bdivided by\b|÷/g, '/')
    .replace(/(\d+(?:\.\d+)?)\s*(%|percent)\s*of\b/g, '$1/100*').replace(/(?<=\d),(?=\d{2,3})/g, '')
  if (!/^[\d\s.+\-*/()^]+$/.test(sum) || !/\d\s*[+\-*/^]+\s*[\d(-]/.test(sum)) return null
  const tokens = sum.match(/\d+(?:\.\d+)?|[+\-*/()^]/g) ?? []
  let i = 0
  const atom = (): number => {
    const t = tokens[i++]
    if (t === '-') return -atom()
    if (t === '(') { const v = add(); if (tokens[i++] !== ')') throw new Error(); return v }
    if (t === undefined || Number.isNaN(Number(t))) throw new Error()
    return Number(t)
  }
  const power = (): number => { const b = atom(); if (tokens[i] !== '^') return b; i++; return b ** power() }
  const mul = (): number => { let v = power(); while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * power() : v / power(); return v }
  const add = (): number => { let v = mul(); while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + mul() : v - mul(); return v }
  try {
    const v = add()
    if (i !== tokens.length || !Number.isFinite(v)) return null
    return `${text} = ${Number(v.toPrecision(12))}`
  } catch { return null }
}
