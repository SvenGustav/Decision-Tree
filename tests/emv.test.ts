import { describe, expect, it } from 'vitest'
import { computeEMV, findInvalidChanceNodes, findRoot, hasCycle, wouldCreateCycle } from '../src/engine/emv'
import { edge, node, oil, starter } from './helpers'

describe('computeEMV', () => {
  it('weighs chance branches and picks the best decision', () => {
    const { emvMap, bestEdges } = computeEMV(starter.nodes, starter.edges)
    expect(emvMap.get('A')).toBeCloseTo(110)
    expect(emvMap.get('B')).toBeCloseTo(99)
    expect(emvMap.get('root')).toBeCloseTo(110)
    expect(bestEdges.get('root')).toBe('root-A')
  })

  it('rolls back nested decisions with costs on the branches', () => {
    const { emvMap, bestEdges } = computeEMV(oil.nodes, oil.edges)
    expect(emvMap.get('afterGood')).toBeCloseTo(90)
    expect(emvMap.get('afterBad')).toBeCloseTo(0)
    expect(emvMap.get('test')).toBeCloseTo(54)
    expect(emvMap.get('drillNow')).toBeCloseTo(104)
    expect(emvMap.get('start')).toBeCloseTo(44)
    expect(bestEdges.get('start')).toBe('start-test')
    expect(bestEdges.get('afterGood')).toBe('afterGood-drillGood')
    expect(bestEdges.get('afterBad')).toBe('afterBad-leaveBad')
  })

  it('takes the smallest loss when every option loses money', () => {
    const nodes = [node('d', 'decision'), node('x', 'terminal', -50), node('y', 'terminal', -30)]
    const { emvMap, bestEdges } = computeEMV(nodes, [edge('d', 'x'), edge('d', 'y')])
    expect(emvMap.get('d')).toBe(-30)
    expect(bestEdges.get('d')).toBe('d-y')
  })

  it('multiplies a payoff on a chance branch by its probability', () => {
    // 0.25×(100 − 20) + 0.75×(−40) = 20 − 30 = −10
    const nodes = [node('c', 'chance'), node('x', 'terminal', 100), node('y', 'terminal', -40)]
    const { emvMap } = computeEMV(nodes, [edge('c', 'x', { p: 0.25, payoff: -20 }), edge('c', 'y', { p: 0.75 })])
    expect(emvMap.get('c')).toBeCloseTo(-10)
  })

  it('marks only what lies on the path from the root as optimal', () => {
    // Y contains a decision of its own. It has a best branch, but nobody gets there.
    const nodes = [
      node('root', 'decision'),
      node('Y', 'decision'),
      node('a', 'terminal', 50),
      node('b', 'terminal', 60),
      node('X', 'terminal', 100),
    ]
    const edges = [edge('root', 'Y'), edge('Y', 'a'), edge('Y', 'b'), edge('root', 'X')]
    const { bestEdges, optimalEdges, optimalNodes } = computeEMV(nodes, edges)
    expect(bestEdges.get('Y')).toBe('Y-b')
    expect([...optimalEdges]).toEqual(['root-X'])
    expect([...optimalNodes].sort()).toEqual(['X', 'root'])
  })

  it('uses probabilities as they are when they do not sum to 1, and reports the node', () => {
    const nodes = [node('c', 'chance'), node('x', 'terminal', 200), node('y', 'terminal', 50)]
    const edges = [edge('c', 'x', { p: 0.4 }), edge('c', 'y', { p: 0.4 })]
    expect(computeEMV(nodes, edges).emvMap.get('c')).toBeCloseTo(100)
    const invalid = findInvalidChanceNodes(nodes, edges)
    expect(invalid.map((i) => i.node.id)).toEqual(['c'])
    expect(invalid[0].sum).toBeCloseTo(0.8)
    expect(findInvalidChanceNodes(starter.nodes, starter.edges)).toEqual([])
  })

  it('accepts three branches of a third each', () => {
    const nodes = [node('c', 'chance'), ...['x', 'y', 'z'].map((id) => node(id, 'terminal', 1))]
    const edges = ['x', 'y', 'z'].map((id) => edge('c', id, { p: 1 / 3 }))
    expect(findInvalidChanceNodes(nodes, edges)).toEqual([])
  })

  it('survives a loop, an empty tree and a branch to a missing node', () => {
    const nodes = [node('r', 'decision'), node('a', 'decision'), node('b', 'decision')]
    expect(() => computeEMV(nodes, [edge('r', 'a'), edge('a', 'b'), edge('b', 'a')])).not.toThrow()
    expect(computeEMV([], []).emvMap.size).toBe(0)
    expect(computeEMV([node('d', 'decision')], [edge('d', 'gone')]).emvMap.get('d')).toBe(0)
  })
})

describe('tree shape', () => {
  it('takes the largest tree as the one to analyse', () => {
    expect(findRoot([node('stray', 'terminal', 5), ...starter.nodes], starter.edges)?.id).toBe('root')
    expect(findRoot([], [])).toBeUndefined()
  })

  it('recognises loops', () => {
    const chain = [edge('a', 'b'), edge('b', 'c')]
    expect(wouldCreateCycle(chain, 'c', 'a')).toBe(true)
    expect(wouldCreateCycle(chain, 'a', 'a')).toBe(true)
    expect(wouldCreateCycle(chain, 'a', 'c')).toBe(false)
    expect(hasCycle(chain)).toBe(false)
    expect(hasCycle([...chain, edge('c', 'a')])).toBe(true)
    expect(hasCycle([...chain, edge('c', 'b')])).toBe(true)
  })
})
