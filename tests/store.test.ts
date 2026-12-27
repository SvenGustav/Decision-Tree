// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const KEY = 'risktree_snapshot'

/** The store reads localStorage when it is loaded, so every test loads a fresh copy: a page reload. */
async function loadStore() {
  vi.resetModules()
  return (await import('../src/store/treeStore')).useTreeStore
}

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})

describe('tree store', () => {
  it('recalculates when React Flow removes something with the Delete key', async () => {
    const store = await loadStore()
    const emv = (id: string) => store.getState().nodes.find((n) => n.id === id)?.data.emv
    expect(emv('d1')).toBeCloseTo(110)
    store.getState().setSelectedNode('t1')
    store.getState().onEdgesChange([{ type: 'remove', id: 'e-c1-t1' }])
    store.getState().onNodesChange([{ type: 'remove', id: 't1' }])
    expect(emv('c1')).toBeCloseTo(30) // only 0.6×50 is left
    expect(emv('d1')).toBeCloseTo(99)
    expect(store.getState().selectedNodeId).toBeNull()
  })

  it('gives new nodes an unused id after a reload', async () => {
    let store = await loadStore()
    store.getState().addNode('chance')
    vi.advanceTimersByTime(1000)
    store = await loadStore()
    store.getState().addNode('chance')
    const ids = store.getState().nodes.map((n) => n.id)
    expect(ids).toHaveLength(9)
    expect(new Set(ids).size).toBe(9)
    const [a, b] = store.getState().nodes.slice(-2)
    expect(a.position).not.toEqual(b.position)
  })

  it('starts with the example when the saved tree is broken, and keeps a copy', async () => {
    localStorage.setItem(KEY, '{"nodes":[{"id":"x"}]}')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const store = await loadStore()
    expect(store.getState().nodes).toHaveLength(7)
    expect(localStorage.getItem(`${KEY}_unreadable`)).toContain('"x"')
    warn.mockRestore()
  })

  it('does not let a waiting save overwrite a tree that was just loaded', async () => {
    const store = await loadStore()
    store.getState().updateNodeData('t1', { payoff: 1 })
    store.getState().loadSnapshot({ nodes: [], edges: [] })
    vi.advanceTimersByTime(2000)
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ nodes: [], edges: [] })
  })

  it('refuses a branch that closes a loop', async () => {
    const store = await loadStore()
    store.getState().onConnect({ source: 'c1', target: 'd1', sourceHandle: null, targetHandle: null })
    expect(store.getState().edges).toHaveLength(6)
  })

  it('keeps the selection during a Bayesian update and forgets priors once a probability is typed in', async () => {
    const store = await loadStore()
    const { bayesianSwap } = await import('../src/engine/bayesian')
    store.getState().setSelectedNode('c1')
    store.getState().setEdges(bayesianSwap('c1', store.getState().edges, { 'e-c1-t1': 0.9, 'e-c1-t2': 0.1 }))
    expect(store.getState().selectedNodeId).toBe('c1')
    expect(store.getState().edges[2].data!.priorProbability).toBe(0.4)
    store.getState().updateEdgeData('e-c1-t2', { probability: 0.5 })
    expect(store.getState().edges[2].data!.priorProbability).toBeUndefined()
  })
})
