import type { TreeSnapshot } from '../types/tree'
import { parseSnapshot } from './snapshot'

export function exportTree(snapshot: TreeSnapshot): void {
  const json = JSON.stringify(snapshot, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `risktree-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
}

export async function importTree(file: File): Promise<TreeSnapshot> {
  let data: unknown
  try {
    data = JSON.parse(await file.text())
  } catch {
    throw new Error('Failed to parse JSON file')
  }
  return parseSnapshot(data)
}
