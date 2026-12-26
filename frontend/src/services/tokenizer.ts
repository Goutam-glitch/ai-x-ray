import type { Token } from './trace'

/** GPT-2's byte-pair encoding (r50k_base). Its merge table loads on first use only. */
export async function tokenize(text: string): Promise<{ tokens: Token[]; ms: number }> {
  const bpe = await import('gpt-tokenizer/encoding/r50k_base')
  const t0 = performance.now()
  // Typed text is always data, so strings such as <|endoftext|> are split like any other text.
  const ids = bpe.encode(text, { disallowedSpecial: new Set() })
  const ms = performance.now() - t0
  let consumed: number[] = []
  let start = 0
  const tokens = ids.map((id) => {
    consumed = [...consumed, id]
    // Decoding the growing prefix keeps offsets right when one character spans several tokens.
    const prefix = bpe.decode(consumed).replace(/\uFFFD+$/, '')
    const end = Math.max(start, prefix.length)
    const token = { id, text: bpe.decode([id]), start, end }
    start = end
    return token
  })
  return { tokens, ms }
}
