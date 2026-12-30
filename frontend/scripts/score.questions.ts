import { expect, it } from 'vitest'
import { exactFact } from '../src/services/facts'
import { solveSum } from '../src/services/sums'
import { lookUp } from '../src/services/wiki'

/** Asks the live sources 40 everyday questions. Run with: npm run score */
const CASES: [string, RegExp][] = [
  ['who is mukesh ambani', /businessman/i], ['What is the capital of Karnataka?', /Bengaluru|Bangalore/], ['What is the capital of France?', /Paris/],
  ['population of India', /1,\d{3},\d{3},\d{3}/], ['how old is virat kohli', /\d\d years old/], ['who is the president of india', /Murmu/],
  ['who is the prime minister of india', /Modi/], ['how tall is mount everest', /8,?84\d/], ['what does resilient mean', /return|recover/i],
  ['weather in Kurnool', /°C/], ['currency of japan', /yen/i], ['when was mahatma gandhi born', /2 October 1869/], ['why is the sky blue', /scatter/i],
  ['how do plants make food', /photosynthe|sunlight/i], ['what is photosynthesis', /light energy|sunlight/i], ['what is python programming language', /programming language/i],
  ['who invented the telephone', /Bell/], ['when did india get independence', /1947/], ['what is gravity', /attract|force/i], ['how does a rainbow form', /refraction/i],
  ['what is the largest planet', /Jupiter/], ['where is charminar', /Hyderabad/], ['who is the ceo of google', /Pichai/], ['what causes earthquakes', /fault|plate|rupture/i],
  ['what is devops', /development/i], ['how many bones are in the human body', /206/], ['who won the 2011 cricket world cup', /India/], ['what is machine learning', /artificial intelligence|data/i],
  ['what is the speed of light', /299[, ]?792/], ['who founded microsoft', /Gates/], ['who discovered penicillin', /Fleming/], ['how many planets are in the solar system', /eight/i],
  ['What is 25 x 16?', /= 400$/], ['20% of 500', /= 100$/], ['capital of andhra pradesh', /Amaravati/], ['who is sachin tendulkar', /cricketer/i],
  ['what is docker', /container/i], ['where is the taj mahal', /Agra/], ['when did world war 2 end', /1945/], ['what is an operating system', /software/i],
]
it('scores the lookups', async () => {
  const real = globalThis.fetch
  globalThis.fetch = (url, init) => real(url, { ...init, headers: { 'User-Agent': 'ai-x-ray-tests (https://github.com/Goutam-glitch/ai-x-ray)' } })
  let right = 0, silent = 0
  const wrong: string[] = []
  for (const [q, ok] of CASES) {
    let a: string | null = solveSum(q)
    try { a ??= (await exactFact(q))?.source.best ?? null; if (!a) { const p = await lookUp(q); a = p?.sure ? p.best : null } } catch (e) { a = `ERROR ${e}` }
    if (!a) silent++; else if (ok.test(a)) right++; else wrong.push(q)
    console.log(`${!a ? 'QUIET' : ok.test(a) ? 'RIGHT' : 'WRONG'} | ${q} | ${(a ?? '').slice(0, 170)}`)
  }
  console.log(`SCORE ${right} right, ${wrong.length} wrong, ${silent} left to the model, of ${CASES.length}`)
  expect(right).toBeGreaterThan(CASES.length * 0.7)
}, 600_000)
