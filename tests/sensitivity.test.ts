import { describe, expect, it } from 'vitest'
import {
  applyValues,
  buildRiskProfile,
  computeSensitivityPath,
  enumeratePaths,
  getSensitivityVariables,
  runOneWaySensitivity,
  runTwoWaySensitivity,
  tornadoAnalysis,
} from '../src/engine/sensitivity'
import type { TreeEdge, TreeNode } from '../src/types/tree'
import { edge, node, oil, starter } from './helpers'

function variable(tree: { nodes: TreeNode[]; edges: TreeEdge[] }, id: string) {
  const found = getSensitivityVariables(tree.nodes, tree.edges).find((v) => v.id === id)
  if (!found) throw new Error(`No variable ${id}`)
  return found
}

/** 0.5×100 + 0.3×0 + 0.2×(−50) = 40 */
const three = {
  nodes: [node('c', 'chance'), node('x', 'terminal', 100), node('y', 'terminal', 0), node('z', 'terminal', -50)],
  edges: [edge('c', 'x', { p: 0.5 }), edge('c', 'y', { p: 0.3 }), edge('c', 'z', { p: 0.2 })],
}

describe('risk profile', () => {
  it('follows the optimal strategy to every outcome', () => {
    // Test good, oil: −10−70+200 = 120 at 0.6×0.8. Test good, dry: −80 at 0.6×0.2. Test bad, leave: −10 at 0.4.
    const profile = buildRiskProfile(enumeratePaths(oil.nodes, oil.edges))!
    expect(profile.outcomes.map((o) => o.payoff)).toEqual([-80, -10, 120])
    ;[0.12, 0.4, 0.48].forEach((p, i) => expect(profile.outcomes[i].probability).toBeCloseTo(p))
    ;[0.12, 0.52, 1].forEach((p, i) => expect(profile.outcomes[i].cumulative).toBeCloseTo(p))
    expect(profile.expectedValue).toBeCloseTo(44)
    expect(profile.minPayoff).toBe(-80)
    expect(profile.maxPayoff).toBe(120)
  })

  it('ignores nodes that are not connected to the tree', () => {
    const profile = buildRiskProfile(enumeratePaths([node('stray', 'terminal', 999), ...starter.nodes], starter.edges))!
    expect(profile.totalProbability).toBeCloseTo(1)
    expect(profile.maxPayoff).toBe(200)
  })

  it('merges equal payoffs and leaves out what cannot happen', () => {
    const nodes = [node('c', 'chance'), ...[10, 10, 500].map((payoff, i) => node(`t${i}`, 'terminal', payoff))]
    const edges = [edge('c', 't0', { p: 0.3 }), edge('c', 't1', { p: 0.7 }), edge('c', 't2', { p: 0 })]
    const profile = buildRiskProfile(enumeratePaths(nodes, edges))!
    expect(profile.outcomes).toHaveLength(1)
    expect(profile.maxPayoff).toBe(10)
    expect(buildRiskProfile([])).toBeNull()
  })

  it('reports a total below 1 when the probabilities are incomplete', () => {
    const edges = [edge('c', 'x', { p: 0.5 }), edge('c', 'y', { p: 0.3 }), edge('c', 'z', { p: 0.1 })]
    expect(buildRiskProfile(enumeratePaths(three.nodes, edges))!.totalProbability).toBeCloseTo(0.9)
  })
})

describe('changing a probability', () => {
  it('lets the other branches share the rest in proportion', () => {
    // x 0.5 → 0.7 leaves 0.3, split 3:2 into 0.18 and 0.12: 70 + 0 − 6 = 64
    const tree = applyValues(three.nodes, three.edges, [{ variable: variable(three, 'prob-c-x'), value: 0.7 }])!
    ;[0.7, 0.18, 0.12].forEach((p, i) => expect(tree.edges[i].data!.probability).toBeCloseTo(p))
    const { highEmv } = runOneWaySensitivity(three.nodes, three.edges, variable(three, 'prob-c-x'), 0.2)
    expect(highEmv).toBeCloseTo(64)
  })

  it('splits evenly when the other branches are all at zero', () => {
    const edges = [edge('c', 'x', { p: 1 }), edge('c', 'y', { p: 0 }), edge('c', 'z', { p: 0 })]
    const sure = { nodes: three.nodes, edges }
    const tree = applyValues(sure.nodes, edges, [{ variable: variable(sure, 'prob-c-x'), value: 0.6 }])!
    ;[0.6, 0.2, 0.2].forEach((p, i) => expect(tree.edges[i].data!.probability).toBeCloseTo(p))
  })

  it('refuses two probabilities of one node that cannot both be true', () => {
    const x = variable(three, 'prob-c-x')
    const y = variable(three, 'prob-c-y')
    expect(applyValues(three.nodes, three.edges, [{ variable: x, value: 0.7 }, { variable: y, value: 0.7 }])).toBeNull()
    expect(applyValues(three.nodes, three.edges, [{ variable: x, value: 0.7 }, { variable: y, value: 0.3 }])).not.toBeNull()
  })

  it('never goes above the total of an incomplete node', () => {
    const incomplete = { nodes: starter.nodes, edges: starter.edges.map((e) => (e.id === 'A-high' ? edge('A', 'high', { p: 0.2 }) : e)) }
    const { lowValue, highValue } = runOneWaySensitivity(incomplete.nodes, incomplete.edges, variable(incomplete, 'prob-A-low'), 0.5)
    expect(lowValue).toBeCloseTo(0.1)
    expect(highValue).toBeCloseTo(0.8)
  })

  it('does not offer the probability of an only branch', () => {
    const nodes = [node('c', 'chance'), node('x', 'terminal', 5)]
    expect(getSensitivityVariables(nodes, [edge('c', 'x', { p: 1 })]).map((v) => v.id)).toEqual(['terminal-x'])
  })
})

describe('one-way sensitivity', () => {
  it('moves the whole chance node, not only the selected branch', () => {
    // At 0.6: 0.6×200 + 0.4×50 = 140. At 0.2 option A is worth 80, so option B takes over at 99.
    const result = runOneWaySensitivity(starter.nodes, starter.edges, variable(starter, 'prob-A-high'), 0.2)
    expect(result.lowValue).toBeCloseTo(0.2)
    expect(result.highValue).toBeCloseTo(0.6)
    expect(result.lowEmv).toBeCloseTo(99)
    expect(result.highEmv).toBeCloseTo(140)
    expect(result.impact).toBeCloseTo(41)
    expect(result.percentChange).toBeCloseTo((41 / 110) * 100)
  })

  it('keeps low below high for a negative payoff', () => {
    // 0.5×100 + 0.5×(−40) = 30. At −60 it is 20, at −20 it is 40.
    const nodes = [node('c', 'chance'), node('x', 'terminal', 100), node('y', 'terminal', -40)]
    const tree = { nodes, edges: [edge('c', 'x', { p: 0.5 }), edge('c', 'y', { p: 0.5 })] }
    const result = runOneWaySensitivity(tree.nodes, tree.edges, variable(tree, 'terminal-y'), 0.5)
    expect([result.lowValue, result.highValue]).toEqual([-60, -20])
    expect(result.lowEmv).toBeCloseTo(20)
    expect(result.highEmv).toBeCloseTo(40)
  })

  it('works on a cost along a branch', () => {
    // The test costs 10. At 15 the plan is worth 39, at 5 it is worth 49.
    const result = runOneWaySensitivity(oil.nodes, oil.edges, variable(oil, 'payoff-start-test'), 0.5)
    expect([result.lowValue, result.highValue]).toEqual([-15, -5])
    expect(result.lowEmv).toBeCloseTo(39)
    expect(result.highEmv).toBeCloseTo(49)
  })
})

describe('decision flips', () => {
  it('finds the exact break-even point', () => {
    // A = 200p + 50(1−p) equals B = 99 at p = 49/150
    const { points, flipPoints } = computeSensitivityPath(
      starter.nodes, starter.edges, variable(starter, 'prob-A-high'), 0.1, 0.7, 7,
    )
    expect(flipPoints).toHaveLength(1)
    expect(flipPoints[0].value).toBeCloseTo(49 / 150, 8)
    expect(flipPoints[0]).toMatchObject({ fromEdgeId: 'root-B', toEdgeId: 'root-A' })
    expect(points[0].emv).toBeCloseTo(99)
    expect(points.at(-1)!.emv).toBeCloseTo(155)
    expect(points.map((p) => p.value)).toEqual([...points.map((p) => p.value)].sort((a, b) => a - b))
  })

  it('finds two flips that fall inside a single step', () => {
    // Two chance nodes share one terminal of value v. steady = 40, half = 0.5v + 20, most = 0.9v.
    // half passes steady at v = 40, and most passes half at v = 50.
    const nodes = [
      node('d', 'decision'), node('steady', 'terminal', 40), node('half', 'chance'), node('most', 'chance'),
      node('v', 'terminal', 60), node('k', 'terminal', 40), node('zero', 'terminal', 0),
    ]
    const edges = [
      edge('d', 'steady'), edge('d', 'half'), edge('d', 'most'),
      edge('half', 'v', { p: 0.5 }), edge('half', 'k', { p: 0.5 }),
      edge('most', 'v', { p: 0.9 }), edge('most', 'zero', { p: 0.1 }),
    ]
    const { flipPoints } = computeSensitivityPath(nodes, edges, variable({ nodes, edges }, 'terminal-v'), 0, 100, 1)
    expect(flipPoints.map((f) => f.toEdgeId)).toEqual(['d-half', 'd-most'])
    expect(flipPoints[0].value).toBeCloseTo(40)
    expect(flipPoints[1].value).toBeCloseTo(50)
  })

  it('reports a flip in a nested decision', () => {
    // After a bad test: drilling is worth 200p − 70, leaving 0. It flips at p = 0.35.
    const { flipPoints } = computeSensitivityPath(
      oil.nodes, oil.edges, variable(oil, 'prob-drillBad-oilBad'), 0, 0.5,
    )
    expect(flipPoints).toHaveLength(1)
    expect(flipPoints[0].value).toBeCloseTo(0.35)
    expect(flipPoints[0].toEdgeId).toBe('afterBad-drillBad')
  })
})

describe('two-way sensitivity', () => {
  it('gives the EMV for each pair of values, rows for the second variable', () => {
    const high = variable(starter, 'terminal-high')
    const low = variable(starter, 'terminal-low')
    const { grid, xValues, yValues } = runTwoWaySensitivity(starter.nodes, starter.edges, high, low, 0.5, 3)
    expect(xValues).toEqual([100, 200, 300])
    expect(yValues).toEqual([25, 50, 75])
    expect(grid[0][0]).toBeCloseTo(99) // A = 40 + 15 = 55, so B
    expect(grid[0][2]).toBeCloseTo(135) // 0.4×300 + 0.6×25
    expect(grid[2][0]).toBeCloseTo(99) // 0.4×100 + 0.6×75 = 85, so B
    expect(grid[1][1]).toBeCloseTo(110)
  })

  it('applies the range to probabilities and leaves impossible pairs empty', () => {
    const { grid, xValues } = runTwoWaySensitivity(
      starter.nodes, starter.edges, variable(starter, 'prob-A-high'), variable(starter, 'prob-A-low'), 0.2, 3,
    )
    ;[0.2, 0.4, 0.6].forEach((p, i) => expect(xValues[i]).toBeCloseTo(p))
    expect(grid[0][0]).toBeNull() // 0.2 + 0.4 is not 1
    expect(grid[1][1]).toBeCloseTo(110)
    expect(grid[0][2]).toBeCloseTo(140) // 0.6 + 0.4
  })
})

describe('tornado', () => {
  it('ranks the variables by their effect at ±20', () => {
    const entries = tornadoAnalysis(starter.nodes, starter.edges)
    const byLabel = Object.fromEntries(entries.map((e) => [e.label, e]))
    // P(high) and P(low) are the same trade-off seen from either side
    expect(byLabel['P(A → high)']).toMatchObject({ low: expect.closeTo(99), high: expect.closeTo(140) })
    expect(byLabel['P(A → low)']).toMatchObject({ low: expect.closeTo(99), high: expect.closeTo(140) })
    // 200 ± 40: 0.4×240 + 30 = 126, and at 160 option A is worth 94, so B at 99
    expect(byLabel['Payoff(high)']).toMatchObject({ low: expect.closeTo(99), high: expect.closeTo(126) })
    // B at good = 180 is worth 0.7×180 − 6 = 120
    expect(byLabel['Payoff(good)']).toMatchObject({ low: expect.closeTo(110), high: expect.closeTo(120) })
    // The bad outcome of B never matters
    expect(byLabel['Payoff(bad)']).toBeUndefined()
    const ranges = entries.map((e) => e.range)
    expect(ranges).toEqual([...ranges].sort((a, b) => b - a))
  })
})
