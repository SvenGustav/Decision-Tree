import { useState } from 'react'
import { X, RotateCcw, Calculator, AlertCircle, CheckCircle } from 'lucide-react'
import { useTreeStore } from '../../store/treeStore'
import { bayesianSwap, evidenceProbability, restorePriors, getBayesianState } from '../../engine/bayesian'
import { PROBABILITY_TOLERANCE, probabilitySum } from '../../engine/emv'
import { NumberInput } from '../panels/NumberInput'
import { palette } from '../../theme'

interface BayesianModalProps {
  isOpen: boolean
  onClose: () => void
  nodeId: string | null
}

/** The dialog is mounted when it opens, so its fields always start from the current state of the node. */
export function BayesianModal({ isOpen, onClose, nodeId }: BayesianModalProps) {
  if (!isOpen || !nodeId) return null
  return <BayesianDialog key={nodeId} onClose={onClose} nodeId={nodeId} />
}

function BayesianDialog({ onClose, nodeId }: { onClose: () => void; nodeId: string }) {
  const { nodes, edges, setEdges } = useTreeStore()
  const outgoingEdges = edges.filter(e => e.source === nodeId)
  const [likelihoods, setLikelihoods] = useState<Record<string, number>>(() =>
    Object.fromEntries(outgoingEdges.map(e => [e.id, e.data?.bayesLikelihood ?? 0.5])),
  )
  const [showResults, setShowResults] = useState(false)

  const chanceNode = nodes.find(n => n.id === nodeId && n.data.kind === 'chance')
  if (!chanceNode) return null

  const bayesianState = getBayesianState(nodeId, nodes, edges)
  const isValid = evidenceProbability(nodeId, edges, likelihoods) > 0

  const handleApply = () => {
    setEdges(bayesianSwap(nodeId, edges, likelihoods))
    setShowResults(true)
  }

  const handleRestore = () => {
    setEdges(restorePriors(nodeId, edges))
    setShowResults(false)
  }

  const probTotal = probabilitySum(edges, nodeId)
  const isProbValid = Math.abs(probTotal - 1) <= PROBABILITY_TOLERANCE

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(0,0,0,0.7)',
        zIndex: 1100,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backdropFilter: 'blur(4px)',
      }}
      onClick={(e) => { if (e.target === e.currentTarget) onClose() }}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 12,
          width: 520,
          maxWidth: '95vw',
          maxHeight: '90vh',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: '0 25px 80px rgba(0,0,0,0.4)',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: `1px solid ${palette.gray[200]}`,
            background: palette.chance.optimal,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{
              width: 32,
              height: 32,
              background: 'rgba(255,255,255,0.2)',
              borderRadius: '50%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
              <Calculator size={18} color="white" />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: 'white' }}>
                Bayesian Update
              </h2>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: 'rgba(255,255,255,0.8)' }}>
                {chanceNode.data.label}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'rgba(255,255,255,0.8)', padding: 4 }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div style={{ flex: 1, overflowY: 'auto', padding: '20px' }}>
          {!isProbValid && (
            <div style={{
              padding: '12px 16px',
              background: palette.gray[100],
              border: `1px solid ${palette.gray[200]}`,
              borderRadius: 8,
              marginBottom: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
            }}>
              <AlertCircle size={18} color={palette.warning} />
              <span style={{ fontSize: 13, color: palette.gray[700] }}>
                Current probabilities sum to {(probTotal * 100).toFixed(1)}%. Please normalize before applying Bayesian update.
              </span>
            </div>
          )}

          <div style={{ marginBottom: 16 }}>
            <h3 style={{ fontSize: 13, fontWeight: 600, color: palette.gray[700], margin: '0 0 8px' }}>
              Prior Probabilities
            </h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {outgoingEdges.map(edge => {
                const targetNode = nodes.find(n => n.id === edge.target)
                const prior = edge.data?.priorProbability ?? edge.data?.probability ?? 0
                return (
                  <div key={edge.id} style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '10px 12px',
                    background: palette.gray[50],
                    borderRadius: 6,
                    border: `1px solid ${palette.gray[200]}`,
                  }}>
                    <span style={{ fontSize: 13, color: palette.gray[700] }}>
                      {edge.data?.label || targetNode?.data.label || 'Branch'}
                    </span>
                    <span style={{ fontSize: 13, fontWeight: 600, color: palette.chance.optimal }}>
                      {(prior * 100).toFixed(1)}%
                    </span>
                  </div>
                )
              })}
            </div>
          </div>

          <div style={{ marginBottom: 16 }}>
            <h3 style={{ fontSize: 13, fontWeight: 600, color: palette.gray[700], margin: '0 0 8px' }}>
              Likelihoods P(Evidence | Outcome)
            </h3>
            <p style={{ fontSize: 12, color: palette.gray[500], margin: '0 0 12px' }}>
              Enter the probability of observing the evidence given each outcome.
            </p>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {outgoingEdges.map(edge => {
                const targetNode = nodes.find(n => n.id === edge.target)
                const label = edge.data?.label || targetNode?.data.label || 'Branch'
                const value = likelihoods[edge.id] ?? 0.5
                
                return (
                  <div key={edge.id} style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 220px',
                    gap: 12,
                    alignItems: 'center',
                  }}>
                    <label style={{ fontSize: 12, color: palette.gray[600] }}>
                      P(Evidence | {label})
                    </label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.01}
                        value={value}
                        onChange={(e) => setLikelihoods(prev => ({
                          ...prev,
                          [edge.id]: parseFloat(e.target.value)
                        }))}
                        style={{ flex: 1, minWidth: 0 }}
                      />
                      <NumberInput
                        min={0}
                        max={1}
                        step={0.01}
                        value={value}
                        onValueChange={(likelihood) => setLikelihoods(prev => ({ ...prev, [edge.id]: likelihood }))}
                        style={{
                          width: 60,
                          padding: '6px 8px',
                          border: `1px solid ${palette.gray[300]}`,
                          borderRadius: 4,
                          fontSize: 12,
                          textAlign: 'right',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {showResults && bayesianState && (
            <div style={{
              padding: 16,
              background: 'linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%)',
              border: `1px solid ${palette.chance.border}`,
              borderRadius: 8,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
                <CheckCircle size={18} color={palette.chance.optimal} />
                <span style={{ fontSize: 14, fontWeight: 600, color: palette.chance.optimal }}>
                  Posterior Probabilities Calculated
                </span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {bayesianState.branches.map(branch => (
                  <div key={branch.edgeId} style={{
                    display: 'grid',
                    gridTemplateColumns: '1fr 80px 80px',
                    gap: 12,
                    padding: '8px 12px',
                    background: 'white',
                    borderRadius: 6,
                  }}>
                    <span style={{ fontSize: 12, color: palette.gray[700] }}>{branch.label}</span>
                    <span style={{ fontSize: 11, color: palette.gray[500], textAlign: 'right' }}>
                      Prior: {(branch.prior * 100).toFixed(1)}%
                    </span>
                    <span style={{ fontSize: 12, fontWeight: 600, color: palette.chance.optimal, textAlign: 'right' }}>
                      {(branch.posterior * 100).toFixed(1)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '16px 20px',
          borderTop: `1px solid ${palette.gray[200]}`,
          background: palette.gray[50],
          display: 'flex',
          gap: 10,
          justifyContent: 'flex-end',
        }}>
          <button
            onClick={handleRestore}
            disabled={!bayesianState?.branches.some(b => b.prior !== b.posterior)}
            style={{
              padding: '10px 16px',
              background: 'white',
              border: `1px solid ${palette.gray[300]}`,
              borderRadius: 6,
              color: palette.gray[600],
              fontSize: 13,
              fontWeight: 500,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              opacity: !bayesianState?.branches.some(b => b.prior !== b.posterior) ? 0.5 : 1,
            }}
          >
            <RotateCcw size={14} />
            Restore Priors
          </button>
          <button
            onClick={handleApply}
            disabled={!isValid}
            title={isValid ? undefined : 'With these likelihoods the evidence cannot happen'}
            style={{
              padding: '10px 20px',
              background: isValid ? palette.chance.optimal : palette.gray[400],
              border: 'none',
              borderRadius: 6,
              color: 'white',
              fontSize: 13,
              fontWeight: 600,
              cursor: isValid ? 'pointer' : 'not-allowed',
            }}
          >
            Apply Bayesian Update
          </button>
        </div>
      </div>
    </div>
  )
}
