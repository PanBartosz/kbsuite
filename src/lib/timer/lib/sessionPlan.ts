// Pass a one-off YAML session in this tab without creating a planner or library record.
// Use one slot, not a series of stale per-workout keys.
const key = 'kb-wod-launch-v1'
export function stageWorkout(source: string, plannedId?: string, userId?:string) {
  const id = crypto.randomUUID()
  sessionStorage.setItem(key, JSON.stringify({ id, source, plannedId, userId }))
  return id
}

export function stagedWorkout(id: string, userId?:string): {source:string, plannedId?:string} | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (!id || value?.id !== id || (value.userId && value.userId !== userId) || typeof value.source !== 'string') return null
    return { source:value.source, plannedId:typeof value.plannedId === 'string' ? value.plannedId : undefined }
  } catch { return null }
}
