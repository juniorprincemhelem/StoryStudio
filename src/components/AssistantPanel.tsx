import { Sparkles, WandSparkles } from 'lucide-react'
import type { Asset, EditAction, Scene } from '../types'
import { describeAction } from '../utils/describeAction'
import type { AssistantLogEntry } from '../utils/assistantLog'

interface Props {
  assistantInput: string
  setAssistantInput: (value: string) => void
  assistantBusy: boolean
  assistantReply: string
  pendingChanges: EditAction[]
  scenes: Scene[]
  assets: ReadonlyArray<Pick<Asset, 'id' | 'name'>>
  changeLog: AssistantLogEntry[]
  canUndoEdit: boolean
  undoGeminiEdit: () => void
  autoApply: boolean
  setAutoApply: (value: boolean) => void
  setPendingChanges: (actions: EditAction[]) => void
  askAssistant: () => void
  applyAssistantChanges: () => void
}

export function AssistantPanel({
  assistantInput,
  setAssistantInput,
  assistantBusy,
  assistantReply,
  pendingChanges,
  scenes,
  assets,
  changeLog,
  canUndoEdit,
  undoGeminiEdit,
  autoApply,
  setAutoApply,
  setPendingChanges,
  askAssistant,
  applyAssistantChanges,
}: Props) {
  return (
        <div className="assistant-card"><div className="assistant-head"><div className="ai-icon"><Sparkles size={15}/></div><div><strong>Studio assistant</strong><span>Gemini-powered creative partner</span></div><span className="soon">BETA</span></div><p>Ask for story feedback, scene ideas, visual direction or pacing suggestions.</p>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '8px 0' }}><input type="checkbox" checked={autoApply} onChange={e => setAutoApply(e.target.checked)} />Apply Gemini’s edits automatically</label><form className="assistant-form" onSubmit={e=>{e.preventDefault();void askAssistant()}}><input className="assistant-prompt" value={assistantInput} onChange={e=>setAssistantInput(e.target.value)} placeholder="Ask anything about your story…" aria-label="Ask the Studio assistant"/><button className="assistant-send" type="submit" disabled={assistantBusy || !assistantInput.trim()}>{assistantBusy?'Thinking…':<WandSparkles size={16}/>}</button></form>{assistantReply && <div className="assistant-reply" aria-live="polite">{assistantReply}</div>}
          {pendingChanges.length > 0 && <div className="ai-change-review">
            <div className="ai-change-heading"><strong>Proposed timeline edits</strong><span>{pendingChanges.length} changes</span></div>
            <div className="ai-change-list">{pendingChanges.map((action,index) => <div className="ai-change-item" key={`${action.type}-${index}`}><strong>{describeAction(action, scenes, assets)}</strong></div>)}</div>
            <div className="ai-change-actions"><button type="button" onClick={()=>setPendingChanges([])}>Discard</button><button type="button" onClick={applyAssistantChanges}>Apply changes</button></div>
          </div>}
          {changeLog.length > 0 && <div className="ai-change-review"><div className="ai-change-heading"><strong>Last Gemini edit</strong><span>{changeLog.length} {changeLog.length === 1 ? 'entry' : 'entries'}</span></div><div className="ai-change-list">{changeLog.map((entry, index) => <div className="ai-change-item" key={`${index}-${entry.status}`}><strong>{entry.status === 'applied' ? '✓ ' : entry.status === 'skipped' ? '⚠ ' : ''}{entry.text}</strong></div>)}</div></div>}
          {canUndoEdit && <div className="ai-change-actions"><button type="button" onClick={() => undoGeminiEdit()}>Undo Gemini’s last edit</button></div>}
        </div>
  )
}
