import { describe, expect, it } from 'vitest'
import { parseSnapshot } from '../src/utils/snapshot'
import { edge, node, oil, starter } from './helpers'

describe('parseSnapshot', () => {
  it('keeps a saved tree as it was', () => {
    const saved = JSON.parse(JSON.stringify(oil))
    expect(JSON.parse(JSON.stringify(parseSnapshot(saved)))).toEqual(saved)
  })

  it('drops the second node with the same id, and branches to nowhere', () => {
    const { nodes, edges } = parseSnapshot({
      nodes: [...starter.nodes, node('A', 'terminal', 1)],
      edges: [...starter.edges, edge('A', 'gone')],
    })
    expect(nodes).toHaveLength(starter.nodes.length)
    expect(nodes.find((n) => n.id === 'A')!.data.kind).toBe('chance')
    expect(edges).toHaveLength(starter.edges.length)
  })

  it.each([
    ['not an object', null, 'missing nodes or edges'],
    ['no edges', { nodes: [] }, 'missing nodes or edges'],
    ['a node without data', { nodes: [{ id: 'x' }], edges: [] }, 'no id or no data'],
    ['an unknown kind', { nodes: [{ id: 'x', data: { kind: 'toString' } }], edges: [] }, 'not a decision'],
    ['text as payoff', { nodes: [{ id: 'x', data: { kind: 'terminal', payoff: '5' } }], edges: [] }, 'not a number'],
    ['a probability of 40', { nodes: starter.nodes, edges: [edge('A', 'high', { p: 40 })] }, 'between 0 and 1'],
    ['a loop', { nodes: starter.nodes, edges: [edge('A', 'B'), edge('B', 'A')] }, 'loop'],
  ])('refuses %s', (_name, data, message) => {
    expect(() => parseSnapshot(data)).toThrow(message)
  })
})
