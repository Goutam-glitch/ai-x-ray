import { tokenize } from './tokenizer'
import type { InferenceEngine } from './trace'
import { SAMPLE } from '../fixtures/sampleRun'

/** Runs what can be run without weights. Leaves the rest empty instead of inventing it. */
export const structureEngine: InferenceEngine = {
  async run(question, model) {
    const { tokens, ms } = await tokenize(question)
    return {
      id: crypto.randomUUID(), question, createdAt: Date.now(), model, kind: 'live',
      tokens, tokenizeMs: ms, steps: [], answer: null, explanation: null,
      provenance: {
        input: 'measured', tokens: 'measured', embeddings: 'structure', transformer: 'structure',
        attention: 'structure', prediction: 'none', response: 'none', explain: 'none',
      },
    }
  },
}

export const sampleEngine: InferenceEngine = {
  async run(_question, model) {
    const base = await structureEngine.run(SAMPLE.question, model)
    return {
      ...base, kind: 'sample', steps: SAMPLE.steps, explanation: SAMPLE.explanation,
      answer: SAMPLE.steps.map((s) => s.chosen).join(''),
      provenance: { ...base.provenance, prediction: 'sample', response: 'sample', explain: 'sample' },
    }
  },
}
