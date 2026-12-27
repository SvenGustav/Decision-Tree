import type { NodeKind, TreeEdge, TreeNode, TreeSnapshot } from '../types/tree'
import { hasCycle } from '../engine/emv'

export const NODE_TYPES: Record<NodeKind, string> = {
  decision: 'decisionNode',
  chance: 'chanceNode',
  terminal: 'terminalNode',
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function optionalNumber(value: unknown, what: string): number | undefined {
  if (value === undefined || value === null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${what} is not a number`)
  return value
}

function optionalProbability(value: unknown, what: string): number | undefined {
  const number = optionalNumber(value, what)
  if (number !== undefined && (number < 0 || number > 1)) throw new Error(`${what} is not between 0 and 1`)
  return number
}

const text = (value: unknown, fallback: string) => (typeof value === 'string' ? value : fallback)

/**
 * Check a tree that comes from outside (a file or localStorage) and return a clean copy of it.
 * Throws an error that says what is wrong if the tree cannot be used.
 *
 * Two flaws are repaired instead, because earlier versions of the app saved them: a second node or branch
 * with an id that is already taken is dropped (the canvas never showed it), and so is a branch that is
 * attached to a missing node.
 */
export function parseSnapshot(data: unknown): TreeSnapshot {
  if (!isObject(data) || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    throw new Error('Invalid tree file: missing nodes or edges arrays')
  }

  const nodes = new Map<string, TreeNode>()
  for (const raw of data.nodes as unknown[]) {
    if (!isObject(raw) || typeof raw.id !== 'string' || !isObject(raw.data)) {
      throw new Error('Invalid tree file: a node has no id or no data')
    }
    if (nodes.has(raw.id)) continue
    const kind = raw.data.kind as NodeKind
    if (!Object.hasOwn(NODE_TYPES, kind)) {
      throw new Error(`Invalid tree file: node "${raw.id}" is not a decision, chance or terminal node`)
    }
    const position = isObject(raw.position) ? raw.position : {}
    nodes.set(raw.id, {
      id: raw.id,
      type: NODE_TYPES[kind],
      position: {
        x: optionalNumber(position.x, `Position of node "${raw.id}"`) ?? 0,
        y: optionalNumber(position.y, `Position of node "${raw.id}"`) ?? 0,
      },
      data: {
        kind,
        label: text(raw.data.label, raw.id),
        payoff: optionalNumber(raw.data.payoff, `Payoff of node "${raw.id}"`),
      },
    })
  }

  const edges = new Map<string, TreeEdge>()
  for (const raw of data.edges as unknown[]) {
    if (!isObject(raw) || typeof raw.id !== 'string') throw new Error('Invalid tree file: a branch has no id')
    if (typeof raw.source !== 'string' || typeof raw.target !== 'string') {
      throw new Error(`Invalid tree file: branch "${raw.id}" has no source or target`)
    }
    if (edges.has(raw.id) || !nodes.has(raw.source) || !nodes.has(raw.target)) continue
    const branch = isObject(raw.data) ? raw.data : {}
    edges.set(raw.id, {
      id: raw.id,
      source: raw.source,
      target: raw.target,
      data: {
        label: text(branch.label, ''),
        probability: optionalProbability(branch.probability, `Probability of branch "${raw.id}"`),
        payoff: optionalNumber(branch.payoff, `Payoff of branch "${raw.id}"`),
        bayesLikelihood: optionalProbability(branch.bayesLikelihood, `Likelihood of branch "${raw.id}"`),
        priorProbability: optionalProbability(branch.priorProbability, `Prior of branch "${raw.id}"`),
      },
    })
  }

  const snapshot = { nodes: [...nodes.values()], edges: [...edges.values()] }
  if (hasCycle(snapshot.edges)) throw new Error('Invalid tree file: the branches form a loop')
  return snapshot
}
