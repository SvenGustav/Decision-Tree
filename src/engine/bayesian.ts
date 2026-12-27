import type { TreeEdge, TreeNode, BayesianAnalysisResult, BayesianBranchInfo } from '../types/tree'

/** The probability before any evidence: the stored prior after an update, otherwise the current value. */
function priorOf(edge: TreeEdge): number {
  return edge.data?.priorProbability ?? edge.data?.probability ?? 0
}

/** Scale the branch probabilities of a chance node so that they sum to 1, keeping their proportions. */
export function normalizeProbabilities(chanceNodeId: string, edges: TreeEdge[]): TreeEdge[] {
  const total = edges
    .filter((e) => e.source === chanceNodeId)
    .reduce((sum, e) => sum + (e.data?.probability ?? 0), 0)
  if (total === 0) return edges

  return forgetPriors(
    chanceNodeId,
    edges.map((e) =>
      e.source === chanceNodeId
        ? { ...e, data: { ...e.data, probability: (e.data?.probability ?? 0) / total } }
        : e,
    ),
  )
}

/** P(evidence) = Σ P(evidence | outcome) × P(outcome), using the prior probabilities. */
export function evidenceProbability(
  chanceNodeId: string,
  edges: TreeEdge[],
  likelihoods: Record<string, number>,
): number {
  return edges
    .filter((e) => e.source === chanceNodeId)
    .reduce((sum, e) => sum + (likelihoods[e.id] ?? 0) * priorOf(e), 0)
}

/**
 * Bayesian revision of a chance node:
 *   P(outcome | evidence) = P(evidence | outcome) × P(outcome) / P(evidence)
 *
 * The posteriors replace the branch probabilities. The priors are kept on the branches, so the update
 * can be undone with restorePriors(), and a second update with other likelihoods starts from the priors
 * again instead of stacking on the first one.
 *
 * If the evidence cannot happen under any outcome there is no posterior, and the edges come back unchanged.
 */
export function bayesianSwap(
  chanceNodeId: string,
  edges: TreeEdge[],
  likelihoods: Record<string, number>,
): TreeEdge[] {
  const evidence = evidenceProbability(chanceNodeId, edges, likelihoods)
  if (evidence <= 0) return edges

  return edges.map((e) => {
    if (e.source !== chanceNodeId) return e
    const prior = priorOf(e)
    const likelihood = likelihoods[e.id] ?? 0
    return {
      ...e,
      data: {
        ...e.data,
        priorProbability: prior,
        bayesLikelihood: likelihood,
        probability: (likelihood * prior) / evidence,
      },
    }
  })
}

/** Undo a Bayesian update: put the priors back and forget the evidence. */
export function restorePriors(chanceNodeId: string, edges: TreeEdge[]): TreeEdge[] {
  return forgetPriors(
    chanceNodeId,
    edges.map((e) => (e.source === chanceNodeId ? { ...e, data: { ...e.data, probability: priorOf(e) } } : e)),
  )
}

/** Make the current probabilities the starting point. Used when they are changed by hand after an update. */
export function forgetPriors(chanceNodeId: string, edges: TreeEdge[]): TreeEdge[] {
  return edges.map((e) =>
    e.source === chanceNodeId
      ? { ...e, data: { ...e.data, priorProbability: undefined, bayesLikelihood: undefined } }
      : e,
  )
}

/** Current priors, likelihoods and posteriors of a chance node, or null if it has no branches. */
export function getBayesianState(
  chanceNodeId: string,
  nodes: TreeNode[],
  edges: TreeEdge[],
): BayesianAnalysisResult | null {
  const chanceNode = nodes.find((n) => n.id === chanceNodeId)
  const outgoing = edges.filter((e) => e.source === chanceNodeId)
  if (!chanceNode || outgoing.length === 0) return null

  const branches: BayesianBranchInfo[] = outgoing.map((e) => ({
    edgeId: e.id,
    label: e.data?.label || nodes.find((n) => n.id === e.target)?.data.label || 'Branch',
    prior: priorOf(e),
    likelihood: e.data?.bayesLikelihood ?? 1,
    posterior: e.data?.probability ?? 0,
  }))

  return {
    nodeId: chanceNodeId,
    nodeLabel: chanceNode.data.label,
    branches,
    evidenceProbability: branches.reduce((sum, b) => sum + b.prior * b.likelihood, 0),
  }
}
