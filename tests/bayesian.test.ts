import { describe, expect, it } from 'vitest'
import {
  bayesianSwap,
  evidenceProbability,
  forgetPriors,
  getBayesianState,
  normalizeProbabilities,
  restorePriors,
} from '../src/engine/bayesian'
import { edge, node } from './helpers'

// A disease that 1% have. The test is positive for 90% of the ill and for 5% of the healthy.
// P(positive) = 0.9×0.01 + 0.05×0.99 = 0.0585, so P(ill | positive) = 0.009 / 0.0585 = 15.38%
const nodes = [node('c', 'chance'), node('ill', 'terminal'), node('well', 'terminal'), node('other', 'chance')]
const edges = [edge('c', 'ill', { p: 0.01 }), edge('c', 'well', { p: 0.99 }), edge('other', 'well', { p: 1 })]
const positive = { 'c-ill': 0.9, 'c-well': 0.05 }
const probabilities = (list: typeof edges) => list.map((e) => e.data!.probability)

describe('Bayesian update', () => {
  it('computes the posterior and leaves other nodes alone', () => {
    expect(evidenceProbability('c', edges, positive)).toBeCloseTo(0.0585)
    const updated = bayesianSwap('c', edges, positive)
    expect(updated[0].data!.probability).toBeCloseTo(0.009 / 0.0585)
    expect(updated[1].data!.probability).toBeCloseTo(0.0495 / 0.0585)
    expect(updated[2]).toBe(edges[2])
  })

  it('starts from the priors again when the likelihoods are corrected', () => {
    const once = bayesianSwap('c', edges, { 'c-ill': 0.5, 'c-well': 0.1 })
    const twice = bayesianSwap('c', once, positive)
    expect(twice[0].data!.probability).toBeCloseTo(0.009 / 0.0585)
    const state = getBayesianState('c', nodes, twice)!
    expect(state.evidenceProbability).toBeCloseTo(0.0585)
    expect(state.branches[0]).toMatchObject({ prior: 0.01, likelihood: 0.9 })
  })

  it('can be undone, also after a trip through a file', () => {
    const updated = JSON.parse(JSON.stringify(bayesianSwap('c', edges, positive)))
    const restored = restorePriors('c', updated)
    expect(probabilities(restored)).toEqual([0.01, 0.99, 1])
    expect(restored[0].data!.priorProbability).toBeUndefined()
  })

  it('takes a probability typed in afterwards as the new prior', () => {
    const typed = forgetPriors('c', bayesianSwap('c', edges, positive)).map((e) =>
      e.id === 'c-ill' ? { ...e, data: { ...e.data, probability: 0.5 } } : e,
    )
    expect(evidenceProbability('c', typed, { 'c-ill': 1 })).toBeCloseTo(0.5)
  })

  it('changes nothing when the evidence is impossible', () => {
    expect(bayesianSwap('c', edges, { 'c-ill': 0, 'c-well': 0 })).toBe(edges)
    const certain = [edge('c', 'ill', { p: 0 }), edge('c', 'well', { p: 1 })]
    expect(bayesianSwap('c', certain, { 'c-ill': 1, 'c-well': 0 })).toBe(certain)
  })
})

describe('normalizeProbabilities', () => {
  it('scales to 1 and keeps the proportions', () => {
    const list = [edge('c', 'ill', { p: 0.6 }), edge('c', 'well', { p: 0.9 })]
    const [ill, well] = probabilities(normalizeProbabilities('c', list))
    expect(ill).toBeCloseTo(0.4)
    expect(well).toBeCloseTo(0.6)
  })

  it('does not divide by zero', () => {
    const list = [edge('c', 'ill', { p: 0 }), edge('c', 'well', { p: 0 })]
    expect(normalizeProbabilities('c', list)).toBe(list)
  })
})
