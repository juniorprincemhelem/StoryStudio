import type { Scene } from '../types'

export interface AssistantLogEntry {
  status: 'applied' | 'skipped' | 'info'
  text: string
}

export interface AssistantUndoState {
  before: Scene[]
  beforeActive: number
  afterKey: string
  label: string
}
