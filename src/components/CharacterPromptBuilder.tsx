interface CharacterPrompt {
  backgroundHex: string
  reason: string
  avoidColors: string[]
  prompt: string
}

interface Props {
  characterDescription: string
  setCharacterDescription: (value: string) => void
  characterStyle: string
  setCharacterStyle: (value: string) => void
  characterPrompt: CharacterPrompt | null
  setCharacterPrompt: (value: CharacterPrompt | null) => void
  characterPromptBusy: boolean
  setCharacterPromptBusy: (value: boolean) => void
  characterPromptError: string
  setCharacterPromptError: (value: string) => void
}

export function CharacterPromptBuilder({
  characterDescription,
  setCharacterDescription,
  characterStyle,
  setCharacterStyle,
  characterPrompt,
  setCharacterPrompt,
  characterPromptBusy,
  setCharacterPromptBusy,
  characterPromptError,
  setCharacterPromptError,
}: Props) {
  return (
    <div className="inspector-content character-prompt-workspace">
          <div className="section-label">CHARACTER PROMPT BUILDER</div>
          <p className="rig-intro">Describe one character. StoryStudio suggests a cutout-safe background and creates a ready-to-paste image prompt. Nothing is added to your project.</p>
          <div className="field"><label>Character description</label><textarea className="character-prompt-input" value={characterDescription} onChange={e=>setCharacterDescription(e.target.value)} maxLength={500} placeholder="e.g. a pink axolotl with pale pink gills and a cream belly" /></div>
          <div className="field"><label>Optional style line</label><input className="character-prompt-style" value={characterStyle} onChange={e=>setCharacterStyle(e.target.value)} maxLength={300} placeholder="e.g. soft watercolor storybook illustration" /></div>
          <button className="asset-match-button" disabled={characterPromptBusy || !characterDescription.trim()} onClick={async()=>{setCharacterPromptBusy(true);setCharacterPromptError('');setCharacterPrompt(null);try{const response=await fetch('/api/character-prompt',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({description:characterDescription,style:characterStyle})});const result=await response.json();if(!response.ok)throw new Error(result.error||'Could not build the prompt.');setCharacterPrompt(result)}catch(error){setCharacterPromptError(error instanceof Error?error.message:'Could not build the prompt.')}finally{setCharacterPromptBusy(false)}}}>{characterPromptBusy?'Building prompt…':'Build character prompt'}</button>
          {characterPromptError && <p className="character-prompt-error" role="alert">{characterPromptError}</p>}
          {characterPrompt && <div className="character-prompt-result"><div className="character-color-row"><span className="character-color-swatch" style={{background:characterPrompt.backgroundHex}}/><div><strong>{characterPrompt.backgroundHex}</strong><small>Suggested flat background</small></div></div><p>{characterPrompt.reason}</p><small className="character-avoid">Colors to avoid: {characterPrompt.avoidColors.join(', ')}</small><textarea className="character-prompt-output" readOnly value={characterPrompt.prompt}/><button className="sync-apply" onClick={()=>{void navigator.clipboard.writeText(characterPrompt.prompt)}}>Copy image prompt</button><small className="character-prompt-note">Suggestion only · Your project and media are unchanged</small></div>}
        </div>
  )
}
