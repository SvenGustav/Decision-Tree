import type { TreeNode, TreeEdge } from '../types/tree'

export interface EmvResult {
  /** Map from nodeId to computed EMV */
  emvMap: Map<string, number>
  /** For every decision node, the id of its best branch, whether or not the node is on the optimal path */
  bestEdges: Map<string, string>
  /** Edge ids on the optimal path, followed from each root */
  optimalEdges: Set<string>
  /** Node ids on the optimal path, followed from each root */
  optimalNodes: Set<string>
}

export interface Branch {
  edge: TreeEdge
  childId: string
}

/** Probabilities count as summing to 100% within this tolerance. */
export const PROBABILITY_TOLERANCE = 0.0001

/** Map from nodeId to its outgoing branches. Edges that point at a missing node are ignored. */
export function buildChildren(nodes: TreeNode[], edges: TreeEdge[]): Map<string, Branch[]> {
  const ids = new Set(nodes.map((n) => n.id))
  const children = new Map<string, Branch[]>()
  for (const edge of edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) continue
    const list = children.get(edge.source)
    if (list) list.push({ edge, childId: edge.target })
    else children.set(edge.source, [{ edge, childId: edge.target }])
  }
  return children
}

/** All node ids that can be reached from `startId`, including itself. */
export function reachableFrom(startId: string, children: Map<string, Branch[]>): Set<string> {
  const seen = new Set<string>([startId])
  const stack = [startId]
  while (stack.length > 0) {
    for (const { childId } of children.get(stack.pop()!) ?? []) {
      if (seen.has(childId)) continue
      seen.add(childId)
      stack.push(childId)
    }
  }
  return seen
}

/**
 * The root of the tree being analysed: the node without a parent that has the most nodes below it.
 * Nodes that were just added and not connected yet are roots too, so "first node without a parent"
 * would not be enough. On a tie the first one wins.
 */
export function findRoot(nodes: TreeNode[], edges: TreeEdge[]): TreeNode | undefined {
  const children = buildChildren(nodes, edges)
  const hasParent = new Set<string>()
  for (const branches of children.values()) for (const b of branches) hasParent.add(b.childId)

  let best: TreeNode | undefined
  let bestSize = 0
  for (const node of nodes) {
    if (hasParent.has(node.id)) continue
    const size = reachableFrom(node.id, children).size
    if (size > bestSize) {
      best = node
      bestSize = size
    }
  }
  return best
}

/** Would a branch from `source` to `target` close a loop? A tree with a loop has no expected value. */
export function wouldCreateCycle(edges: TreeEdge[], source: string, target: string): boolean {
  if (source === target) return true
  const seen = new Set<string>([target])
  const stack = [target]
  while (stack.length > 0) {
    const id = stack.pop()!
    for (const e of edges) {
      if (e.source !== id || seen.has(e.target)) continue
      if (e.target === source) return true
      seen.add(e.target)
      stack.push(e.target)
    }
  }
  return false
}

/** Peel off nodes without parents until none are left. Whatever remains is part of, or below, a loop. */
export function hasCycle(edges: TreeEdge[]): boolean {
  const incoming = new Map<string, number>()
  for (const e of edges) {
    incoming.set(e.source, incoming.get(e.source) ?? 0)
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1)
  }
  const ready = [...incoming].filter(([, count]) => count === 0).map(([id]) => id)
  let removed = 0
  while (ready.length > 0) {
    const id = ready.pop()!
    removed++
    for (const e of edges) {
      if (e.source !== id) continue
      const left = incoming.get(e.target)! - 1
      incoming.set(e.target, left)
      if (left === 0) ready.push(e.target)
    }
  }
  return removed < incoming.size
}

/** Sum of the probabilities on the branches out of a node. */
export function probabilitySum(edges: TreeEdge[], nodeId: string): number {
  return edges.reduce((sum, e) => (e.source === nodeId ? sum + (e.data?.probability ?? 0) : sum), 0)
}

/** Chance nodes whose branches do not sum to 100%. Every EMV above such a node is unreliable. */
export function findInvalidChanceNodes(nodes: TreeNode[], edges: TreeEdge[]): { node: TreeNode; sum: number }[] {
  const withBranches = new Set(edges.map((e) => e.source))
  return nodes
    .filter((n) => n.data.kind === 'chance' && withBranches.has(n.id))
    .map((node) => ({ node, sum: probabilitySum(edges, node.id) }))
    .filter(({ sum }) => Math.abs(sum - 1) > PROBABILITY_TOLERANCE)
}

/**
 * Compute Expected Monetary Value (EMV) for every node, from the leaves up.
 *
 * Rules:
 *   Terminal  → emv = node.data.payoff (default 0)
 *   Chance    → emv = Σ branch.probability × (child_emv + branch.payoff)
 *   Decision  → emv = max(child_emv + branch.payoff); the first branch wins a tie
 *
 * Probabilities are used as they are. If they do not sum to 1 the result is the plain weighted sum,
 * and findInvalidChanceNodes() tells the user interface which nodes to warn about.
 */
export function computeEMV(nodes: TreeNode[], edges: TreeEdge[]): EmvResult {
  const emvMap = new Map<string, number>()
  const bestEdges = new Map<string, string>()
  const optimalEdges = new Set<string>()
  const optimalNodes = new Set<string>()

  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const children = buildChildren(nodes, edges)
  const inProgress = new Set<string>()

  function dfs(nodeId: string): number {
    const known = emvMap.get(nodeId)
    if (known !== undefined) return known
    // The canvas and the file loader both refuse loops. This stops a loop from overflowing the stack.
    if (inProgress.has(nodeId)) return 0
    inProgress.add(nodeId)

    const node = nodeMap.get(nodeId)!
    const branches = children.get(nodeId) ?? []
    let value: number

    if (node.data.kind === 'terminal' || branches.length === 0) {
      value = node.data.payoff ?? 0
    } else if (node.data.kind === 'chance') {
      value = 0
      for (const { edge, childId } of branches) {
        value += (edge.data?.probability ?? 0) * (dfs(childId) + (edge.data?.payoff ?? 0))
      }
    } else {
      value = -Infinity
      for (const { edge, childId } of branches) {
        const branchValue = dfs(childId) + (edge.data?.payoff ?? 0)
        if (branchValue > value) {
          value = branchValue
          bestEdges.set(nodeId, edge.id)
        }
      }
    }

    emvMap.set(nodeId, value)
    return value
  }

  /** Mark the best branch of a decision node and every branch of a chance node, from the root down. */
  function markOptimal(nodeId: string) {
    if (optimalNodes.has(nodeId)) return
    optimalNodes.add(nodeId)
    const node = nodeMap.get(nodeId)!
    if (node.data.kind === 'terminal') return
    for (const { edge, childId } of children.get(nodeId) ?? []) {
      if (node.data.kind === 'decision' && bestEdges.get(nodeId) !== edge.id) continue
      optimalEdges.add(edge.id)
      markOptimal(childId)
    }
  }

  const hasParent = new Set<string>()
  for (const branches of children.values()) for (const b of branches) hasParent.add(b.childId)
  for (const node of nodes) {
    if (hasParent.has(node.id)) continue
    dfs(node.id)
    markOptimal(node.id)
  }

  return { emvMap, bestEdges, optimalEdges, optimalNodes }
}
