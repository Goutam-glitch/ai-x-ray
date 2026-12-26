import type { Explanation, Step } from '../services/trace'

/**
 * HAND-WRITTEN DEMONSTRATION DATA. No model produced any of this.
 * It exists so stages 06 to 08 can be designed and tested before Phase 3 adds weights.
 * It is reachable only through sampleEngine and is labelled "Sample" wherever it appears.
 */
const s = (chosen: string, p: number, ...rest: [string, number][]): Step => ({
  chosen, candidates: [{ text: chosen, p }, ...rest.map(([text, q]) => ({ text, p: q }))],
})

export const SAMPLE: { question: string; steps: Step[]; explanation: Explanation } = {
  question: 'Why is the sky blue?',
  steps: [
    s('Air', 0.31, ['The', 0.28], ['Because', 0.14], ['Sun', 0.08]),
    s(' scatters', 0.42, [' molecules', 0.3], [' in', 0.09], [' is', 0.04]),
    s(' blue', 0.38, [' short', 0.27], [' sunlight', 0.17], [' light', 0.07]),
    s(' light', 0.86, [' and', 0.05], [' wavelengths', 0.04], [' more', 0.01]),
    s(' more', 0.55, [' far', 0.16], [' in', 0.11], [' much', 0.06]),
    s(' than', 0.61, [' strongly', 0.24], [' easily', 0.06], [' effectively', 0.03]),
    s(' red', 0.72, [' other', 0.15], [' longer', 0.06], [' any', 0.02]),
    s(' light', 0.48, ['.', 0.33], [',', 0.08], [' or', 0.03]),
    s('.', 0.81, [',', 0.11], [' because', 0.03], [' does', 0.01]),
  ],
  explanation: {
    concepts: [
      { term: 'Rayleigh scattering', note: 'Molecules much smaller than the wavelength scatter short wavelengths most.' },
      { term: 'Wavelength', note: 'Blue light has a shorter wavelength than red light.' },
    ],
    fromInput: ['"sky" sets the subject', '"blue" sets the property to explain', '"Why" asks for a cause'],
    assumptions: ['The question is about the daytime sky on Earth.'],
    unsupported: ['The answer does not say why the sky looks blue rather than violet.'],
  },
}
