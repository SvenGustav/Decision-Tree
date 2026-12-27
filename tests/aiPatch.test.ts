import { describe, expect, it } from 'vitest'
import { buildNodesEdges, checkChanges, extractPatch, stripPatchBlocks, type AiTreeNode } from '../src/services/aiPatch'
import { computeEMV } from '../src/engine/emv'
import { starter } from './helpers'

const tree: AiTreeNode = {
  label: 'Launch?',
  kind: 'decision',
  children: [
    {
      label: 'Launch', kind: 'chance', edgePayoff: -100, children: [
        { label: 'Hit', kind: 'terminal', edgeProbability: 0.3, payoff: 1000 },
        { label: 'Flop', kind: 'terminal', edgeProbability: 0.7, payoff: -50 },
      ],
    },
    { label: 'Wait', kind: 'terminal', payoff: 0 },
  ],
}

describe('extractPatch', () => {
  const update = '{"action":"update_tree","changes":[{"type":"updateNode","id":"high","label":"Use {braces} and \\"quotes\\"","payoff":5}]}'

  it('finds a fenced block, the last one if there are more', () => {
    const text = '```json\n{"action":"build_tree"}\n```\nOr rather:\n```json\n' + update + '\n```'
    expect(extractPatch(text)?.action).toBe('update_tree')
  })

  it('finds bare JSON of any length, with text before and after it', () => {
    for (let pad = 0; pad < 25; pad++) {
      const text = `Sure. ${update.replace('Use', 'Use' + 'x'.repeat(pad))} Anything else?`
      expect(extractPatch(text)?.changes?.[0].id).toBe('high')
      expect(stripPatchBlocks(text)).toBe('Sure.  Anything else?')
    }
  })

  it('returns null for text without a complete action', () => {
    expect(extractPatch('No change needed.')).toBeNull()
    expect(extractPatch('{"action":"update_tree","changes":[')).toBeNull()
    expect(extractPatch('```json\n{"action":"delete_everything"}\n```')).toBeNull()
  })

  it('hides an action that is still being written', () => {
    expect(stripPatchBlocks('Here it is: ```json\n{"action":"build_tree","tree":{')).toBe('Here it is:')
  })
})

describe('buildNodesEdges', () => {
  it('builds a tree that the engine can solve', () => {
    const { nodes, edges } = buildNodesEdges(tree)
    expect(new Set(nodes.map((n) => n.id)).size).toBe(5)
    expect(new Set(edges.map((e) => e.id)).size).toBe(4)
    // 0.3×1000 + 0.7×(−50) − 100 = 165
    expect(computeEMV(nodes, edges).emvMap.get(nodes[0].id)).toBeCloseTo(165)
  })

  it('accepts numbers written as text and refuses what cannot be used', () => {
    const withHit = (hit: object) => ({
      label: 'c', kind: 'chance', children: [{ label: 'Hit', kind: 'terminal', ...hit }],
    }) as AiTreeNode
    expect(buildNodesEdges(withHit({ edgeProbability: '0.3' })).edges[0].data!.probability).toBe(0.3)
    expect(() => buildNodesEdges(withHit({ edgeProbability: 30 }))).toThrow('between 0 and 1')
    expect(() => buildNodesEdges(withHit({ payoff: 'a lot' }))).toThrow('not a number')
    expect(() => buildNodesEdges(withHit({ kind: 'event' }))).toThrow('not decision, chance or terminal')
    expect(() => buildNodesEdges(withHit({ children: [{ label: 'x', kind: 'terminal' }] }))).toThrow('has branches')
  })
})

describe('checkChanges', () => {
  it('passes on good changes and explains the others', () => {
    const { valid, problems } = checkChanges(
      [
        { type: 'updateNode', id: 'high', payoff: 300 },
        { type: 'updateEdge', id: 'A-high', probability: 0.5, kind: 'x' } as never,
        { type: 'updateEdge', id: 'nope', probability: 0.5 },
        { type: 'updateEdge', id: 'A-low', probability: 50 },
      ],
      starter.nodes,
      starter.edges,
    )
    expect(valid).toEqual([
      { type: 'updateNode', id: 'high', payoff: 300 },
      { type: 'updateEdge', id: 'A-high', probability: 0.5 },
    ])
    expect(problems).toHaveLength(2)
  })
})
