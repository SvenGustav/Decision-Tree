import type { NodeKind, TreeEdge, TreeNode } from '../types/tree'
import { NODE_TYPES } from '../utils/snapshot'

export interface AiChange {
  type: 'updateEdge' | 'updateNode'
  id: string
  probability?: number
  payoff?: number
  label?: string
}

export interface AiTreeNode {
  label: string
  kind: NodeKind
  payoff?: number
  edgeLabel?: string
  edgeProbability?: number
  edgePayoff?: number
  children?: AiTreeNode[]
}

export interface AiPatch {
  action: 'update_tree' | 'build_tree'
  changes?: AiChange[]
  tree?: AiTreeNode
}

/** Models sometimes write numbers as strings. Anything that is not a finite number is refused. */
function toNumber(value: unknown, what: string): number | undefined {
  if (value === undefined || value === null) return undefined
  const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof number !== 'number' || !Number.isFinite(number)) throw new Error(`${what} is not a number`)
  return number
}

function toProbability(value: unknown, what: string): number | undefined {
  const number = toNumber(value, what)
  if (number !== undefined && (number < 0 || number > 1)) {
    throw new Error(`${what} is ${number}, but it has to be between 0 and 1`)
  }
  return number
}

/** Turn the nested tree from the model into positioned nodes and edges. Throws if the tree is unusable. */
export function buildNodesEdges(aiTree: AiTreeNode): { nodes: TreeNode[]; edges: TreeEdge[] } {
  const nodes: TreeNode[] = []
  const edges: TreeEdge[] = []
  let leafCount = 0

  function layout(aiNode: AiTreeNode, depth: number): { id: string; y: number } {
    const label = String(aiNode.label ?? 'Node')
    if (!Object.hasOwn(NODE_TYPES, aiNode.kind)) {
      throw new Error(`"${label}" has kind "${aiNode.kind}", which is not decision, chance or terminal`)
    }
    const children = Array.isArray(aiNode.children) ? aiNode.children : []
    if (aiNode.kind === 'terminal' && children.length > 0) {
      throw new Error(`"${label}" is a terminal node but has branches`)
    }

    const node: TreeNode = {
      id: `ai-${aiNode.kind[0]}-${nodes.length + 1}`,
      type: NODE_TYPES[aiNode.kind],
      position: { x: depth * 240 + 80, y: 0 },
      data: { kind: aiNode.kind, label, payoff: toNumber(aiNode.payoff, `Payoff of "${label}"`) },
    }
    nodes.push(node)

    const placed = children.map((child) => {
      const { id, y } = layout(child, depth + 1)
      const childLabel = String(child.label ?? 'Node')
      edges.push({
        id: `ai-e-${edges.length + 1}`,
        source: node.id,
        target: id,
        data: {
          label: String(child.edgeLabel ?? childLabel),
          probability: toProbability(child.edgeProbability, `Probability of "${childLabel}"`),
          payoff: toNumber(child.edgePayoff, `Branch payoff of "${childLabel}"`) ?? 0,
        },
      })
      return y
    })

    node.position.y = placed.length === 0 ? leafCount++ * 120 + 80 : (placed[0] + placed[placed.length - 1]) / 2
    return { id: node.id, y: node.position.y }
  }

  layout(aiTree, 0)
  return { nodes, edges }
}

/**
 * Check the changes a model proposes against the tree. `valid` holds only known fields with usable
 * values; `problems` says in words what was refused.
 */
export function checkChanges(
  changes: AiChange[],
  nodes: TreeNode[],
  edges: TreeEdge[],
): { valid: AiChange[]; problems: string[] } {
  const valid: AiChange[] = []
  const problems: string[] = []
  for (const change of changes) {
    const known = change.type === 'updateEdge' ? edges : change.type === 'updateNode' ? nodes : []
    if (!known.some((item) => item.id === change.id)) {
      problems.push(`There is no ${change.type === 'updateNode' ? 'node' : 'branch'} "${change.id}"`)
      continue
    }
    try {
      const clean: AiChange = { type: change.type, id: change.id }
      const payoff = toNumber(change.payoff, `Payoff of "${change.id}"`)
      const probability = toProbability(change.probability, `Probability of "${change.id}"`)
      if (payoff !== undefined) clean.payoff = payoff
      if (probability !== undefined && change.type === 'updateEdge') clean.probability = probability
      if (typeof change.label === 'string') clean.label = change.label
      valid.push(clean)
    } catch (err) {
      problems.push((err as Error).message)
    }
  }
  return { valid, problems }
}

const ACTION_START = /\{\s*"action"\s*:/g
const FENCE = /```(?:json)?\s*([\s\S]*?)```/g

function parsePatch(json: string): AiPatch | null {
  try {
    const patch = JSON.parse(json) as AiPatch
    return patch.action === 'update_tree' || patch.action === 'build_tree' ? patch : null
  } catch {
    return null
  }
}

/** Index just after the brace that closes the one at `start`, or -1 if it is never closed. */
function endOfObject(content: string, start: number): number {
  let depth = 0
  let inString = false
  for (let i = start; i < content.length; i++) {
    const c = content[i]
    if (inString) {
      if (c === '\\') i++
      else if (c === '"') inString = false
    } else if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i + 1
  }
  return -1
}

/** Find the tree action in free text. The last one wins; a fenced block comes before bare JSON. */
export function extractPatch(content: string): AiPatch | null {
  for (const match of [...content.matchAll(FENCE)].reverse()) {
    const patch = parsePatch(match[1])
    if (patch) return patch
  }
  for (const match of [...content.matchAll(ACTION_START)].reverse()) {
    const end = endOfObject(content, match.index)
    const patch = end < 0 ? null : parsePatch(content.slice(match.index, end))
    if (patch) return patch
  }
  return null
}

/** Remove the action blocks, fenced or bare, from the text that is shown to the user. */
export function stripPatchBlocks(content: string): string {
  let text = content.replace(/```(?:json)?\s*\{\s*"action"\s*:[\s\S]*?(?:```|$)/g, '')
  for (;;) {
    const start = text.search(/\{\s*"action"\s*:/)
    if (start < 0) return text.trim()
    const end = endOfObject(text, start)
    text = text.slice(0, start) + (end < 0 ? '' : text.slice(end))
  }
}
