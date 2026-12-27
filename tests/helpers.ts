import type { NodeKind, TreeEdge, TreeNode } from '../src/types/tree'

export function node(id: string, kind: NodeKind, payoff?: number): TreeNode {
  return { id, type: `${kind}Node`, position: { x: 0, y: 0 }, data: { kind, label: id, payoff } }
}

export function edge(source: string, target: string, data: { p?: number; payoff?: number } = {}): TreeEdge {
  return {
    id: `${source}-${target}`,
    source,
    target,
    data: { label: target, probability: data.p, payoff: data.payoff },
  }
}

/** The example the app starts with. A = 0.4×200 + 0.6×50 = 110. B = 0.7×150 + 0.3×(−20) = 99. */
export const starter = {
  nodes: [
    node('root', 'decision'),
    node('A', 'chance'),
    node('B', 'chance'),
    node('high', 'terminal', 200),
    node('low', 'terminal', 50),
    node('good', 'terminal', 150),
    node('bad', 'terminal', -20),
  ],
  edges: [
    edge('root', 'A', { payoff: 0 }),
    edge('root', 'B', { payoff: 0 }),
    edge('A', 'high', { p: 0.4 }),
    edge('A', 'low', { p: 0.6 }),
    edge('B', 'good', { p: 0.7 }),
    edge('B', 'bad', { p: 0.3 }),
  ],
}

/**
 * Drill for oil (200 if there is any, drilling costs 70), with or without a test that costs 10.
 *
 *   After a good test (60%):  drill = 0.8×200 − 70 = 90, leave = 0   → drill, 90
 *   After a bad test (40%):   drill = 0.1×200 − 70 = −50, leave = 0  → leave, 0
 *   Test first                = 0.6×90 + 0.4×0 − 10 = 44
 *   Drill at once             = 0.52×200 − 70 = 34      (0.52 = 0.6×0.8 + 0.4×0.1)
 *   Walk away                 = 0
 *   Best: test first, 44
 */
export const oil = {
  nodes: [
    node('start', 'decision'),
    node('test', 'chance'),
    node('afterGood', 'decision'),
    node('drillGood', 'chance'),
    node('oilGood', 'terminal', 200),
    node('dryGood', 'terminal', 0),
    node('leaveGood', 'terminal', 0),
    node('afterBad', 'decision'),
    node('drillBad', 'chance'),
    node('oilBad', 'terminal', 200),
    node('dryBad', 'terminal', 0),
    node('leaveBad', 'terminal', 0),
    node('drillNow', 'chance'),
    node('oilNow', 'terminal', 200),
    node('dryNow', 'terminal', 0),
    node('walkAway', 'terminal', 0),
  ],
  edges: [
    edge('start', 'drillNow', { payoff: -70 }),
    edge('start', 'test', { payoff: -10 }),
    edge('start', 'walkAway'),
    edge('test', 'afterGood', { p: 0.6 }),
    edge('test', 'afterBad', { p: 0.4 }),
    edge('afterGood', 'drillGood', { payoff: -70 }),
    edge('afterGood', 'leaveGood'),
    edge('drillGood', 'oilGood', { p: 0.8 }),
    edge('drillGood', 'dryGood', { p: 0.2 }),
    edge('afterBad', 'drillBad', { payoff: -70 }),
    edge('afterBad', 'leaveBad'),
    edge('drillBad', 'oilBad', { p: 0.1 }),
    edge('drillBad', 'dryBad', { p: 0.9 }),
    edge('drillNow', 'oilNow', { p: 0.52 }),
    edge('drillNow', 'dryNow', { p: 0.48 }),
  ],
}
