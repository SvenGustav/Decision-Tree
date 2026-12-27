import type {
  PathResult,
  RiskProfile,
  TornadoEntry,
  TreeEdge,
  TreeNode,
  SensitivityVariable,
  SensitivityResult,
  TwoWayResult,
} from '../types/tree'
import { buildChildren, computeEMV, findRoot, probabilitySum, reachableFrom } from './emv'

const EPSILON = 1e-9

/**
 * Enumerate all root-to-terminal paths and compute their joint probability and cumulative payoff.
 * At decision nodes only the optimal branch is followed (max EMV), so the probabilities sum to 1
 * when every chance node does. Nodes that are not connected to the root are left out.
 */
export function enumeratePaths(nodes: TreeNode[], edges: TreeEdge[]): PathResult[] {
  const root = findRoot(nodes, edges)
  if (!root) return []

  const { bestEdges } = computeEMV(nodes, edges)
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const children = buildChildren(nodes, edges)
  const results: PathResult[] = []

  function dfs(nodeId: string, cumPayoff: number, cumProb: number) {
    const node = nodeMap.get(nodeId)!
    const branches = children.get(nodeId) ?? []

    if (node.data.kind === 'terminal' || branches.length === 0) {
      results.push({
        terminalId: nodeId,
        terminalLabel: node.data.label,
        totalPayoff: cumPayoff + (node.data.payoff ?? 0),
        probability: cumProb,
      })
      return
    }

    for (const { edge, childId } of branches) {
      if (node.data.kind === 'decision' && bestEdges.get(nodeId) !== edge.id) continue
      const probability = node.data.kind === 'chance' ? (edge.data?.probability ?? 0) : 1
      dfs(childId, cumPayoff + (edge.data?.payoff ?? 0), cumProb * probability)
    }
  }

  dfs(root.id, 0, 1)
  return results
}

/**
 * Turn paths into a distribution: one entry per distinct payoff, lowest first, with its probability and
 * the cumulative probability up to and including it. Outcomes that cannot happen are left out.
 */
export function buildRiskProfile(paths: PathResult[]): RiskProfile | null {
  const byPayoff = new Map<number, number>()
  for (const p of paths) {
    if (p.probability <= 0) continue
    // Rounded so that 0.1 + 0.2 and 0.3 are the same outcome
    const payoff = Math.round(p.totalPayoff * 1e6) / 1e6
    byPayoff.set(payoff, (byPayoff.get(payoff) ?? 0) + p.probability)
  }
  if (byPayoff.size === 0) return null

  const outcomes: RiskProfile['outcomes'] = []
  let expectedValue = 0
  let totalProbability = 0
  for (const [payoff, probability] of [...byPayoff].sort((a, b) => a[0] - b[0])) {
    expectedValue += payoff * probability
    totalProbability += probability
    outcomes.push({ payoff, probability, cumulative: totalProbability })
  }

  return {
    outcomes,
    expectedValue,
    totalProbability,
    minPayoff: outcomes[0].payoff,
    maxPayoff: outcomes[outcomes.length - 1].payoff,
  }
}

/** Every probability and payoff that feeds into the root EMV. */
export function getSensitivityVariables(nodes: TreeNode[], edges: TreeEdge[]): SensitivityVariable[] {
  const root = findRoot(nodes, edges)
  if (!root) return []

  const children = buildChildren(nodes, edges)
  const connected = reachableFrom(root.id, children)
  const nodeMap = new Map(nodes.map((n) => [n.id, n]))
  const variables: SensitivityVariable[] = []

  for (const edge of edges) {
    const source = nodeMap.get(edge.source)
    const target = nodeMap.get(edge.target)
    if (!source || !target || !connected.has(source.id)) continue

    const label = `${source.data.label} → ${target.data.label}`

    // A single branch has nothing to trade probability with, so it cannot vary
    const canVary = source.data.kind === 'chance' && children.get(source.id)!.length > 1
    if (canVary && edge.data?.probability !== undefined) {
      variables.push({
        id: `prob-${edge.id}`,
        type: 'probability',
        label: `P(${label})`,
        currentValue: edge.data.probability,
        max: probabilitySum(edges, source.id),
        description: `Probability of branch "${edge.data.label || target.data.label}"`,
        edgeId: edge.id,
      })
    }

    if (edge.data?.payoff !== undefined && edge.data.payoff !== 0) {
      variables.push({
        id: `payoff-${edge.id}`,
        type: 'payoff',
        label: `Payoff(${label})`,
        currentValue: edge.data.payoff,
        description: `Payoff on branch "${edge.data.label || target.data.label}"`,
        edgeId: edge.id,
      })
    }
  }

  for (const node of nodes) {
    if (node.data.kind !== 'terminal' || node.data.payoff === undefined || !connected.has(node.id)) continue
    variables.push({
      id: `terminal-${node.id}`,
      type: 'terminal_payoff',
      label: `Payoff(${node.data.label})`,
      currentValue: node.data.payoff,
      description: `Terminal payoff for "${node.data.label}"`,
      nodeId: node.id,
    })
  }

  return variables
}

/**
 * The interval a variable is moved over, lowest value first. Payoffs move by ± range of their own size.
 * Probabilities move by ± range in absolute terms (0.2 is 20 percentage points), kept between 0 and
 * the total of the chance node, which is 1 in a valid tree.
 */
export function variableBounds(variable: SensitivityVariable, range: number): { low: number; high: number } {
  if (variable.type === 'probability') {
    return {
      low: Math.max(0, variable.currentValue - range),
      high: Math.min(variable.max ?? 1, variable.currentValue + range),
    }
  }
  const spread = Math.abs(variable.currentValue) * range
  return { low: variable.currentValue - spread, high: variable.currentValue + spread }
}

/**
 * The tree with some variables set to new values, or null if no such tree exists.
 *
 * Raising the probability of one branch has to lower the others, or the node would no longer add up
 * to 100%. The branches that are not set explicitly share what is left in their current proportions
 * (evenly, if they are all 0). It is impossible when the values already add up to more than the total,
 * or when no branch is left to take the rest.
 */
export function applyValues(
  nodes: TreeNode[],
  edges: TreeEdge[],
  values: { variable: SensitivityVariable; value: number }[],
): { nodes: TreeNode[]; edges: TreeEdge[] } | null {
  const nodePayoffs = new Map<string, number>()
  const edgePayoffs = new Map<string, number>()
  const probabilities = new Map<string, number>()
  for (const { variable, value } of values) {
    if (variable.type === 'terminal_payoff') nodePayoffs.set(variable.nodeId!, value)
    else if (variable.type === 'payoff') edgePayoffs.set(variable.edgeId!, value)
    else probabilities.set(variable.edgeId!, value)
  }

  const chanceNodes = new Set(edges.filter((e) => probabilities.has(e.id)).map((e) => e.source))
  for (const nodeId of chanceNodes) {
    const branches = edges.filter((e) => e.source === nodeId)
    const total = branches.reduce((sum, e) => sum + (e.data?.probability ?? 0), 0)
    const fixed = branches.filter((e) => probabilities.has(e.id))
    const free = branches.filter((e) => !probabilities.has(e.id))
    const left = total - fixed.reduce((sum, e) => sum + probabilities.get(e.id)!, 0)
    if (left < -EPSILON || (free.length === 0 && left > EPSILON)) return null

    const freeTotal = free.reduce((sum, e) => sum + (e.data?.probability ?? 0), 0)
    for (const e of free) {
      const share = freeTotal > 0 ? (e.data?.probability ?? 0) / freeTotal : 1 / free.length
      probabilities.set(e.id, Math.max(0, left) * share)
    }
  }

  return {
    nodes: nodes.map((n) =>
      nodePayoffs.has(n.id) ? { ...n, data: { ...n.data, payoff: nodePayoffs.get(n.id) } } : n,
    ),
    edges: edges.map((e) =>
      edgePayoffs.has(e.id) || probabilities.has(e.id)
        ? {
            ...e,
            data: {
              ...e.data,
              payoff: edgePayoffs.get(e.id) ?? e.data?.payoff,
              probability: probabilities.get(e.id) ?? e.data?.probability,
            },
          }
        : e,
    ),
  }
}

interface Evaluation {
  emv: number
  /** Best branch of each decision node on the optimal path */
  strategy: Map<string, string>
}

function evaluate(nodes: TreeNode[], edges: TreeEdge[], variable: SensitivityVariable, value: number): Evaluation {
  const root = findRoot(nodes, edges)
  const tree = applyValues(nodes, edges, [{ variable, value }])
  if (!root || !tree) throw new Error(`${variable.label} cannot be ${value}`)
  const { emvMap, bestEdges, optimalNodes } = computeEMV(tree.nodes, tree.edges)
  return {
    emv: emvMap.get(root.id) ?? 0,
    strategy: new Map([...bestEdges].filter(([nodeId]) => optimalNodes.has(nodeId))),
  }
}

export interface SensitivityPathPoint {
  value: number
  emv: number
}

export interface DecisionFlipPoint {
  value: number
  fromEdgeId: string
  toEdgeId: string
}

/** The first decision node on both paths that takes another branch, if there is one. */
function changedDecision(from: Evaluation, to: Evaluation): { fromEdgeId: string; toEdgeId: string } | null {
  for (const [nodeId, edgeId] of from.strategy) {
    const other = to.strategy.get(nodeId)
    if (other !== undefined && other !== edgeId) return { fromEdgeId: edgeId, toEdgeId: other }
  }
  return null
}

/**
 * Compute the EMV at each step across a variable range, and the values where a decision on the optimal
 * path switches to another branch. Each switch is narrowed down by bisection, so it does not depend on
 * the step size, and is added to the points: that is where the EMV line bends.
 */
export function computeSensitivityPath(
  nodes: TreeNode[],
  edges: TreeEdge[],
  variable: SensitivityVariable,
  lowValue: number,
  highValue: number,
  steps: number = 40,
): { points: SensitivityPathPoint[]; flipPoints: DecisionFlipPoint[] } {
  const at = (value: number) => evaluate(nodes, edges, variable, value)
  const points: SensitivityPathPoint[] = []
  const flipPoints: DecisionFlipPoint[] = []

  let previous = { value: lowValue, ...at(lowValue) }
  points.push({ value: previous.value, emv: previous.emv })

  for (let i = 1; i <= steps; i++) {
    const value = lowValue + (highValue - lowValue) * (i / steps)
    const current = { value, ...at(value) }

    // More than one switch can hide between two steps: walk them from left to right
    let left = previous
    for (let flips = 0; flips < 20 && changedDecision(left, current); flips++) {
      let low = left
      let high = current
      for (let n = 0; n < 50; n++) {
        const middle = (low.value + high.value) / 2
        const evaluated = { value: middle, ...at(middle) }
        if (changedDecision(left, evaluated)) high = evaluated
        else low = evaluated
      }
      flipPoints.push({ value: high.value, ...changedDecision(left, high)! })
      points.push({ value: high.value, emv: high.emv })
      left = high
    }

    if (left.value < current.value) points.push({ value: current.value, emv: current.emv })
    previous = current
  }

  return { points, flipPoints }
}

/**
 * Move one variable to both ends of its range and record the root EMV there.
 *
 * The two ends are enough. The root EMV is built from the variable with sums, non-negative weights and
 * maxima only, so it never turns around inside the range: its lowest and highest values are at the ends.
 */
export function runOneWaySensitivity(
  nodes: TreeNode[],
  edges: TreeEdge[],
  variable: SensitivityVariable,
  range: number = 0.3,
): SensitivityResult {
  const { low, high } = variableBounds(variable, range)
  const baseEmv = getRootEmv(nodes, edges)
  const lowEmv = evaluate(nodes, edges, variable, low).emv
  const highEmv = evaluate(nodes, edges, variable, high).emv
  const impact = Math.abs(highEmv - lowEmv)

  return {
    variable,
    baseEmv,
    lowValue: low,
    highValue: high,
    lowEmv,
    highEmv,
    impact,
    percentChange: baseEmv !== 0 ? (impact / Math.abs(baseEmv)) * 100 : 0,
  }
}

/**
 * Move two variables at once. A cell is null when the two values cannot both be true, for example two
 * branches of the same chance node at 70% each.
 */
export function runTwoWaySensitivity(
  nodes: TreeNode[],
  edges: TreeEdge[],
  var1: SensitivityVariable,
  var2: SensitivityVariable,
  range: number = 0.2,
  steps: number = 8,
): TwoWayResult {
  const spread = (variable: SensitivityVariable): number[] => {
    const { low, high } = variableBounds(variable, range)
    return Array.from({ length: steps }, (_, i) => low + (high - low) * (i / (steps - 1)))
  }

  const xValues = spread(var1)
  const yValues = spread(var2)
  const grid = yValues.map((y) =>
    xValues.map((x) => {
      const tree = applyValues(nodes, edges, [
        { variable: var1, value: x },
        { variable: var2, value: y },
      ])
      return tree ? getRootEmv(tree.nodes, tree.edges) : null
    }),
  )

  return { var1, var2, grid, xValues, yValues }
}

/** One-way sensitivity for every variable, the most influential first. Variables without effect are left out. */
export function tornadoAnalysis(nodes: TreeNode[], edges: TreeEdge[], range: number = 0.2): TornadoEntry[] {
  return getSensitivityVariables(nodes, edges)
    .map((variable) => runOneWaySensitivity(nodes, edges, variable, range))
    .filter((r) => r.impact > 0.001)
    .sort((a, b) => b.impact - a.impact)
    .map((r) => ({
      label: r.variable.label,
      base: r.baseEmv,
      low: Math.min(r.lowEmv, r.highEmv),
      high: Math.max(r.lowEmv, r.highEmv),
      range: r.impact,
    }))
}

function getRootEmv(nodes: TreeNode[], edges: TreeEdge[]): number {
  const root = findRoot(nodes, edges)
  return root ? (computeEMV(nodes, edges).emvMap.get(root.id) ?? 0) : 0
}
