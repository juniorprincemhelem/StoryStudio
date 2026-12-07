import { Sparkles, WandSparkles } from 'lucide-react'
import type { EditAction, Scene } from '../types'

interface Props {
  assistantInput: string
  setAssistantInput: (value: string) => void
  assistantBusy: boolean
  assistantReply: string
  pendingChanges: EditAction[]
  scenes: Scene[]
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
  setPendingChanges,
  askAssistant,
  applyAssistantChanges,
}: Props) {
  return (
        <div className="assistant-card"><div className="assistant-head"><div className="ai-icon"><Sparkles size={15}/></div><div><strong>Studio assistant</strong><span>Gemini-powered creative partner</span></div><span className="soon">BETA</span></div><p>Ask for story feedback, scene ideas, visual direction or pacing suggestions.</p><form className="assistant-form" onSubmit={e=>{e.preventDefault();void askAssistant()}}><input className="assistant-prompt" value={assistantInput} onChange={e=>setAssistantInput(e.target.value)} placeholder="Ask anything about your story…" aria-label="Ask the Studio assistant"/><button className="assistant-send" type="submit" disabled={assistantBusy || !assistantInput.trim()}>{assistantBusy?'Thinking…':<WandSparkles size={16}/>}</button></form>{assistantReply && <div className="assistant-reply" aria-live="polite">{assistantReply}</div>}
          {pendingChanges.length > 0 && <div className="ai-change-review">
            <div className="ai-change-heading"><strong>Proposed timeline edits</strong><span>{pendingChanges.length} changes</span></div>
            <div className="ai-change-list">{pendingChanges.map((action,index) => {
              const sceneId = 'sceneId' in action ? action.sceneId : undefined
              const scene = sceneId === undefined ? undefined : scenes.find(item => item.id === sceneId)
              const label = action.type === 'set_scene_duration' ? `Duration → ${action.duration}s` : action.type === 'rename_scene' ? `Title → ${action.title}` : action.type === 'update_scene_note' ? `Direction → ${action.note}` : action.type.replace(/_/g, ' ')
              return <div className="ai-change-item" key={`${action.type}-${index}`}>{sceneId !== undefined && <span>Scene {scenes.findIndex(item => item.id === sceneId) + 1}</span>}<strong>{scene?.title ? `${scene.title}: ` : ''}{label}</strong></div>
            })}</div>
            <div className="ai-change-actions"><button type="button" onClick={()=>setPendingChanges([])}>Discard</button><button type="button" onClick={applyAssistantChanges}>Apply changes</button></div>
          </div>}</div>
  )
}
