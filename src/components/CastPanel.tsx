import type { SyncScene } from '../types'

export type CastCharacter = { assetId:string; x:number; y:number; scale:number; flipX:boolean }
export type CastBeat = { beatIndex:number; backgroundId:string|null; characters:CastCharacter[]; reason:string }
export type CastResult = { casts:CastBeat[]; summary:string; warnings:string[] }
type CastAsset = { id:string; name:string; url:string; type:string; kind?:'character' }
type Props = { beats:SyncScene[]; assets:CastAsset[]; result:CastResult|null; instructions:string; busy:boolean; canCast:boolean; confirmReplace:boolean; onInstructionsChange:(value:string)=>void; onCast:()=>void; onBackgroundChange:(beatIndex:number,backgroundId:string|null)=>void; onRemoveCharacter:(beatIndex:number,assetId:string)=>void; onBuild:()=>void; onCancelBuild:()=>void }

export function CastPanel({beats,assets,result,instructions,busy,canCast,confirmReplace,onInstructionsChange,onCast,onBackgroundChange,onRemoveCharacter,onBuild,onCancelBuild}:Props) {
  const backgrounds=assets.filter(asset=>asset.type.startsWith('image/') && asset.kind!=='character')
  const characters=assets.filter(asset=>asset.kind==='character')
  return <section className="asset-match-panel cast-panel">
    <div><strong>Cast scenes with reusable assets</strong><span>Reuse backgrounds and place your transparent character PNGs across every narration beat.</span></div>
    <label className="field"><span>Casting instructions (optional)</span><textarea value={instructions} maxLength={1000} rows={2} onChange={event=>onInstructionsChange(event.target.value)} placeholder="e.g. Keep the kitchen background for indoor scenes; place the narrator on the left."/></label>
    <button type="button" className="asset-match-button" onClick={onCast} disabled={!canCast || busy}>{busy ? 'Casting scenes…' : 'Cast scenes (reuse backgrounds + place characters)'}</button>
    {!canCast && <small className="sync-hint">Create a scene plan and import at least one background or character PNG to enable casting.</small>}
    {result && <>
      <p className="asset-match-success">{result.summary}</p>
      {result.warnings.length>0 && <ul className="cast-warnings">{result.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul>}
      <div className="cast-review-list">{beats.map((beat,index)=>{
        const cast=result.casts.find(item=>item.beatIndex===index)
        return <div className="cast-review-row" key={index}>
          <div className="cast-review-heading"><strong>{String(index+1).padStart(2,'0')} · {beat.title}</strong><span>{beat.duration.toFixed(1)}s</span></div>
          <label className="cast-background-field">Background<select className="motion-select" value={cast?.backgroundId ?? ''} onChange={event=>onBackgroundChange(index,event.target.value || null)}>
            <option value="">No background</option>{backgrounds.map(asset=><option key={asset.id} value={asset.id}>{asset.name}</option>)}
          </select></label>
          <div className="cast-character-chips"><span>Characters</span>{cast?.characters.map(character=>{const asset=characters.find(item=>item.id===character.assetId);return <span className="cast-character-chip" key={character.assetId} style={{display:'inline-flex',alignItems:'center',gap:6,border:'1px solid rgba(148,163,184,.35)',borderRadius:999,padding:'3px 8px',margin:'3px 4px 3px 0',fontSize:12}}>{asset?.name ?? 'Missing character'}<button type="button" style={{border:0,background:'transparent',padding:0,cursor:'pointer',fontSize:15,lineHeight:1}} aria-label={'Remove '+(asset?.name ?? 'character')+' from beat '+(index+1)} onClick={()=>onRemoveCharacter(index,character.assetId)}>×</button></span>})}{(!cast?.characters.length) && <small>None assigned</small>}</div>
          <small className="cast-reason">{cast?.reason || 'No casting reason returned.'}</small>
        </div>
      })}</div>
      {confirmReplace ? <div className="cast-confirm"><strong>This replaces the current timeline. You can undo with the Undo button.</strong><div><button type="button" className="sync-discard" onClick={onCancelBuild}>Cancel</button><button type="button" className="sync-apply" onClick={onBuild}>Replace timeline</button></div></div> : <button type="button" className="sync-apply" onClick={onBuild}>Build timeline from casting</button>}
    </>}
  </section>
}
