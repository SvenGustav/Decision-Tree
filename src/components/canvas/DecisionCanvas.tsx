import { useCallback, useState } from 'react'
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  BackgroundVariant,
  type Connection,
  type ReactFlowInstance,
} from '@xyflow/react'
import { useTreeStore } from '../../store/treeStore'
import { DecisionNode } from './nodes/DecisionNode'
import { ChanceNode } from './nodes/ChanceNode'
import { TerminalNode } from './nodes/TerminalNode'
import { BranchEdge } from './edges/BranchEdge'
import type { TreeEdge, TreeNode } from '../../types/tree'
import { wouldCreateCycle } from '../../engine/emv'
import { palette } from '../../theme'

const nodeTypes = {
  decisionNode: DecisionNode,
  chanceNode: ChanceNode,
  terminalNode: TerminalNode,
}

const edgeTypes = {
  default: BranchEdge,
}

export function DecisionCanvas() {
  const {
    nodes,
    edges,
    onNodesChange,
    onEdgesChange,
    onConnect,
    setSelectedNode,
    setSelectedEdge,
    addNode,
  } = useTreeStore()

  const onPaneClick = useCallback(() => {
    setSelectedNode(null)
    setSelectedEdge(null)
  }, [setSelectedNode, setSelectedEdge])

  const [flow, setFlow] = useState<ReactFlowInstance<TreeNode, TreeEdge> | null>(null)

  // Double-click on empty canvas to add a decision node at that position, whatever the zoom and pan
  const onPaneDoubleClick = useCallback(
    (event: React.MouseEvent) => {
      if (!flow || !(event.target as HTMLElement).classList.contains('react-flow__pane')) return
      const { x, y } = flow.screenToFlowPosition({ x: event.clientX, y: event.clientY })
      addNode('decision', { x: x - 44, y: y - 44 })
    },
    [addNode, flow],
  )

  const isValidConnection = useCallback(
    (c: Connection | TreeEdge) => !wouldCreateCycle(edges, c.source, c.target),
    [edges],
  )

  const getMinimapNodeColor = (n: TreeNode) => {
    if (n.type === 'decisionNode') return palette.decision.borderActive
    if (n.type === 'chanceNode') return palette.chance.borderActive
    if (n.data.payoff && n.data.payoff < 0) return '#dc2626'
    return palette.terminal.positive.borderActive
  }

  return (
    <div style={{ width: '100%', height: '100%', background: palette.canvas }}>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onInit={setFlow}
        isValidConnection={isValidConnection}
        onPaneClick={onPaneClick}
        onDoubleClick={onPaneDoubleClick}
        zoomOnDoubleClick={false}
        nodeTypes={nodeTypes as unknown as typeof nodeTypes}
        edgeTypes={edgeTypes}
        defaultEdgeOptions={{ type: 'default' }}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        deleteKeyCode="Delete"
        minZoom={0.2}
        maxZoom={3}
      >
        <Background 
          variant={BackgroundVariant.Dots} 
          gap={24} 
          size={1.5} 
          color={palette.canvasGrid}
        />
        <Controls 
          style={{
            background: '#ffffff',
            border: `1px solid ${palette.gray[200]}`,
            borderRadius: 8,
            boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
          }}
        />
        <MiniMap
          nodeColor={getMinimapNodeColor}
          style={{ 
            background: '#ffffff', 
            border: `1px solid ${palette.gray[200]}`,
            borderRadius: 8,
            boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
          }}
          nodeBorderRadius={4}
          maskColor={`${palette.gray[200]}80`}
        />
      </ReactFlow>
    </div>
  )
}
