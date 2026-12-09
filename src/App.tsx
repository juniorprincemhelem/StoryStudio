import { initialScenes, PROJECT_STORAGE_KEY } from './constants'
import { AssistantPanel } from './components/AssistantPanel'
import { CharacterPromptBuilder } from './components/CharacterPromptBuilder'
import { ExportDialog } from './components/ExportDialog'
import { CastPanel, type CastResult } from './components/CastPanel'
import { ChromaKeyDialog } from './components/ChromaKeyDialog'
import { loadSavedProject, openMediaDatabase } from './storage'
import { getCharacterTransformAtTime } from './utils/animation'
import { detectAudioPauses } from './utils/audio'
import { getPacing } from './utils/pacing'
import { smoothBeatOrder } from './utils/order'
import { time } from './utils/time'
import type { MotionPreset, EyeStyle, LookDirection, Easing, CharacterEyeLayer, CharacterLookKeyframe, CharacterTransformKeyframe, CharacterBlinkSettings, CharacterLayer, Scene, SyncScene, AssetMatch, Asset, EditAction, HistorySnapshot, SavedProject } from './types'
import type { AssistantLogEntry, AssistantUndoState } from './utils/assistantLog'
import { describeAction } from './utils/describeAction'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Film, FolderOpen, Images, Layers3, Music2, Play, Pause, Plus, Settings2, Sparkles, Upload, WandSparkles, Clock3, ChevronDown, Search, Trash2, Undo2, Redo2, MoreHorizontal, Scissors, Volume2, MonitorPlay } from 'lucide-react'

function previewAnimation(transition: string | null | undefined, motion: string | null | undefined, durationSeconds: number): string | undefined {
  const parts: string[] = []
  if (transition === 'fade') parts.push('sceneFadeIn .55s ease-out both')
  else if (transition === 'dissolve') parts.push('sceneDissolveIn .7s ease-out both')
  const keyframes: Record<string, string> = {
    'zoom-in': 'storyZoomIn',
    'zoom-out': 'storyZoomOut',
    'pan-left': 'storyPanLeft',
    'pan-right': 'storyPanRight',
    float: 'storyFloat',
  }
  const name = motion ? keyframes[motion] : undefined
  if (name) parts.push(`${name} ${durationSeconds}s ease-in-out infinite alternate`)
  return parts.length ? parts.join(', ') : undefined
}


function App() {
  const [scenes, setScenes] = useState<Scene[]>(() => loadSavedProject()?.scenes ?? initialScenes)
  const [active, setActive] = useState(() => loadSavedProject()?.active ?? 1)
  const [project, setProject] = useState(() => loadSavedProject()?.project ?? 'Untitled story')
  const [exportOpen, setExportOpen] = useState(false)
  const [aspect, setAspect] = useState<'16:9' | '9:16' | '1:1'>(() => {
    try {
      const storedAspect = localStorage.getItem('story-studio-aspect')
      if (storedAspect === '16:9' || storedAspect === '9:16' || storedAspect === '1:1') return storedAspect
    } catch (error) {
      console.error('Could not read StoryStudio aspect setting:', error)
    }
    return '16:9'
  })
  const historyPastRef = useRef<string[]>([])
  const historyFutureRef = useRef<string[]>([])
  const lastHistorySnapshotRef = useRef<string | null>(null)
  const historyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [playbackTime, setPlaybackTime] = useState(0)
  const [blinkStates, setBlinkStates] = useState<Record<string, boolean>>({})
  const [lookTimeInput, setLookTimeInput] = useState('0')
  const [lookDirectionInput, setLookDirectionInput] = useState<LookDirection>('center')
  const [selectedTransformKeyframeId, setSelectedTransformKeyframeId] = useState('')
  const [keyframeListOpen, setKeyframeListOpen] = useState(true)
  const [selectedKeyframeIds, setSelectedKeyframeIds] = useState<string[]>([])
  const keyframeSelectionOwnerRef = useRef('')
  const [confirmClearKeyframes, setConfirmClearKeyframes] = useState(false)
  const keyframeTimelineRef = useRef<HTMLDivElement>(null)
  const keyframeDragRef = useRef<{id:string;pointerId:number}|null>(null)
  const [assets, setAssets] = useState<Asset[]>([])
  const scenesRef = useRef(scenes)
  const activeRef = useRef(active)
  const assetsRef = useRef(assets)
  scenesRef.current = scenes
  activeRef.current = active
  assetsRef.current = assets
  const [mediaView, setMediaView] = useState<'grid'|'list'>('grid')
  const [mediaSearch, setMediaSearch] = useState('')
  const [audioTrack, setAudioTrack] = useState<{name:string; url:string; duration:number; peaks:number[]} | null>(null)
  const [audioStatus, setAudioStatus] = useState('')
  const [silenceMarkers, setSilenceMarkers] = useState<{start:number;end:number;duration:number}[]>([])
  const [scriptText, setScriptText] = useState(() => loadSavedProject()?.scriptText ?? '')
  const [syncPlan, setSyncPlan] = useState<SyncScene[]>(() => loadSavedProject()?.syncPlan ?? [])
  const [syncSummary, setSyncSummary] = useState(() => loadSavedProject()?.syncSummary ?? '')
  const [syncBusy, setSyncBusy] = useState(false)
  const [expandBusy, setExpandBusy] = useState(false)
  const [matchBusy, setMatchBusy] = useState(false)
  const [assetMatches, setAssetMatches] = useState<AssetMatch[]>([])
  const [preSmoothMatches, setPreSmoothMatches] = useState<AssetMatch[] | null>(null)
  const [matchProgress, setMatchProgress] = useState('')
  const [failedMatchBatches, setFailedMatchBatches] = useState<{ batchNumber: number; assetIds: string[] }[]>([])
  const [matchBatchTotal, setMatchBatchTotal] = useState(0)
  const [castInstructions, setCastInstructions] = useState('')
  const [castBusy, setCastBusy] = useState(false)
  const [castResult, setCastResult] = useState<CastResult | null>(null)
  const [castConfirmReplace, setCastConfirmReplace] = useState(false)
  const audioRef = useRef<HTMLAudioElement>(null)
  const visualTrackRef = useRef<HTMLDivElement>(null)
  const motionTrackRef = useRef<HTMLDivElement>(null)
  const [tab, setTab] = useState('Scenes')
  const [selectedCharacterAssetId, setSelectedCharacterAssetId] = useState('')
  const [selectedCharacterLayerId, setSelectedCharacterLayerId] = useState('')
  const [characterDescription, setCharacterDescription] = useState('')
  const [characterStyle, setCharacterStyle] = useState('')
  const [characterPrompt, setCharacterPrompt] = useState<{backgroundHex:string;reason:string;avoidColors:string[];prompt:string}|null>(null)
  const [characterPromptBusy, setCharacterPromptBusy] = useState(false)
  const [characterPromptError, setCharacterPromptError] = useState('')
  const [zoom, setZoom] = useState(100)
  const [assistantInput, setAssistantInput] = useState('')
  const [assistantReply, setAssistantReply] = useState('')
  const [assistantBusy, setAssistantBusy] = useState(false)
  const [autoApplyAssistant, setAutoApplyAssistantState] = useState<boolean>(() => {
    try { return localStorage.getItem('story-studio-assistant-autoapply') !== '0' } catch { return true }
  })
  function setAutoApplyAssistant(value: boolean) {
    setAutoApplyAssistantState(value)
    try { localStorage.setItem('story-studio-assistant-autoapply', value ? '1' : '0') } catch { /* storage unavailable */ }
  }
  const [pendingChanges, setPendingChanges] = useState<EditAction[]>([])
  const [assistantLog, setAssistantLog] = useState<AssistantLogEntry[]>([])
  const [geminiUndo, setGeminiUndo] = useState<AssistantUndoState | null>(null)
  const canUndoGemini = useMemo(() => geminiUndo !== null && JSON.stringify(scenes) === geminiUndo.afterKey, [geminiUndo, scenes])
  const inputRef = useRef<HTMLInputElement>(null)
  const characterInputRef = useRef<HTMLInputElement>(null)
  const chromaInputRef = useRef<HTMLInputElement>(null)
  const [chromaQueue, setChromaQueue] = useState<File[]>([])
  const characterDragRef = useRef<{layerId:string;pointerId:number;startX:number;startY:number;originX:number;originY:number;width:number;height:number;keyframeTime:number}|null>(null)
  const eyeDragRef = useRef<{layerId:string;eyeId:string;pointerId:number;startX:number;startY:number;originX:number;originY:number;width:number;height:number}|null>(null)
  const current = scenes.find(s => s.id === active) ?? scenes[0]
  const currentImage = assets.find(asset => asset.id === current?.image)
  const currentCharacterLayers = (current?.characterLayers ?? []).map(layer => ({ ...layer, asset: assets.find(asset => asset.id === layer.assetId) })).filter(layer => layer.asset?.kind === 'character' || layer.asset?.type === 'image/png')
  const selectedCharacterLayer = currentCharacterLayers.find(layer => layer.id === selectedCharacterLayerId)
  useEffect(() => {
    const owner = selectedCharacterLayerId ? `${active}:${selectedCharacterLayerId}` : `${active}:`
    if (keyframeSelectionOwnerRef.current !== owner) {
      keyframeSelectionOwnerRef.current = owner
      setSelectedKeyframeIds([])
      setSelectedTransformKeyframeId('')
      setConfirmClearKeyframes(false)
    }
  }, [active, selectedCharacterLayerId])
  const sceneStartTime = scenes.slice(0, Math.max(0, scenes.findIndex(scene => scene.id === active))).reduce((sum, scene) => sum + scene.duration, 0)
  const sceneLocalTime = Math.max(0, playbackTime - sceneStartTime)
  const selectedCharacterTransform = selectedCharacterLayer ? getCharacterTransformAtTime(selectedCharacterLayer, sceneLocalTime) : null
  const selectedLook = [...(selectedCharacterLayer?.lookKeyframes ?? [])].filter(item => item.time <= sceneLocalTime).sort((a,b) => a.time-b.time).at(-1)?.direction ?? 'center'
  useEffect(() => {
    try {
      localStorage.setItem('story-studio-aspect', aspect)
    } catch (error) {
      console.error('Could not save StoryStudio aspect setting:', error)
    }
  }, [aspect])
  useEffect(()=>{
    try {
      const saved: SavedProject = { characterRigSchemaVersion: 1, scenes, active, project, scriptText, syncPlan, syncSummary }
      localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(saved))
    } catch (error) {
      console.error('Could not save StoryStudio project:', error)
    }
  }, [scenes, active, project, scriptText, syncPlan, syncSummary])
  const historySnapshot = JSON.stringify({ scenes, project, scriptText, syncPlan, syncSummary, audioTrack: audioTrack ? { name: audioTrack.name, url: audioTrack.url, duration: audioTrack.duration, peaks: audioTrack.peaks } : null } satisfies HistorySnapshot)
  useEffect(() => {
    if (lastHistorySnapshotRef.current === null) {
      lastHistorySnapshotRef.current = historySnapshot
      return
    }
    if (lastHistorySnapshotRef.current === historySnapshot) return
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current)
    historyTimerRef.current = setTimeout(() => {
      if (lastHistorySnapshotRef.current === historySnapshot) return
      historyPastRef.current = [...historyPastRef.current, lastHistorySnapshotRef.current!].slice(-100)
      historyFutureRef.current = []
      lastHistorySnapshotRef.current = historySnapshot
      setCanUndo(historyPastRef.current.length > 0)
      setCanRedo(false)
      historyTimerRef.current = null
    }, 500)
    return () => { if (historyTimerRef.current) clearTimeout(historyTimerRef.current) }
  }, [historySnapshot])
  function flushPendingHistoryEdit() {
    if (historyTimerRef.current) {
      clearTimeout(historyTimerRef.current)
      historyTimerRef.current = null
      const latest = JSON.stringify({ scenes, project, scriptText, syncPlan, syncSummary, audioTrack: audioTrack ? { name: audioTrack.name, url: audioTrack.url, duration: audioTrack.duration, peaks: audioTrack.peaks } : null } satisfies HistorySnapshot)
      if (lastHistorySnapshotRef.current !== latest && lastHistorySnapshotRef.current !== null) {
        historyPastRef.current = [...historyPastRef.current, lastHistorySnapshotRef.current].slice(-100)
        historyFutureRef.current = []
        lastHistorySnapshotRef.current = latest
      }
    }
  }
  function restoreHistorySnapshot(serialized: string) {
    const snapshot = JSON.parse(serialized) as HistorySnapshot
    lastHistorySnapshotRef.current = serialized
    setScenes(snapshot.scenes)
    setProject(snapshot.project)
    setScriptText(snapshot.scriptText)
    setSyncPlan(snapshot.syncPlan)
    setSyncSummary(snapshot.syncSummary)
    setAudioTrack(snapshot.audioTrack ? { ...snapshot.audioTrack } : null)
    const safeSceneId = snapshot.scenes.some(scene => scene.id === active) ? active : snapshot.scenes[0]?.id
    if (safeSceneId !== undefined) setActive(safeSceneId)
    const layerExists = snapshot.scenes.some(scene => scene.id === safeSceneId && (scene.characterLayers ?? []).some(layer => layer.id === selectedCharacterLayerId))
    if (!layerExists) setSelectedCharacterLayerId('')
    const restoredDuration = snapshot.audioTrack?.duration ?? snapshot.scenes.reduce((sum, scene) => sum + scene.duration, 0)
    const restoredTime = Math.max(0, Math.min(restoredDuration, playbackTime))
    setPlaybackTime(restoredTime)
    if (audioRef.current && snapshot.audioTrack) audioRef.current.currentTime = restoredTime
    let elapsed = 0
    for (let index = 0; index < snapshot.scenes.length; index++) {
      const scene = snapshot.scenes[index]
      if (restoredTime < elapsed + scene.duration || index === snapshot.scenes.length - 1) {
        setActive(scene.id)
        break
      }
      elapsed += scene.duration
    }
  }
  function undoEdit() {
    flushPendingHistoryEdit()
    const previous = historyPastRef.current.pop()
    if (!previous) return
    if (lastHistorySnapshotRef.current) historyFutureRef.current = [...historyFutureRef.current, lastHistorySnapshotRef.current].slice(-100)
    restoreHistorySnapshot(previous)
    setCanUndo(historyPastRef.current.length > 0)
    setCanRedo(historyFutureRef.current.length > 0)
  }
  function redoEdit() {
    flushPendingHistoryEdit()
    const next = historyFutureRef.current.pop()
    if (!next) return
    if (lastHistorySnapshotRef.current) historyPastRef.current = [...historyPastRef.current, lastHistorySnapshotRef.current].slice(-100)
    restoreHistorySnapshot(next)
    setCanUndo(historyPastRef.current.length > 0)
    setCanRedo(historyFutureRef.current.length > 0)
  }
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return
      const target = event.target as HTMLElement | null
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return
      event.preventDefault()
      if (event.shiftKey) redoEdit()
      else undoEdit()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])
  const total = useMemo(() => Math.max(scenes.reduce((n, s) => n + s.duration, 0), audioTrack?.duration ?? 0), [scenes, audioTrack])
  useEffect(() => {
    if (!playing) { setBlinkStates({}); return }
    let cancelled = false
    const timers: ReturnType<typeof setTimeout>[] = []
    const activeLayers = scenes.flatMap(scene => (scene.characterLayers ?? []).filter(layer => layer.blink?.enabled !== false && (layer.eyeLayers ?? []).length).map(layer => ({ id: layer.id, settings: layer.blink ?? { enabled: true, intervalMinSeconds: 2.5, intervalMaxSeconds: 5, durationSeconds: 0.12 } })))
    activeLayers.forEach(({id,settings}) => {
      const min = Math.max(0.5, Math.min(settings.intervalMinSeconds || 2.5, settings.intervalMaxSeconds || 5))
      const max = Math.max(min, settings.intervalMaxSeconds || 5)
      const schedule = () => {
        const delay = (min + Math.random()*(max-min))*1000
        timers.push(setTimeout(() => {
          if (cancelled) return
          setBlinkStates(current => ({...current,[id]:true}))
          timers.push(setTimeout(() => { if (!cancelled) setBlinkStates(current => ({...current,[id]:false})); schedule() }, Math.max(60, (settings.durationSeconds || 0.12)*1000)))
        }, delay))
      }
      schedule()
    })
    return () => { cancelled = true; timers.forEach(clearTimeout) }
  }, [playing, scenes])
  useEffect(()=>{
    const sceneIndex = Math.max(0, scenes.findIndex(scene => scene.id === active))
    const scene = scenes[sceneIndex]
    if (!scene) return
    const sceneStart = scenes.slice(0, sceneIndex).reduce((sum, item) => sum + item.duration, 0)
    const localTime = audioTrack ? Math.max(0, Math.min(scene.duration, playbackTime - sceneStart)) : 0
    const sceneOffset = scenes.slice(0, sceneIndex).reduce((sum, item) => sum + Math.max(82, item.duration * zoom * .35) + 4, 0)
    const sceneWidth = Math.max(82, scene.duration * zoom * .35)
    const playheadX = 8 + sceneOffset + (localTime / Math.max(.01, scene.duration)) * sceneWidth
    ;[visualTrackRef.current, motionTrackRef.current].forEach(track => {
      if (!track) return
      const margin = Math.min(48, track.clientWidth * .2)
      const visibleLeft = track.scrollLeft + margin
      const visibleRight = track.scrollLeft + track.clientWidth - margin
      if (playheadX < visibleLeft || playheadX > visibleRight) {
        const nextLeft = Math.max(0, playheadX - track.clientWidth * .35)
        track.scrollTo({ left: nextLeft, behavior: playing ? 'auto' : 'smooth' })
      }
    })
  }, [active, playbackTime, playing, scenes, audioTrack, zoom])
  function syncToAudioTime(value?: number) {
    const audio=audioRef.current
    const now=Math.max(0,Math.min(audioTrack?.duration ?? total,value ?? audio?.currentTime ?? 0))
    setPlaybackTime(now)
    let elapsed=0
    for(let index=0;index<scenes.length;index++){
      const scene=scenes[index]
      const end=elapsed+scene.duration
      if(now < end || index===scenes.length-1){setActive(scene.id);break}
      elapsed=end
    }
  }
  useEffect(()=>{
    const audio=audioRef.current
    if(!audio || !audioTrack) return
    const update=(event?: Event)=>{
      // A queued timeupdate can arrive just after pausing for a character drag.
      // Ignore it while paused or while dragging so stale audio time cannot switch scenes.
      if (characterDragRef.current || (event?.type === 'timeupdate' && audio.paused)) return
      syncToAudioTime(audio.currentTime)
    }
    audio.addEventListener('timeupdate',update)
    audio.addEventListener('seeking',update)
    audio.addEventListener('seeked',update)
    audio.addEventListener('loadedmetadata',update)
    return ()=>{
      audio.removeEventListener('timeupdate',update)
      audio.removeEventListener('seeking',update)
      audio.removeEventListener('seeked',update)
      audio.removeEventListener('loadedmetadata',update)
    }
  },[audioTrack,scenes])

  useEffect(() => {
    if (!playing || !audioTrack) return
    let frame = 0
    const tick = () => {
      const audio = audioRef.current
      if (!audio) return
      syncToAudioTime(audio.currentTime)
      if (!audio.paused && !audio.ended) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, audioTrack, scenes])
  function addScene() { const id = Math.max(0, ...scenes.map(s => s.id)) + 1; setScenes([...scenes, {id, title:`New scene ${id}`, duration:5, color:['#394c66','#5a4055','#435b52'][id%3], note:'Add your scene description'}]); setActive(id) }
  async function analyseAudio(file: File, persist=true) {
    setAudioStatus(persist ? 'Saving narration…' : 'Restoring narration…')
    const AudioContextClass = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AudioContextClass) throw new Error('Audio analysis is not supported in this browser.')
    const context = new AudioContextClass()
    try {
      const buffer = await context.decodeAudioData(await file.arrayBuffer())
      const samples = buffer.getChannelData(0)
      const peaks = Array.from({length:120},(_,i)=>{
        const start=Math.floor(i*samples.length/120), end=Math.max(start+1,Math.floor((i+1)*samples.length/120))
        let sum=0, count=0
        for(let j=start;j<end;j+=4){sum+=samples[j]*samples[j];count++}
        return Math.max(0.08,Math.min(1,Math.sqrt(sum/Math.max(1,count))))
      })
      // Conservative pause detection: flag only sustained low-energy regions.
      setSilenceMarkers(detectAudioPauses(buffer,samples))
      if(persist) {
        const db=await openMediaDatabase()
        try {
          await new Promise<void>((resolve,reject)=>{
            const tx=db.transaction('audio','readwrite')
            tx.objectStore('audio').put({blob:file,name:file.name,type:file.type},'voiceover')
            tx.oncomplete=()=>resolve()
            tx.onerror=()=>reject(tx.error || new Error('Narration could not be saved.'))
            tx.onabort=()=>reject(tx.error || new Error('Narration save was interrupted.'))
          })
        } finally { db.close() }
      }
      setAudioTrack({name:file.name,url:URL.createObjectURL(file),duration:buffer.duration,peaks})
      setAudioStatus(persist ? 'Narration saved in this browser' : 'Narration restored from this browser')
    } finally { await context.close() }
  }
  useEffect(()=>{
    let cancelled=false
    async function restoreNarration(){
      try {
        const db=await openMediaDatabase()
        let saved:{blob:Blob;name:string;type?:string}|undefined
        try {
          saved=await new Promise((resolve,reject)=>{
            const request=db.transaction('audio','readonly').objectStore('audio').get('voiceover')
            request.onsuccess=()=>resolve(request.result)
            request.onerror=()=>reject(request.error)
          })
        } finally { db.close() }
        if(cancelled) return
        if(saved?.blob) await analyseAudio(new File([saved.blob],saved.name || 'Narration',{type:saved.type || saved.blob.type}),false)
        else setAudioStatus('No saved narration found in this browser')
      } catch(error) {
        if(!cancelled) setAudioStatus(error instanceof Error ? error.message : 'Could not restore narration')
      }
    }
    void restoreNarration()
    return ()=>{cancelled=true}
  },[])
  useEffect(()=>{
    let cancelled=false
    async function restoreMedia(){
      let db: IDBDatabase | undefined
      try {
        db=await openMediaDatabase()
        const saved:{id:string;blob:Blob;name:string;type:string;kind?:string}[]=await new Promise((resolve,reject)=>{
          const request=db!.transaction('images','readonly').objectStore('images').getAll()
          request.onsuccess=()=>resolve(request.result || [])
          request.onerror=()=>reject(request.error)
        })
        if(cancelled)return
        setAssets(saved.filter(item=>item.blob instanceof Blob).map(item=>({id:item.id,name:item.name,url:URL.createObjectURL(item.blob),type:item.type || item.blob.type,kind:item.kind === 'character' ? 'character' as const : undefined})))
      } catch(error) { console.error('Could not restore media library:',error) }
      finally { db?.close() }
    }
    void restoreMedia()
    return ()=>{cancelled=true}
  },[])
  async function importFiles(files: FileList | null) {
    if(!files)return
    const selected=Array.from(files)
    const media=selected.filter(file=>file.type.startsWith('image/') || file.type.startsWith('video/'))
    if(media.length){
      let db: IDBDatabase | undefined
      try {
        db=await openMediaDatabase()
        const savedAssets=await Promise.all(media.map(async(file,index)=>{
          const id='media-'+Date.now()+'-'+index+'-'+Math.random().toString(36).slice(2,8)
          await new Promise<void>((resolve,reject)=>{
            const tx=db!.transaction('images','readwrite')
            tx.objectStore('images').put({id,blob:file,name:file.name,type:file.type},id)
            tx.oncomplete=()=>resolve()
            tx.onerror=()=>reject(tx.error || new Error('Media could not be saved.'))
            tx.onabort=()=>reject(tx.error || new Error('Media save was interrupted.'))
          })
          return {id,name:file.name,url:URL.createObjectURL(file),type:file.type}
        }))
        setAssets(a=>[...a,...savedAssets])
      } catch(error) { setAssistantReply(error instanceof Error?error.message:'Could not save imported media.') }
      finally { db?.close() }
    }
    const audio=selected.find(file=>file.type.startsWith('audio/'))
    if(audio)void analyseAudio(audio).catch(error=>{setAudioStatus(error instanceof Error?error.message:'Could not save narration');setAssistantReply(error instanceof Error?error.message:'Could not read this audio file.')})
  }
  async function saveCharacterAsset(blob: Blob, name: string) {
    const db = await openMediaDatabase()
    try {
      const id = 'character-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8)
      const png = new File([blob], name, { type: 'image/png' })
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('images', 'readwrite')
        tx.objectStore('images').put({ id, blob: png, name, type: 'image/png', kind: 'character' }, id)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error || new Error('Character PNG could not be saved.'))
        tx.onabort = () => reject(tx.error || new Error('Character PNG import was interrupted.'))
      })
      const asset = { id, name, url: URL.createObjectURL(png), type: 'image/png', kind: 'character' as const }
      setAssets(existing => [...existing, asset])
      setSelectedCharacterAssetId(id)
      return asset
    } finally { db.close() }
  }
  async function importCharacterFiles(files: FileList | null) {
    if (!files?.length) return
    const pngs = Array.from(files).filter(file => file.type === 'image/png' || file.name.toLowerCase().endsWith('.png'))
    if (!pngs.length) { setAssistantReply('Please choose a transparent PNG character image.'); return }
    try {
      const imported = await Promise.all(pngs.map(file => saveCharacterAsset(file, file.name)))
      setAssistantReply(`${imported.length} character PNG${imported.length === 1 ? '' : 's'} imported. Original PNG bytes and transparency are preserved.`)
    } catch (error) { setAssistantReply(error instanceof Error ? error.message : 'Could not import character PNG.') }
    finally { if (characterInputRef.current) characterInputRef.current.value = '' }
  }
  function openChromaKeyFiles(files: FileList | null) {
    if (!files?.length) return
    const accepted = Array.from(files).filter(file => ['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    if (!accepted.length) { setAssistantReply('Choose PNG, JPEG or WebP images.'); return }
    setChromaQueue(accepted)
    if (chromaInputRef.current) chromaInputRef.current.value = ''
  }

  function seekToSceneTime(time: number) {
    const next = sceneStartTime + Math.max(0, Math.min(current?.duration ?? 0, time))
    if (audioTrack && audioRef.current) { audioRef.current.currentTime = next; syncToAudioTime(next) }
    else setPlaybackTime(next)
  }
  function addTransformKeyframe() {
    if (!selectedCharacterLayer || !current) return
    const time = Math.max(0, Math.min(current.duration, sceneLocalTime))
    const transform = getCharacterTransformAtTime(selectedCharacterLayer, time)
    const existing = (selectedCharacterLayer.keyframes ?? []).find(frame => Math.abs(frame.time - time) <= 0.1)
    const record: CharacterTransformKeyframe = { id: existing?.id ?? 'transform-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), time: Number(time.toFixed(3)), ...transform, easing: existing?.easing ?? 'ease-in-out' }
    const frames = (selectedCharacterLayer.keyframes ?? []).filter(frame => frame.id !== existing?.id)
    updateCharacterLayer(selectedCharacterLayer.id, { keyframes: [...frames, record].sort((left, right) => left.time - right.time) })
    setSelectedTransformKeyframeId(record.id)
  }
  function updateTransformKeyframe(id: string, patch: Partial<CharacterTransformKeyframe>) {
    if (!selectedCharacterLayer) return
    const duration = Math.max(0, current?.duration ?? 30)
    const frames = (selectedCharacterLayer.keyframes ?? []).map(frame => {
      if (frame.id !== id) return frame
      const requestedTime = patch.time === undefined || !Number.isFinite(patch.time) ? frame.time : patch.time
      const safeTime = Math.round(Math.max(0, Math.min(duration, requestedTime)) * 1000) / 1000
      return { ...frame, ...patch, time: safeTime }
    }).sort((left, right) => left.time - right.time || left.id.localeCompare(right.id))
    updateCharacterLayer(selectedCharacterLayer.id, { keyframes: frames })
  }
  function simplifyCharacterKeyframes() {
    if (!selectedCharacterLayer) return
    const original = [...(selectedCharacterLayer.keyframes ?? [])].sort((a,b) => a.time-b.time)
    if (original.length < 2) return
    const merged: CharacterTransformKeyframe[] = []
    for (const frame of original) {
      const previous = merged[merged.length - 1]
      if (previous && frame.time - previous.time < 0.1) merged[merged.length - 1] = frame
      else merged.push(frame)
    }
    const simplified = merged.filter((frame,index) => {
      if (index === 0) return true
      const previous = merged[index - 1]
      return !(Math.abs(frame.x-previous.x) <= 0.5 && Math.abs(frame.y-previous.y) <= 0.5 && Math.abs(frame.scale-previous.scale) <= 0.5 && Math.abs(frame.rotation-previous.rotation) <= 0.5)
    })
    if (simplified.length !== original.length) {
      updateCharacterLayer(selectedCharacterLayer.id, { keyframes: simplified })
      if (selectedTransformKeyframeId && !simplified.some(frame => frame.id === selectedTransformKeyframeId)) setSelectedTransformKeyframeId(simplified.at(-1)?.id ?? '')
      setSelectedKeyframeIds([])
    }
  }
  function removeTransformKeyframe(id: string) {
    if (!selectedCharacterLayer) return
    updateCharacterLayer(selectedCharacterLayer.id, { keyframes: (selectedCharacterLayer.keyframes ?? []).filter(frame => frame.id !== id) })
    if (selectedTransformKeyframeId === id) setSelectedTransformKeyframeId('')
  }
  function toggleKeyframeSelection(id: string) {
    setSelectedKeyframeIds(existing => existing.includes(id) ? existing.filter(item => item !== id) : [...existing, id])
  }
  function deleteSelectedKeyframes() {
    if (!selectedCharacterLayer || !selectedKeyframeIds.length) return
    const remaining = (selectedCharacterLayer.keyframes ?? []).filter(frame => !selectedKeyframeIds.includes(frame.id))
    updateCharacterLayer(selectedCharacterLayer.id, { keyframes: remaining })
    if (selectedTransformKeyframeId && selectedKeyframeIds.includes(selectedTransformKeyframeId)) setSelectedTransformKeyframeId('')
    setSelectedKeyframeIds([])
  }
  function clearCharacterKeyframes() {
    if (!selectedCharacterLayer) return
    updateCharacterLayer(selectedCharacterLayer.id, { keyframes: [] })
    setSelectedTransformKeyframeId('')
    setSelectedKeyframeIds([])
    setConfirmClearKeyframes(false)
    keyframeDragRef.current = null
  }
  function beginKeyframeDrag(event: React.PointerEvent<HTMLButtonElement>, id: string) {
    event.preventDefault(); event.stopPropagation()
    setSelectedTransformKeyframeId(id)
    keyframeDragRef.current = { id, pointerId: event.pointerId }
    keyframeTimelineRef.current?.setPointerCapture(event.pointerId)
  }
  function moveKeyframeDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = keyframeDragRef.current, lane = keyframeTimelineRef.current
    if (!drag || drag.pointerId !== event.pointerId || !lane || !current) return
    const rect = lane.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / Math.max(1, rect.width)))
    updateTransformKeyframe(drag.id, { time: Number((ratio * current.duration).toFixed(2)) })
  }
  function endKeyframeDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (keyframeDragRef.current?.pointerId === event.pointerId) keyframeDragRef.current = null
  }
  function selectTimelineKeyframe(sceneId: number, layerId: string, frame: CharacterTransformKeyframe) {
    const sceneIndex = scenes.findIndex(scene => scene.id === sceneId)
    const sceneStart = scenes.slice(0, Math.max(0, sceneIndex)).reduce((sum, scene) => sum + scene.duration, 0)
    const absoluteTime = sceneStart + frame.time
    setActive(sceneId)
    setSelectedCharacterLayerId(layerId)
    setSelectedTransformKeyframeId(frame.id)
    if (audioTrack && audioRef.current) {
      audioRef.current.currentTime = absoluteTime
      syncToAudioTime(absoluteTime)
    } else {
      setPlaybackTime(absoluteTime)
    }
  }
  function getLayerLookDirection(layer: CharacterLayer): LookDirection {
    return [...(layer.lookKeyframes ?? [])].filter(item => item.time <= sceneLocalTime).sort((a,b) => a.time-b.time).at(-1)?.direction ?? 'center'
  }
  function updateCharacterLayer(layerId: string, patch: Partial<CharacterLayer>, keyframeTime = sceneLocalTime) {
    const transformKeys = ['x','y','scale','rotation'] as const
    const hasTransformEdit = transformKeys.some(key => patch[key] !== undefined)
    setScenes(existing => existing.map(scene => scene.id === active ? {
      ...scene,
      characterLayers: (scene.characterLayers ?? []).map(layer => {
        if (layer.id !== layerId) return layer
        const frames = layer.keyframes ?? []
        if (hasTransformEdit && frames.length && keyframeTime >= Math.min(...frames.map(frame => frame.time))) {
          const currentTransform = getCharacterTransformAtTime(layer, keyframeTime)
          const nextTransform = { ...currentTransform, ...Object.fromEntries(transformKeys.filter(key => patch[key] !== undefined).map(key => [key, patch[key]])) } as Pick<CharacterLayer,'x'|'y'|'scale'|'rotation'>
          const nearby = frames.find(frame => Math.abs(frame.time-keyframeTime) <= 0.1)
          const nextFrame: CharacterTransformKeyframe = { id: nearby?.id ?? 'transform-' + Date.now(), time: Number(keyframeTime.toFixed(3)), ...nextTransform, easing: nearby?.easing ?? 'ease-in-out' }
          return { ...layer, keyframes: [...frames.filter(frame => frame.id !== nearby?.id), nextFrame].sort((left,right)=>left.time-right.time) }
        }
        return { ...layer, ...patch }
      })
    } : scene))
  }
  function addCharacterLayer() {
    const asset = assets.find(item => item.id === selectedCharacterAssetId && item.kind === 'character')
    if (!asset) { setAssistantReply('Import or select a character PNG first.'); return }
    const layer: CharacterLayer = { id: 'layer-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), assetId: asset.id, x: 50, y: 52, scale: 150, rotation: 0, flipX: false, eyeLayers: [], eyeSpacing: 12, blink: { enabled: true, intervalMinSeconds: 2.5, intervalMaxSeconds: 5, durationSeconds: 0.12 }, lookKeyframes: [], keyframes: [] }
    setScenes(existing => existing.map(scene => scene.id === active ? { ...scene, characterLayers: [...(scene.characterLayers ?? []), layer] } : scene))
    setSelectedCharacterLayerId(layer.id)
    setAssistantReply(`${asset.name} added to Scene ${scenes.findIndex(scene => scene.id === active) + 1}.`)
  }
  function assignImageToScene(id:string) {
    const asset = assets.find(item => item.id === id)
    if (asset?.kind === 'character') {
      setSelectedCharacterAssetId(id)
      const layer: CharacterLayer = { id: 'layer-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6), assetId: id, x: 50, y: 52, scale: 150, rotation: 0, flipX: false, eyeLayers: [], eyeSpacing: 12, blink: { enabled: true, intervalMinSeconds: 2.5, intervalMaxSeconds: 5, durationSeconds: 0.12 }, lookKeyframes: [], keyframes: [] }
      setScenes(existing => existing.map(scene => scene.id === active ? { ...scene, characterLayers: [...(scene.characterLayers ?? []), layer] } : scene))
      setSelectedCharacterLayerId(layer.id)
      setAssistantReply(`${asset.name} added as a character layer.`)
      return
    }
    setScenes(existing=>existing.map(scene=>scene.id===active?{...scene,image:id}:scene))
    setAssistantReply('Image assigned as the scene background.')
  }
  function beginCharacterDrag(event: React.PointerEvent<HTMLDivElement>, layer: CharacterLayer, stage: HTMLDivElement) {
    event.preventDefault(); event.stopPropagation()
    const rect = stage.getBoundingClientRect()
    const keyframeTime = Math.max(0, Math.min(current?.duration ?? 0, sceneLocalTime))
    if (audioRef.current && !audioRef.current.paused) audioRef.current.pause()
    setPlaying(false)
    characterDragRef.current = { layerId: layer.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: layer.x, originY: layer.y, width: rect.width, height: rect.height, keyframeTime }
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelectedCharacterLayerId(layer.id)
  }
  function moveCharacterDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = characterDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    updateCharacterLayer(drag.layerId, { x: Math.max(0, Math.min(100, drag.originX + (event.clientX - drag.startX) / drag.width * 100)), y: Math.max(0, Math.min(100, drag.originY + (event.clientY - drag.startY) / drag.height * 100)) }, drag.keyframeTime)
  }
  function endCharacterDrag(event: React.PointerEvent<HTMLDivElement>) {
    if (characterDragRef.current?.pointerId === event.pointerId) characterDragRef.current = null
    if (eyeDragRef.current?.pointerId === event.pointerId) eyeDragRef.current = null
  }
  function beginEyeDrag(event: React.PointerEvent<HTMLDivElement>, layerId: string, eye: CharacterEyeLayer, stage: HTMLDivElement) {
    event.preventDefault(); event.stopPropagation()
    const rect = stage.getBoundingClientRect()
    eyeDragRef.current = { layerId, eyeId: eye.id, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: eye.x, originY: eye.y, width: rect.width * 0.28 * ((currentCharacterLayers.find(layer => layer.id === layerId)?.scale ?? 100) / 100), height: rect.height }
    event.currentTarget.setPointerCapture(event.pointerId)
    setSelectedCharacterLayerId(layerId)
  }
  function moveEyeDrag(event: React.PointerEvent<HTMLDivElement>) {
    const drag = eyeDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    setScenes(existing => existing.map(scene => scene.id === active ? { ...scene, characterLayers: (scene.characterLayers ?? []).map(layer => layer.id === drag.layerId ? { ...layer, eyeLayers: (layer.eyeLayers ?? []).map(eye => eye.id === drag.eyeId ? { ...eye, x: Math.max(0, Math.min(100, drag.originX + (event.clientX-drag.startX)/Math.max(1,drag.width)*100)), y: Math.max(0, Math.min(100, drag.originY + (event.clientY-drag.startY)/Math.max(1,drag.height)*100)) } : eye) } : layer) } : scene))
  }
  function addEyeLayer() {
    if (!selectedCharacterLayer) return
    const eyes = selectedCharacterLayer.eyeLayers ?? []
    if (eyes.length >= 8) return
    const eye: CharacterEyeLayer = { id: 'eye-' + Date.now() + '-' + Math.random().toString(36).slice(2,6), x: eyes.length % 2 ? 57 : 43, y: 29 + Math.floor(eyes.length/2)*9, width: 9, height: 12, rotation: 0, style: 'round' }
    updateCharacterLayer(selectedCharacterLayer.id, { eyeLayers: [...eyes, eye] })
  }
  function updateEyeLayer(eyeId: string, patch: Partial<CharacterEyeLayer>) {
    if (!selectedCharacterLayer) return
    updateCharacterLayer(selectedCharacterLayer.id, { eyeLayers: (selectedCharacterLayer.eyeLayers ?? []).map(eye => eye.id === eyeId ? { ...eye, ...patch } : eye) })
  }
  function addLookKeyframe() {
    if (!selectedCharacterLayer) return
    const time = Math.max(0, Number(lookTimeInput) || 0)
    const records = (selectedCharacterLayer.lookKeyframes ?? []).filter(item => Math.abs(item.time-time) > 0.001)
    updateCharacterLayer(selectedCharacterLayer.id, { lookKeyframes: [...records, { id: 'look-' + Date.now(), time, direction: lookDirectionInput }].sort((a,b)=>a.time-b.time) })
  }
  async function deleteMedia(id:string) {
    const item=assets.find(asset=>asset.id===id)
    if(!item || !window.confirm(`Delete "${item.name}" from the media library?`))return
    try {
      const db=await openMediaDatabase()
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('images','readwrite')
        tx.objectStore('images').delete(id)
        tx.oncomplete=()=>resolve()
        tx.onerror=()=>reject(tx.error || new Error('Could not delete media.'))
        tx.onabort=()=>reject(tx.error || new Error('Media deletion was interrupted.'))
      })
      db.close()
      URL.revokeObjectURL(item.url)
      setAssets(existing=>existing.filter(asset=>asset.id!==id))
      setScenes(existing=>existing.map(scene=>({...scene,image:scene.image===id?undefined:scene.image,characterLayers:(scene.characterLayers ?? []).filter(layer=>layer.assetId!==id)})))
      setAssistantReply('Media deleted from the library.')
    } catch(error) { setAssistantReply(error instanceof Error?error.message:'Could not delete media.') }
  }
  async function deleteAllMedia() {
    if(!assets.length || !window.confirm(`Delete all ${assets.length} media files? This cannot be undone.`))return
    try {
      const db=await openMediaDatabase()
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction('images','readwrite')
        tx.objectStore('images').clear()
        tx.oncomplete=()=>resolve()
        tx.onerror=()=>reject(tx.error || new Error('Could not clear media library.'))
        tx.onabort=()=>reject(tx.error || new Error('Media deletion was interrupted.'))
      })
      db.close()
      assets.forEach(item=>URL.revokeObjectURL(item.url))
      setAssets([])
      setScenes(existing=>existing.map(scene=>({...scene,image:undefined,characterLayers:[]})))
      setAssistantReply('All media deleted from the library.')
    } catch(error) { setAssistantReply(error instanceof Error?error.message:'Could not clear media library.') }
  }
  async function analyseScript() {
    if (!audioTrack) { setAssistantReply('Import your narration before analysing the script.'); return }
    if (!scriptText.trim()) { setAssistantReply('Paste your narration script into the script box first.'); return }
    if (syncBusy) return
    setSyncBusy(true)
    setSyncPlan([])
    setSyncSummary('')
    setAssistantReply('')
    try {
      const response = await fetch('/api/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ script: scriptText, duration: audioTrack.duration }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not create the scene plan.')
      if (!Array.isArray(data.scenes) || !data.scenes.length) throw new Error('The AI did not return any scenes.')
      setSyncPlan(data.scenes)
      setSyncSummary(data.summary || 'Your narration has been mapped into visual beats.')
    } catch (error) {
      setAssistantReply(error instanceof Error ? error.message : 'Script analysis failed. Please try again.')
    } finally {
      setSyncBusy(false)
    }
  }
  async function expandShots() {
    if (!syncPlan.length || expandBusy) return
    setExpandBusy(true)
    setAssistantReply('')
    try {
      const response = await fetch('/api/expand', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenes: syncPlan }) })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Could not expand the shot list.')
      if (!Array.isArray(data.scenes) || !data.scenes.length) throw new Error('The AI did not return expanded shots.')
      setSyncPlan(data.scenes)
      setSyncSummary((data.summary || 'Visual beats expanded into camera shots.') + ' Review framing and asset notes before applying.')
    } catch (error) { setAssistantReply(error instanceof Error ? error.message : 'Shot expansion failed. Please try again.') }
    finally { setExpandBusy(false) }
  }
  async function makeAssetThumbnail(asset:{id:string;name:string;url:string;type:string}, neutralBackground=false, maxDimension=640) {
    const response=await fetch(asset.url)
    const blob=await response.blob()
    const bitmap=await createImageBitmap(blob)
    const canvas=document.createElement('canvas')
    const scale=Math.min(1,maxDimension/Math.max(bitmap.width,bitmap.height))
    canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    const context=canvas.getContext('2d')
    if(!context) throw new Error('Could not prepare image previews.')
    if(neutralBackground){context.fillStyle='#4b4b4b';context.fillRect(0,0,canvas.width,canvas.height)}
    context.drawImage(bitmap,0,0,canvas.width,canvas.height)
    const aspectRatio=bitmap.width/bitmap.height
    bitmap.close()
    return {id:asset.id,name:asset.name,mimeType:'image/jpeg',data:canvas.toDataURL('image/jpeg',0.72).split(',')[1],aspectRatio}
  }
  async function matchFlowImages() {
    const imageAssets=assets.filter(asset=>asset.type.startsWith('image/') && asset.kind !== 'character')
    if(!syncPlan.length || !imageAssets.length || matchBusy) return
    const retrying=failedMatchBatches.length>0
    if(!retrying) setPreSmoothMatches(null)
    setMatchBusy(true)
    setAssistantReply('')
    setMatchProgress('')
    try {
      const imageIds=new Set(imageAssets.map(asset=>asset.id))
      const validExisting=assetMatches.filter(item=>imageIds.has(item.assetId)&&Number.isInteger(item.beatIndex)&&item.beatIndex>=0&&item.beatIndex<syncPlan.length)
      let completed=[...validExisting]
      setAssetMatches(completed)
      const completedIds=new Set(completed.map(item=>item.assetId))
      const assetsById=new Map(imageAssets.map(asset=>[asset.id,asset]))
      const totalBatches=retrying ? (matchBatchTotal || Math.ceil(imageAssets.length/8)) : Math.ceil(imageAssets.length/8)
      if(!retrying) setMatchBatchTotal(totalBatches)
      const batches=retrying
        ? failedMatchBatches.map(batch=>({batchNumber:batch.batchNumber,assets:batch.assetIds.filter(id=>assetsById.has(id)&&!completedIds.has(id)).map(id=>assetsById.get(id)!).filter(Boolean)})).filter(batch=>batch.assets.length>0)
        : Array.from({length:totalBatches},(_,index)=>({batchNumber:index+1,assets:imageAssets.slice(index*8,index*8+8).filter(asset=>!completedIds.has(asset.id))})).filter(batch=>batch.assets.length>0)
      const failed:{batchNumber:number;assetIds:string[]}[]=[]
      const failedMessages:string[]=[]
      for(const batchGroup of batches){
        const batchNumber=batchGroup.batchNumber
        const batch=batchGroup.assets
        setMatchProgress(`${retrying?'Retrying':'Matching'} batch ${batchNumber} of ${totalBatches}`)
        try {
          const prepared=await Promise.all(batch.map(asset=>makeAssetThumbnail(asset)))
          const first=imageAssets.findIndex(asset=>asset.id===batch[0].id)
          const last=imageAssets.findIndex(asset=>asset.id===batch[batch.length-1].id)
          const response=await fetch('/api/match-assets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({assets:prepared,beats:syncPlan.map(({title,note,scriptExcerpt})=>({title,note,scriptExcerpt})),position:{first,last,total:imageAssets.length}})})
          const data=await response.json().catch(()=>({}))
          if(!response.ok) throw new Error(data.error || 'Could not match these images.')
          if(!Array.isArray(data.matches)) throw new Error('The image matcher returned an invalid result.')
          const batchMatches:AssetMatch[]=data.matches.filter((item:AssetMatch)=>batch.some(asset=>asset.id===item.assetId)&&Number.isInteger(item.beatIndex)&&item.beatIndex>=0&&item.beatIndex<syncPlan.length)
          if(batchMatches.length!==batch.length) throw new Error('Gemini did not match every image in this batch. Please retry this batch.')
          completed=[...completed.filter(item=>!batchMatches.some(match=>match.assetId===item.assetId)),...batchMatches]
          setAssetMatches(completed)
          setSyncSummary(`Matched ${completed.length} of ${imageAssets.length} images. Completed batches are saved.`)
        } catch(error) {
          failed.push({batchNumber,assetIds:batch.map(asset=>asset.id)})
          failedMessages.push(error instanceof Error?error.message:'Image matching failed.')
        }
      }
      setFailedMatchBatches(failed)
      if(failed.length){
        setSyncSummary(`Matched ${completed.length} of ${imageAssets.length} images. ${failed.length} batch(es) failed and can be retried without rematching completed batches.`)
        setAssistantReply(`${failed.length} batch(es) failed: ${failed.map((batch,index)=>`batch ${batch.batchNumber} (${failedMessages[index]})`).join('; ')}. Select “Retry failed batches” to retry only these images.`)
      } else {
        const valid=imageAssets.map(asset=>completed.find(item=>item.assetId===asset.id)).filter((item):item is AssetMatch=>Boolean(item))
        setAssetMatches(valid)
        setFailedMatchBatches([])
        setMatchBatchTotal(0)
        setSyncSummary(`Matched all ${valid.length} Flow images to your narration. Review the image-to-story assignments, then build the timeline using every image.`)
        setAssistantReply('')
      }
    } catch(error) {
      const message=error instanceof Error?error.message:'Image matching failed.'
      setAssistantReply(message)
    } finally {
      setMatchProgress('')
      setMatchBusy(false)
    }
  }
  function smoothMatchOrder() {
    if(!assetMatches.length || failedMatchBatches.length || matchBusy || !syncPlan.length) return
    const imageAssets=assets.filter(asset=>asset.type.startsWith('image/') && asset.kind !== 'character')
    const matchesById=new Map(assetMatches.map(match=>[match.assetId,match]))
    const orderedMatches=imageAssets.map(asset=>matchesById.get(asset.id)).filter((match):match is AssetMatch=>Boolean(match))
    const picks=orderedMatches.map(match=>match.beatIndex)
    const smoothed=smoothBeatOrder(picks,syncPlan.length)
    const moved=smoothed.filter((beatIndex,index)=>beatIndex!==picks[index]).length
    if(!moved){setSyncSummary('Your images are already in story order. No changes were needed.');return}
    setPreSmoothMatches(assetMatches.map(match=>({...match})))
    const nextById=new Map(orderedMatches.map((match,index)=>[match.assetId,smoothed[index]]))
    setAssetMatches(current=>current.map(match=>nextById.has(match.assetId)?{...match,beatIndex:nextById.get(match.assetId)!}:match))
    setSyncSummary(`Smoothed the story order for ${moved} image(s). You can revert to the original assignments.`)
  }
  function revertMatchOrder() {
    if(!preSmoothMatches) return
    setAssetMatches(preSmoothMatches)
    setPreSmoothMatches(null)
    setSyncSummary("Restored the original image-to-beat assignments.")
  }
  async function castScenes() {
    const backgrounds=assets.filter(asset=>asset.type.startsWith('image/') && asset.kind!=='character')
    const characters=assets.filter(asset=>asset.kind==='character')
    if(!syncPlan.length || (!backgrounds.length && !characters.length) || castBusy) return
    setCastBusy(true)
    setAssistantReply('')
    setCastResult(null)
    setCastConfirmReplace(false)
    try {
      const selectedBackgrounds=backgrounds.slice(0,40)
      const selectedCharacters=characters.slice(0,20)
      const [backgroundThumbnails,characterThumbnails]=await Promise.all([
        Promise.all(selectedBackgrounds.map(asset=>makeAssetThumbnail(asset,false,320))),
        Promise.all(selectedCharacters.map(asset=>makeAssetThumbnail(asset,true,320))),
      ])
      const response=await fetch('/api/cast-scenes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
        beats:syncPlan.map((beat,index)=>({index,title:beat.title,note:beat.note,scriptExcerpt:beat.scriptExcerpt,duration:beat.duration})),
        backgrounds:backgroundThumbnails.map(item=>({id:item.id,name:item.name,thumbnail:'data:image/jpeg;base64,'+item.data})),
        frameAspect:aspect,
        characters:characterThumbnails.map(item=>({id:item.id,name:item.name,thumbnail:'data:image/jpeg;base64,'+item.data,aspectRatio:Number.isFinite(item.aspectRatio) ? item.aspectRatio : undefined})),
        instructions:castInstructions.slice(0,1000),
      })})
      const data=await response.json().catch(()=>({}))
      if(!response.ok) throw new Error(typeof data.error==='string' ? data.error : 'Scene casting failed (HTTP '+response.status+').')
      if(!Array.isArray(data.casts)) throw new Error('The scene caster returned an invalid result.')
      const validBackgroundIds=new Set(selectedBackgrounds.map(asset=>asset.id))
      const validCharacterIds=new Set(selectedCharacters.map(asset=>asset.id))
      const casts:CastResult['casts']=data.casts.map((item:CastResult['casts'][number])=>({
        beatIndex:item.beatIndex,
        backgroundId:item.backgroundId && validBackgroundIds.has(item.backgroundId) ? item.backgroundId : null,
        characters:Array.isArray(item.characters) ? item.characters.filter((character:CastResult['casts'][number]['characters'][number])=>validCharacterIds.has(character.assetId)).slice(0,3) : [],
        reason:typeof item.reason==='string' ? item.reason : '',
      }))
      setCastResult({casts,summary:typeof data.summary==='string' ? data.summary : 'Scene visuals assigned using your assets.',warnings:Array.isArray(data.warnings) ? data.warnings.filter((warning:unknown):warning is string=>typeof warning==='string') : []})
      const omittedBackgrounds=Math.max(0,backgrounds.length-selectedBackgrounds.length)
      const omittedCharacters=Math.max(0,characters.length-selectedCharacters.length)
      if(omittedBackgrounds || omittedCharacters) setAssistantReply('Casting used the first 40 backgrounds and 20 characters. '+omittedBackgrounds+' background(s) and '+omittedCharacters+' character(s) were not sent.')
    } catch(error) { setAssistantReply(error instanceof Error ? error.message : 'Scene casting failed. Please try again.') }
    finally { setCastBusy(false) }
  }
  function updateCastBackground(beatIndex:number,backgroundId:string|null) {
    setCastResult(current=>current ? {...current,casts:current.casts.map(item=>item.beatIndex===beatIndex ? {...item,backgroundId}:item)} : current)
  }
  function removeCastCharacter(beatIndex:number,assetId:string) {
    setCastResult(current=>current ? {...current,casts:current.casts.map(item=>item.beatIndex===beatIndex ? {...item,characters:item.characters.filter(character=>character.assetId!==assetId)}:item)} : current)
  }
  function buildTimelineFromCasting() {
    if(!castResult || !syncPlan.length) return
    const hasEditedTimeline=JSON.stringify(scenes)!==JSON.stringify(initialScenes)
    if(hasEditedTimeline && !castConfirmReplace){setCastConfirmReplace(true);return}
    const currentBackgroundIds=new Set(assets.filter(asset=>asset.type.startsWith('image/') && asset.kind!=='character').map(asset=>asset.id))
    const currentCharacterIds=new Set(assets.filter(asset=>asset.kind==='character').map(asset=>asset.id))
    let skipped=0
    const visuals=new Map<number,CastResult['casts'][number]>()
    castResult.casts.forEach(cast=>{
      const backgroundId=cast.backgroundId && currentBackgroundIds.has(cast.backgroundId) ? cast.backgroundId : null
      if(cast.backgroundId && !backgroundId) skipped++
      const characters=cast.characters.filter(character=>{const valid=currentCharacterIds.has(character.assetId);if(!valid) skipped++;return valid})
      visuals.set(cast.beatIndex,{...cast,backgroundId,characters})
    })
    applyAssetAssembly(visuals)
    setCastConfirmReplace(false)
    setCastResult(null)
    setSyncSummary('Built '+syncPlan.length+' scenes from your casting. Narration timing and beat durations were preserved.'+(skipped ? ' Skipped '+skipped+' missing asset reference(s).' : ''))
    setAssistantReply('Casting applied to the timeline. Use Undo to restore the previous timeline.')
  }
  function applyAssetAssembly(visuals?:Map<number,CastResult['casts'][number]>) {
    if((!assetMatches.length && !visuals) || !syncPlan.length) return
    const grouped=new Map<number,AssetMatch[]>()
    assetMatches.forEach(match=>{const list=grouped.get(match.beatIndex)||[];list.push(match);grouped.set(match.beatIndex,list)})
    const palette=['#33465d','#5b3d48','#4c554b','#66513a','#394c66','#5a4055','#435b52']
    const motionCycle:MotionPreset[]=['zoom-in','pan-left','float','zoom-out','pan-right']
    const next:Scene[]=[]
    syncPlan.forEach((beat,beatIndex)=>{
      const cast=visuals?.get(beatIndex)
      const matched=visuals ? (cast?.backgroundId ? [{assetId:cast.backgroundId,assetName:'',beatIndex,reason:cast.reason}] : []) : (grouped.get(beatIndex)||[])
      const characterLayers:CharacterLayer[]=(cast?.characters ?? []).flatMap(character=>assets.some(asset=>asset.id===character.assetId && asset.kind==='character') ? [{id:'layer-'+Date.now()+'-'+Math.random().toString(36).slice(2,6),assetId:character.assetId,x:character.x,y:character.y,scale:character.scale,rotation:0,flipX:character.flipX,eyeLayers:[],eyeSpacing:12,blink:{enabled:true,intervalMinSeconds:2.5,intervalMaxSeconds:5,durationSeconds:0.12},lookKeyframes:[],keyframes:[]}] : [])
      if(!matched.length) {
        next.push({id:next.length+1,title:beat.title,duration:beat.duration,color:palette[beatIndex%palette.length],note:`${beat.note}\nNarration: “${beat.scriptExcerpt}”\nNo dedicated image matched — add one later if needed.`,...(visuals ? {characterLayers} : {}),shotFraming:beat.framing,shotMotion:beat.motion})
        return
      }
      const clips=matched.map((match,imageIndex)=>{
        const pacing=getPacing(matched.length,imageIndex,beat.title,beat.note)
        const duration=Math.max(0.8,Math.round(beat.duration*pacing.share*100)/100)
        const motionIndex=(beatIndex*2+imageIndex*3)%motionCycle.length
        return {match,imageIndex,duration,motion:motionCycle[motionIndex],motionAmount:8+((beatIndex+imageIndex)%4)*3}
      })
      const allocated=clips.reduce((sum,clip)=>sum+clip.duration,0)
      clips[clips.length-1].duration=Math.max(0.8,Math.round((clips[clips.length-1].duration+beat.duration-allocated)*100)/100)
      clips.forEach(({match,imageIndex,duration,motion,motionAmount})=>{
        next.push({
          id:next.length+1,
          title:matched.length>1?`${beat.title} · ${imageIndex+1}`:beat.title,
          duration,
          color:palette[beatIndex%palette.length],
          note:visuals ? `${beat.note}\nNarration: “${beat.scriptExcerpt}”` : `${beat.note}\nNarration: “${beat.scriptExcerpt}”\nVisual: ${match.reason}`,
          image:visuals ? (cast?.backgroundId ?? undefined) : match.assetId,
          ...(visuals ? {characterLayers} : {}),
          motion,
          motionAmount,
          shotFraming:beat.framing,
          shotMotion:beat.motion,
          assetStrategy:'reuse',
        })
      })
    })
    if(!next.length){setAssistantReply('No matched images are ready to assemble.');return}
    setScenes(next)
    setPreSmoothMatches(null)
    setActive(next[0].id)
    setPendingChanges([])
    setSyncPlan([])
    setAssetMatches([])
    if(!visuals) setTab('Scenes')
    setAssistantReply(visuals ? `Built ${next.length} timeline scenes from your casting while preserving narration timing.` : `AI pacing assembled ${assetMatches.length} Flow images across ${next.length} editable timeline clips. Beats without a matched image remain as timed narration scenes, and each beat keeps its original duration.`)
  }
  function applySyncPlan() {
    if (!syncPlan.length) return
    const palette = ['#33465d','#5b3d48','#4c554b','#66513a','#394c66','#5a4055','#435b52']
    const next = syncPlan.map((beat,index) => ({
      id: index + 1,
      title: beat.title || `Scene ${index + 1}`,
      duration: beat.duration,
      color: scenes[index]?.color || palette[index % palette.length],
      note: beat.note || beat.scriptExcerpt || '',
      image: scenes[beat.parentIndex ?? index]?.image,
      shotFraming: beat.framing,
      shotMotion: beat.motion,
      assetStrategy: beat.assetStrategy,
    }))
    setScenes(next)
    setActive(next[0].id)
    setPendingChanges([])
    setSyncPlan([])
    setTab('Scenes')
    setAssistantReply('Scene plan applied. Review the shot list and replace or adjust any visuals that do not match.')
  }
  async function askAssistant() {
    const message = assistantInput.trim()
    if (!message || assistantBusy) return
    setAssistantBusy(true)
    setAssistantReply('')
    setPendingChanges([])
    try {
      // Repair missing, invalid or duplicate IDs before sending the project to Gemini.
      const usedIds = new Set<number>()
      let nextId = Math.max(0, ...scenes.map(scene => Number.isSafeInteger(scene.id) && scene.id > 0 ? scene.id : 0)) + 1
      const scenesWithIds = scenes.map(scene => {
        let id = scene.id
        if (!Number.isSafeInteger(id) || id <= 0 || usedIds.has(id)) {
          while (usedIds.has(nextId)) nextId += 1
          id = nextId++
        }
        usedIds.add(id)
        return { ...scene, id }
      })
      if (scenesWithIds.some((scene, index) => scene.id !== scenes[index].id)) setScenes(scenesWithIds)
      const assistantAssets = assets.slice(0, 300).flatMap(asset => {
        const kind = asset.kind === 'character' ? 'character'
          : asset.type.startsWith('image/') ? 'image'
          : asset.type.startsWith('audio/') ? 'audio'
          : asset.type.startsWith('video/') ? 'video'
          : null
        return kind ? [{ id: asset.id, name: asset.name.slice(0, 120), kind }] : []
      })
      const response = await fetch('/api/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message,
          project,
          scenes: scenesWithIds.map(scene => ({
            id: scene.id,
            title: scene.title,
            duration: scene.duration,
            note: scene.note,
            ...(scene.motion !== undefined && scene.motion !== null ? { motion: scene.motion } : {}),
            ...(scene.motionAmount !== undefined && scene.motionAmount !== null ? { motionAmount: scene.motionAmount } : {}),
            ...(scene.transitionIn !== undefined && scene.transitionIn !== null ? { transitionIn: scene.transitionIn } : {}),
            ...(scene.shotFraming !== undefined && scene.shotFraming !== null ? { shotFraming: scene.shotFraming } : {}),
            ...(scene.shotMotion !== undefined && scene.shotMotion !== null ? { shotMotion: scene.shotMotion } : {}),
            ...(typeof scene.image === 'string' && assets.some(asset => asset.id === scene.image) ? { imageAssetId: scene.image } : {}),
          })),
          assets: assistantAssets,
          beatCount: syncPlan.length,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'The assistant could not respond.')
      const proposed: EditAction[] = Array.isArray(data.actions) ? data.actions : []
      setAssistantReply(data.reply || 'I could not generate a response.')
      if (autoApplyAssistant && proposed.length > 0) {
        applyActions(proposed, 'auto')
      } else {
        setPendingChanges(proposed)
      }
      setAssistantInput('')
    } catch (error) {
      setAssistantReply(error instanceof Error ? error.message : 'Something went wrong. Please try again.')
    } finally {
      setAssistantBusy(false)
    }
  }
  function applyActions(actions: EditAction[], source: 'auto' | 'manual'): { applied: number; skipped: number; ok: boolean } {
    if (!actions.length) return { applied: 0, skipped: 0, ok: false }
    const originalScenes = scenesRef.current
    const originalActive = activeRef.current
    const currentAssets = assetsRef.current
    const originalActiveIndex = Math.max(0, originalScenes.findIndex(scene => scene.id === originalActive))
    let workingScenes = [...originalScenes]
    const log: AssistantLogEntry[] = []
    let applied = 0
    let skipped = 0
    let nextSceneId = Math.max(0, ...workingScenes.map(scene => scene.id)) + 1
    const skip = (text: string) => {
      skipped++
      log.push({ status: 'skipped', text: `${text} — not applied (target not found or invalid)` })
    }

    for (const action of actions) {
      const text = describeAction(action, workingScenes, currentAssets)
      if (action.type === 'add_scene') {
        if (action.afterSceneId !== null && !workingScenes.some(scene => scene.id === action.afterSceneId)) {
          skip(text)
          continue
        }
        const newId = nextSceneId++
        const newScene: Scene = {
          id: newId,
          title: action.title,
          duration: action.duration,
          color: ['#394c66', '#5a4055', '#435b52'][newId % 3],
          note: action.note,
        }
        const insertAt = action.afterSceneId === null ? 0 : workingScenes.findIndex(scene => scene.id === action.afterSceneId) + 1
        workingScenes.splice(insertAt, 0, newScene)
        applied++
        log.push({ status: 'applied', text })
        continue
      }

      const targetIndex = workingScenes.findIndex(scene => scene.id === action.sceneId)
      if (targetIndex < 0) {
        skip(text)
        continue
      }

      if (action.type === 'set_scene_duration') {
        workingScenes[targetIndex] = { ...workingScenes[targetIndex], duration: action.duration }
      } else if (action.type === 'rename_scene') {
        workingScenes[targetIndex] = { ...workingScenes[targetIndex], title: action.title }
      } else if (action.type === 'update_scene_note') {
        workingScenes[targetIndex] = { ...workingScenes[targetIndex], note: action.note }
      } else if (action.type === 'set_scene_motion') {
        workingScenes[targetIndex] = { ...workingScenes[targetIndex], motion: action.motion, ...(action.amount === undefined ? {} : { motionAmount: action.amount }) }
      } else if (action.type === 'set_scene_transition') {
        workingScenes[targetIndex] = { ...workingScenes[targetIndex], transitionIn: action.transition }
      } else if (action.type === 'assign_scene_image') {
        const asset = currentAssets.find(item => item.id === action.assetId && item.type.startsWith('image/') && item.kind !== 'character')
        if (!asset) {
          skip(text)
          continue
        }
        // Match assignImageToScene(): store the selected media id in Scene.image.
        workingScenes[targetIndex] = { ...workingScenes[targetIndex], image: action.assetId }
      } else if (action.type === 'delete_scene') {
        workingScenes.splice(targetIndex, 1)
      } else if (action.type === 'move_scene') {
        if (action.afterSceneId !== null && !workingScenes.some(scene => scene.id === action.afterSceneId)) {
          skip(text)
          continue
        }
        if (action.afterSceneId === action.sceneId) {
          skip(text)
          continue
        }
        const [movingScene] = workingScenes.splice(targetIndex, 1)
        const insertAt = action.afterSceneId === null ? 0 : workingScenes.findIndex(scene => scene.id === action.afterSceneId) + 1
        workingScenes.splice(insertAt, 0, movingScene)
      }
      applied++
      log.push({ status: 'applied', text })
    }

    if (workingScenes.length === 0) {
      setAssistantReply(reply => reply + '\n\nCould not apply these changes because they would leave your timeline with no scenes. Your original scenes were kept.')
      return { applied, skipped, ok: false }
    }

    const nextActive = workingScenes.some(scene => scene.id === originalActive)
      ? originalActive
      : workingScenes[Math.min(originalActiveIndex, workingScenes.length - 1)].id
    if (applied > 0) {
      setGeminiUndo({ before: originalScenes, beforeActive: originalActive, afterKey: JSON.stringify(workingScenes), label: `${applied} change${applied === 1 ? '' : 's'}` })
    }
    setAssistantLog(log)
    setScenes(workingScenes)
    setActive(nextActive)
    setPendingChanges([])
    setAssistantReply(reply => reply + `\n\n${source === 'auto' ? 'Applied automatically' : 'Changes applied'}. ${applied} applied; ${skipped} skipped.`)
    return { applied, skipped, ok: true }
  }
  function applyAssistantChanges() {
    applyActions(pendingChanges, 'manual')
  }
  function undoGeminiEdit() {
    if (!geminiUndo || !canUndoGemini) return
    const safeActive = geminiUndo.before.some(scene => scene.id === geminiUndo.beforeActive) ? geminiUndo.beforeActive : geminiUndo.before[0]?.id
    setScenes(geminiUndo.before)
    if (safeActive !== undefined) setActive(safeActive)
    setAssistantLog([{ status: 'info', text: `Undid Gemini’s last edit (${geminiUndo.label}).` }])
    setAssistantReply('Undid Gemini’s last edit. Your scenes are back to how they were before it.')
    setGeminiUndo(null)
  }
  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-icon"><Film size={19}/></div><span>story<span className="brand-accent">studio</span></span><span className="beta">BETA</span></div>
      <div className="project-name"><input value={project} onChange={e=>setProject(e.target.value)} aria-label="Project name"/><ChevronDown size={14}/></div>
      <div className="top-actions"><span className="saved"><span/> Saved locally</span><button className="icon-btn" title="Settings"><Settings2 size={17}/></button><button className="export-btn" onClick={()=>setExportOpen(true)}>Export video <ChevronDown size={14}/></button></div>
    </header>
    <main className="workspace">
      <aside className="left-panel">
        <div className="panel-heading"><span>WORKSPACE</span><MoreHorizontal size={17}/></div>
        <button className="side-link active"><Layers3 size={17}/> Editor</button>
        <button className="side-link" onClick={()=>setTab('Media')}><Images size={17}/> Media library <span className="count">{assets.length}</span></button>
        <button className="side-link" onClick={()=>setTab('Audio')}><Music2 size={17}/> Audio</button>
        <div className="side-divider"/>
        <div className="panel-heading"><span>YOUR PROJECT</span><Plus size={16} onClick={addScene}/></div>
        <div className="scene-list">{scenes.map((s,i)=><button key={s.id} className={active===s.id?'scene-nav selected':'scene-nav'} onClick={()=>setActive(s.id)}><span className="scene-number">{String(i+1).padStart(2,'0')}</span><span className="scene-nav-title">{s.title}</span><span className="scene-nav-time">{s.duration}s</span></button>)}</div>
        <button className="add-scene-side" onClick={addScene}><Plus size={15}/> Add scene</button>
        <div className="storage-card"><Sparkles size={16}/><div><strong>Your creative space</strong><p>Projects are stored in this browser for now.</p></div></div>
      </aside>
      <section className="editor-area">
        <div className="editor-toolbar"><div className="breadcrumbs">Projects <span>/</span> <strong>{project || 'Untitled story'}</strong></div><div className="toolbar-right"><div className="history-actions"><button type="button" className="icon-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={undoEdit}><Undo2 size={16}/></button><button type="button" className="icon-btn" title="Redo (Ctrl+Shift+Z)" aria-label="Redo" disabled={!canRedo} onClick={redoEdit}><Redo2 size={16}/></button></div><label className="ratio-pill" style={{ position: 'relative', cursor: 'pointer' }}><select aria-label="Aspect ratio" value={aspect} onChange={event => setAspect(event.target.value as '16:9' | '9:16' | '1:1')} style={{ appearance: 'none', border: 0, outline: 'none', padding: 0, paddingRight: 13, background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer' }}><option value="16:9">16:9 Landscape</option><option value="9:16">9:16 Vertical</option><option value="1:1">1:1 Square</option></select><ChevronDown size={12} style={{ position: 'absolute', right: 7, pointerEvents: 'none' }}/></label><span className="quality-pill">720p</span><button className="icon-btn"><MoreHorizontal size={18}/></button></div></div>
        <div className="canvas-wrap">
          <div className="canvas-topline"><div><span className="live-dot"/> PREVIEW <span className="muted">· Scene {scenes.findIndex(s=>s.id===active)+1} of {scenes.length}</span></div><button className="icon-btn"><MonitorPlay size={16}/></button></div>
          <div className="preview-stage" onPointerMove={event=>{moveCharacterDrag(event);moveEyeDrag(event)}} onPointerUp={endCharacterDrag} onPointerCancel={endCharacterDrag} style={{background: current?.image ? '#111' : `radial-gradient(ellipse at 50% 45%, ${current?.color} 0%, #151923 72%)`, aspectRatio: aspect === '16:9' ? '16 / 9' : aspect === '9:16' ? '9 / 16' : '1 / 1', width: aspect === '16:9' ? '100%' : aspect === '9:16' ? 'min(100%, 34.9vh)' : 'min(100%, 62vh)', marginInline: aspect === '16:9' ? undefined : 'auto'}}>
            {currentImage ? <img key={`${current?.id}-${current?.transitionIn}`} className={`preview-motion transition-${current?.transitionIn || 'cut'}${current?.motion && current.motion!=='none' ? ` motion-${current.motion}` : ''}`} style={{'--motion-duration': `${current?.duration || 5}s`, '--motion-amount': `${current?.motionAmount ?? 12}`, animation: previewAnimation(current?.transitionIn, current?.motion, current?.duration || 5), animationPlayState: playing ? 'running' : 'paused', objectFit: 'cover'} as React.CSSProperties} src={currentImage.url} alt={current?.title}/> : (!currentCharacterLayers.length ? <div className="preview-placeholder"><div className="placeholder-orbit"/><Film size={36}/><strong>{current?.title}</strong><span>Import a background or add a character PNG</span></div> : null)}
            {currentCharacterLayers.map(layer => { const {id,assetId,flipX,eyeLayers,blink,asset} = layer; const transform = getCharacterTransformAtTime(layer, sceneLocalTime); const layerLook = getLayerLookDirection(layer); return asset?.url ? <div key={id} className={`character-layer-preview${selectedCharacterLayerId===id ? ' selected-character-layer' : ''}`} onPointerDown={event=>beginCharacterDrag(event,{...layer,...transform},event.currentTarget.parentElement as HTMLDivElement)} style={{left:`${transform.x}%`,top:`${transform.y}%`,width:`${28*transform.scale/100}%`,height:"100%",transform:`translate(-50%,-50%) rotate(${transform.rotation}deg) scaleX(${flipX?-1:1})`}}><img src={asset.url} alt={asset.name} draggable={false}/>{(eyeLayers ?? []).map(eye=><div key={eye.id} className={`character-eye eye-${eye.style}${blinkStates[id] && blink?.enabled !== false ? ' eye-blinking' : ''}`} onPointerDown={event=>beginEyeDrag(event,id,eye,event.currentTarget.closest('.preview-stage') as HTMLDivElement)} style={{left:`${eye.x}%`,top:`${eye.y}%`,width:`${eye.width}%`,height:`${eye.height}%`,transform:`translate(-50%,-50%) rotate(${eye.rotation}deg)`,'--look-x':(layerLook==='left'?-22:layerLook==='right'?22:0)+'%','--look-y':(layerLook==='up'?-22:layerLook==='down'?22:0)+'%','--blink-duration':`${blink?.durationSeconds ?? 0.12}s`} as React.CSSProperties}><span className="eye-pupil"/></div>)}</div> : null })}
            <div className="preview-label">SCENE {String(scenes.findIndex(s=>s.id===active)+1).padStart(2,'0')}</div>
          </div>
          <div className="playback-controls"><div className="transport"><button className="transport-btn" onClick={()=>setActive(scenes[Math.max(0,scenes.findIndex(s=>s.id===active)-1)]?.id ?? active)}>‹</button><button className="play-btn" type="button" aria-label={playing ? 'Pause narration' : 'Play narration'} title={playing ? 'Pause' : 'Play'} onClick={async()=>{const audio=audioRef.current;if(playing){audio?.pause();setPlaying(false);return}if(audio){try{await audio.play();setPlaying(true)}catch{setPlaying(false);setAssistantReply('Could not play the narration. Try importing the audio again.')}}else{setPlaying(true)}}}>{playing ? <Pause size={16} fill="currentColor"/> : <Play size={16} fill="currentColor"/>}</button><button className="transport-btn" onClick={()=>setActive(scenes[Math.min(scenes.length-1,scenes.findIndex(s=>s.id===active)+1)]?.id ?? active)}>›</button></div><span className="timecode">{time(audioTrack ? playbackTime : scenes.slice(0,scenes.findIndex(s=>s.id===active)).reduce((n,s)=>n+s.duration,0))} <span>/</span> {time(total)}</span>{audioTrack && <input className="audio-scrubber" aria-label="Seek narration" type="range" min="0" max={audioTrack.duration} step="0.05" value={Math.min(playbackTime,audioTrack.duration)} onChange={e=>{const next=Number(e.target.value);if(audioRef.current)audioRef.current.currentTime=next;syncToAudioTime(next)}}/>}<div className="playback-tools"><button className="icon-btn"><Volume2 size={16}/></button><button className="icon-btn"><Settings2 size={16}/></button></div></div>
        </div>
        <div className="timeline-panel">
          <div className="timeline-header"><div className="timeline-title">TIMELINE <span>{time(total)} total</span></div><div className="timeline-tools"><button className="icon-btn" onClick={()=>setZoom(Math.max(60,zoom-10))}>−</button><span>{zoom}%</span><button className="icon-btn" onClick={()=>setZoom(Math.min(160,zoom+10))}>+</button></div></div>
          <div className="track-row"><div className="track-label"><Images size={14}/> Visuals</div><div className="track-content visual-track-content" ref={visualTrackRef}>{scenes.map((s,i)=><button key={s.id} data-scene-id={s.id} className={active===s.id?'timeline-clip active-clip':'timeline-clip'} style={{flex:`0 0 ${Math.max(82, s.duration * zoom * 0.35)}px`, background:s.image?'#27313c':s.color}} onClick={()=>setActive(s.id)}><span>{String(i+1).padStart(2,'0')}</span>{s.title}</button>)}</div></div>
          <div className="track-row keyframe-track-row"><div className="track-label"><Layers3 size={14}/> Motion</div><div className="track-content keyframe-track-content" ref={motionTrackRef}><div className="keyframe-lane project-keyframe-lane" style={{width:`${scenes.reduce((sum,scene)=>sum+Math.max(82,scene.duration*zoom*.35)+4,0)-4}px`}}>{scenes.flatMap((scene,sceneIndex)=>{const sceneOffset=scenes.slice(0,sceneIndex).reduce((sum,item)=>sum+Math.max(82,item.duration*zoom*.35)+4,0);const sceneWidth=Math.max(82,scene.duration*zoom*.35);return (scene.characterLayers??[]).flatMap(layer=>(layer.keyframes??[]).map(frame=><button key={`${scene.id}-${layer.id}-${frame.id}`} type="button" className={`transform-keyframe-marker${active===scene.id&&selectedCharacterLayerId===layer.id&&selectedTransformKeyframeId===frame.id?' selected':''}`} style={{left:`${sceneOffset+Math.max(0,Math.min(sceneWidth,frame.time/Math.max(.01,scene.duration)*sceneWidth))}px`}} title={`Scene ${sceneIndex+1} · ${layer.assetId} · ${frame.time.toFixed(2)}s · ${frame.easing}`} aria-label={`Open Scene ${sceneIndex+1} keyframe at ${frame.time.toFixed(2)} seconds`} onClick={()=>selectTimelineKeyframe(scene.id,layer.id,frame)}/>))})}</div></div></div>
          <div className="track-row"><div className="track-label"><Music2 size={14}/> Voiceover</div><div className="track-content audio-track">{audioTrack ? <div className="audio-clip"><span>{audioTrack.name} · {time(audioTrack.duration)} · {audioStatus}</span><div className="waveform">{audioTrack.peaks.map((peak,i)=><i key={i} style={{height:`${Math.max(3,peak*29)}px`}}/>)}</div></div> : <button className="empty-track" onClick={()=>inputRef.current?.click()}>+ Add narration or music</button>}</div></div>
          <div className="timeline-footer"><span><Clock3 size={13}/> 00:00</span><span>Drag scenes to arrange · Select a clip to edit</span><span>{scenes.length} scenes</span></div>
        </div>
      </section>
      <aside className="right-panel">
        <div className="inspector-title"><span>INSPECTOR</span><Settings2 size={16}/></div>
        <div className="inspector-tabs">{['Scenes','Media','Audio','Character','Layers'].map(t=><button key={t} className={tab===t?'tab active-tab':'tab'} onClick={()=>setTab(t)}>{t}</button>)}</div>
        {tab==='Scenes' && current && <div className="inspector-content"><div className="section-label">SCENE DETAILS</div><div className="field"><label>Scene title</label><input value={current.title} onChange={e=>setScenes(s=>s.map(x=>x.id===active?{...x,title:e.target.value}:x))}/></div><div className="field"><label>Duration <span>{current.duration}s</span></label><input type="range" min="1" max="30" value={current.duration} onChange={e=>setScenes(s=>s.map(x=>x.id===active?{...x,duration:Number(e.target.value)}:x))}/></div><div className="field"><label>Scene direction</label><textarea value={current.note} onChange={e=>setScenes(s=>s.map(x=>x.id===active?{...x,note:e.target.value}:x))}/></div><div className="section-label">TRANSITION</div><div className="field"><label>Entrance effect</label><select className="motion-select" value={current.transitionIn || "cut"} onChange={e=>setScenes(s=>s.map(x=>x.id===active?{...x,transitionIn:e.target.value as Scene["transitionIn"]}:x))}><option value="cut">Hard cut</option><option value="dissolve">Crossfade-style dissolve</option><option value="fade">Fade in</option></select></div><div className="section-label motion-label">MOTION & ANIMATION <span className="motion-live">LIVE</span></div><div className="field"><label>Camera movement</label><select className="motion-select" value={current.motion || 'none'} onChange={e=>setScenes(s=>s.map(x=>x.id===active?{...x,motion:e.target.value as MotionPreset}:x))}><option value="none">No movement</option><option value="zoom-in">Slow zoom in</option><option value="zoom-out">Slow zoom out</option><option value="pan-left">Pan left</option><option value="pan-right">Pan right</option><option value="float">Cinematic drift</option></select></div><div className="field"><label>Movement strength <span>{current.motionAmount ?? 12}%</span></label><input type="range" min="4" max="24" value={current.motionAmount ?? 12} onChange={e=>setScenes(s=>s.map(x=>x.id===active?{...x,motionAmount:Number(e.target.value)}:x))}/></div><div className="motion-card"><WandSparkles size={17}/><div><strong>Scene motion preview</strong><p>{current.motion && current.motion!=='none' ? 'Press Play above to preview this camera movement.' : 'Choose a camera movement to animate this scene image.'}</p></div></div><button className="delete-scene" onClick={()=>{if(scenes.length>1){const next=scenes.filter(s=>s.id!==active);setScenes(next);setActive(next[0].id)}}}>Remove scene</button></div>}
        {tab==='Media' && <div className="inspector-content media-library"><div className="media-library-head"><div className="section-label">MEDIA LIBRARY <span className="media-count">{assets.length} items</span></div><div className="media-head-actions">{assets.length>0 && <button className="clear-media-button" onClick={deleteAllMedia} title="Delete all media"><Trash2 size={13}/> Clear all</button>}<div className="media-view-toggle"><button className={mediaView==='grid'?'selected':''} onClick={()=>setMediaView('grid')} aria-label="Grid view" title="Grid view"><Images size={14}/></button><button className={mediaView==='list'?'selected':''} onClick={()=>setMediaView('list')} aria-label="List view" title="List view"><Layers3 size={14}/></button></div></div></div><label className="media-search"><Search size={14}/><input value={mediaSearch} onChange={e=>setMediaSearch(e.target.value)} placeholder="Find media…"/></label><button className="upload-zone compact-upload" onClick={()=>inputRef.current?.click()}><Upload size={18}/><strong>Import media</strong><span>Images, audio and video</span></button><div className={mediaView==='grid'?'asset-grid':'asset-list'}>{assets.filter(a=>a.name.toLowerCase().includes(mediaSearch.toLowerCase())).map(a=><div className={mediaView==='grid'?'asset-tile-wrap':'asset-row-wrap'} key={a.id}><button className={mediaView==='grid'?'asset-tile':'asset asset-button'} onClick={()=>assignImageToScene(a.id)} title={`Assign ${a.name} to selected scene`}>{a.type.startsWith('image/')?<img src={a.url} alt={a.name}/>:<div className="asset-video-icon"><Film size={20}/></div>}<span>{a.name}</span></button><button className="delete-media-button" onClick={()=>void deleteMedia(a.id)} aria-label={`Delete ${a.name}`} title="Delete this file"><Trash2 size={12}/></button></div>)}</div>{assets.length===0 && <p className="media-empty">Your imported media will appear here.</p>}</div>}
        {tab==='Audio' && <div className="inspector-content">
          <div className="section-label">AUDIO LIBRARY</div>
          <button className="upload-zone" onClick={()=>inputRef.current?.click()}><Music2 size={22}/><strong>{audioTrack ? 'Replace narration' : 'Import audio'}</strong><span>{audioTrack ? `${audioTrack.name} · ${time(audioTrack.duration)}` : audioStatus || 'Voiceover, music and SFX'}</span></button>
          {audioTrack && <div className="pause-analysis"><div className="pause-analysis-head"><strong>Detected narration pauses</strong><span>{silenceMarkers.length} found</span></div><p>Quiet gaps longer than 0.36 seconds. These are review markers, not automatic cuts.</p>{silenceMarkers.length ? <div className="pause-marker-list">{silenceMarkers.slice(0,30).map((pause,index)=><button key={index} type="button" onClick={()=>{if(audioRef.current){audioRef.current.currentTime=pause.start;syncToAudioTime(pause.start)}}}><span>Pause {index+1}</span><b>{time(pause.start)} – {time(pause.end)}</b><small>{pause.duration.toFixed(2)}s</small></button>)}</div> : <small className="pause-none">No clear pauses detected at the current sensitivity.</small>}</div>}
          <div className="section-label script-section-label">SCRIPT TO SCENES <span className="soon">AI BETA</span></div>
          <p className="helper-text">Paste the script that matches your voiceover. AI will turn it into a chronological shot list and fit the timings to your narration length.</p>
          <textarea className="script-input" value={scriptText} onChange={e=>setScriptText(e.target.value)} placeholder="Paste your full narration script here…" rows={8}/>
          <button className="sync-button" onClick={()=>void analyseScript()} disabled={syncBusy || !audioTrack || !scriptText.trim()}><WandSparkles size={15}/>{syncBusy ? 'Analysing script…' : 'Analyse & create scene plan'}</button>
          {!audioTrack && <p className="sync-hint">Upload a voiceover first to enable scene timing.</p>}
          {assistantReply && <div className="sync-error">{assistantReply}</div>}
          {!syncPlan.length && syncSummary.startsWith('Built ') && <p className="asset-match-success">{syncSummary}</p>}
          {syncPlan.length > 0 && <div className="sync-results">
            <div className="sync-result-head"><strong>{syncPlan.length} visual beats</strong><span>{time(syncPlan.reduce((sum,scene)=>sum+scene.duration,0))} total</span></div>
            <p>{syncSummary}</p>
            <div className="sync-scene-list">{syncPlan.map((beat,index)=>{const start=syncPlan.slice(0,index).reduce((sum,item)=>sum+item.duration,0);const end=start+beat.duration;return <button className="sync-scene" key={index} type="button" onClick={()=>{if(audioRef.current){audioRef.current.currentTime=start;syncToAudioTime(start)}}} title={`Preview narration from ${time(start)}`}><div><strong>{String(index+1).padStart(2,'0')} · {beat.title}</strong><span className="sync-scene-time">{time(start)} – {time(end)}</span><span>{beat.note}</span>{beat.framing && <small className="shot-meta">FRAME · {beat.framing}{beat.motion ? ` · MOVE · ${beat.motion}` : ""}</small>}{beat.assetStrategy && <small className="shot-meta">{beat.assetStrategy === "reuse" ? "↻ Reuse current visual with a new crop/move" : "＋ New image recommended"}</small>}{beat.scriptExcerpt && <em>“{beat.scriptExcerpt}”</em>}</div><b>{beat.duration.toFixed(1)}s</b></button>})}</div>
            <button className="sync-expand" onClick={()=>void expandShots()} disabled={expandBusy || syncPlan.length===0}><WandSparkles size={14}/>{expandBusy ? "Expanding shots…" : "Expand into camera shots"}</button>
            <div className="asset-match-panel"><div><strong>Use your Flow AI images</strong><span>{assets.filter(asset=>asset.type.startsWith("image/")).length} images available · {syncPlan.length} narration beats</span></div><button className="asset-match-button" onClick={()=>void matchFlowImages()} disabled={matchBusy || !assets.some(asset=>asset.type.startsWith("image/"))}>{matchBusy ? "Matching images…" : failedMatchBatches.length ? "Retry failed batches" : "AI match my images to narration"}</button>{matchProgress && <p className="sync-hint" aria-live="polite">{matchProgress}</p>}{assetMatches.length>0 && <>{failedMatchBatches.length===0 && !matchBusy && <><button className="asset-match-button" onClick={preSmoothMatches ? revertMatchOrder : smoothMatchOrder}>{preSmoothMatches ? "Revert to AI’s original picks" : "Smooth story order"}</button>{preSmoothMatches && <p className="sync-hint">Reverting restores the AI’s original assignments, including any manual changes made since smoothing.</p>}</>}<p className="asset-match-success">{assetMatches.length} images matched. Your timeline will use all of them, even if the image count differs from the beat count.</p><div className="asset-match-list">{assetMatches.map(match=>{const asset=assets.find(item=>item.id===match.assetId);const originalMatch=preSmoothMatches?.find(item=>item.assetId===match.assetId);return <div className="asset-match-row" key={match.assetId}>{asset?.url && <img src={asset.url} alt={match.assetName}/>}<div className="asset-match-info"><span title={match.assetName}>{match.assetName}</span><select aria-label={`Narration beat for ${match.assetName}`} value={match.beatIndex} onChange={event=>setAssetMatches(current=>current.map(item=>item.assetId===match.assetId?{...item,beatIndex:Number(event.target.value)}:item))}>{syncPlan.map((beat,index)=><option key={index} value={index}>{String(index+1).padStart(2,"0")} · {beat.title}</option>)}</select><small>{match.reason}{originalMatch && originalMatch.beatIndex!==match.beatIndex ? ` · moved from beat ${String(originalMatch.beatIndex+1).padStart(2,"0")}` : ""} · {syncPlan[match.beatIndex] ? `${(syncPlan[match.beatIndex].duration*getPacing((assetMatches.filter(item=>item.beatIndex===match.beatIndex)).length,assetMatches.filter(item=>item.beatIndex===match.beatIndex).findIndex(item=>item.assetId===match.assetId),syncPlan[match.beatIndex].title,syncPlan[match.beatIndex].note).share*syncPlan[match.beatIndex].duration).toFixed(1)}s suggested` : ''}</small></div></div>})}</div><button className="sync-apply" onClick={()=>applyAssetAssembly()}>Build timeline with all {assetMatches.length} images</button></>}</div>
            <CastPanel
              beats={syncPlan}
              assets={assets}
              result={castResult}
              instructions={castInstructions}
              busy={castBusy}
              canCast={syncPlan.length>0 && (assets.some(asset=>asset.type.startsWith('image/') && asset.kind!=='character') || assets.some(asset=>asset.kind==='character'))}
              confirmReplace={castConfirmReplace}
              onInstructionsChange={setCastInstructions}
              onCast={()=>void castScenes()}
              onBackgroundChange={updateCastBackground}
              onRemoveCharacter={removeCastCharacter}
              onBuild={buildTimelineFromCasting}
              onCancelBuild={()=>setCastConfirmReplace(false)}
            />
            <button className="sync-apply" onClick={applySyncPlan}>Apply scene plan without image matching</button>
            <button className="sync-discard" onClick={()=>setSyncPlan([])}>Discard plan</button>
          </div>}
        </div>}
        {tab==='Character' && <CharacterPromptBuilder
          characterDescription={characterDescription}
          setCharacterDescription={setCharacterDescription}
          characterStyle={characterStyle}
          setCharacterStyle={setCharacterStyle}
          characterPrompt={characterPrompt}
          setCharacterPrompt={setCharacterPrompt}
          characterPromptBusy={characterPromptBusy}
          setCharacterPromptBusy={setCharacterPromptBusy}
          characterPromptError={characterPromptError}
          setCharacterPromptError={setCharacterPromptError}
        />}
        {tab==='Layers' && <div className="inspector-content character-layers-workspace">
          <div className="section-label">CHARACTER LAYERS · STAGE 1</div>
          <p className="rig-intro">Import a ready transparent PNG, add it over the selected scene background, then drag it in the preview or fine-tune its transforms below. PNG transparency is preserved.</p>
          <button type="button" className="upload-zone character-upload" onClick={()=>characterInputRef.current?.click()}><Upload size={20}/><strong>Import transparent PNG</strong><span>Original PNG stored in this browser · no JPEG conversion</span></button>
          <input ref={characterInputRef} type="file" accept="image/png,.png" multiple hidden onChange={event=>void importCharacterFiles(event.target.files)}/>
          <button type="button" className="upload-zone character-upload" onClick={()=>chromaInputRef.current?.click()}><Upload size={20}/><strong>Upload on green screen (remove background)</strong><span>Key out green, preview edges, then save as a transparent PNG</span></button>
          <input ref={chromaInputRef} type="file" accept="image/png,image/jpeg,image/webp" multiple hidden onChange={event=>openChromaKeyFiles(event.target.files)}/>
          <div className="field"><label>Character asset</label><select className="motion-select" value={selectedCharacterAssetId} onChange={event=>setSelectedCharacterAssetId(event.target.value)}><option value="">Choose an imported character…</option>{assets.filter(asset=>asset.kind==='character').map(asset=><option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></div>
          <button type="button" className="sync-apply" disabled={!assets.some(asset=>asset.id===selectedCharacterAssetId&&asset.kind==='character')} onClick={addCharacterLayer}><Plus size={14}/> Add character to this scene</button>
          <div className="character-layer-list"><div className="section-label">THIS SCENE · {(current?.characterLayers ?? []).length} LAYERS</div>
            {(current?.characterLayers ?? []).map(layer=>{const asset=assets.find(item=>item.id===layer.assetId);return <button type="button" key={layer.id} className={`character-layer-row${selectedCharacterLayerId===layer.id?' active':''}`} onClick={()=>setSelectedCharacterLayerId(layer.id)}><span className="character-layer-thumb">{asset?.url&&<img src={asset.url} alt=""/>}</span><span><strong>{asset?.name || 'Missing character asset'}</strong><small>Layer · {Math.round(layer.x)}%, {Math.round(layer.y)}%</small></span></button>})}
          </div>
          {selectedCharacterLayer && <div className="character-transform-panel"><div className="section-label">TRANSFORM · SELECTED LAYER</div>
            <div className="character-number-grid">
              <label>X position (%)<input type="number" min="0" max="100" step="1" value={Math.round(selectedCharacterTransform?.x ?? selectedCharacterLayer.x)} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{x:Math.max(0,Math.min(100,Number(event.target.value)||0))})}/></label>
              <label>Y position (%)<input type="number" min="0" max="100" step="1" value={Math.round(selectedCharacterTransform?.y ?? selectedCharacterLayer.y)} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{y:Math.max(0,Math.min(100,Number(event.target.value)||0))})}/></label>
              <label>Scale (%)<input type="number" min="10" max="300" step="1" value={Math.round(selectedCharacterTransform?.scale ?? selectedCharacterLayer.scale)} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{scale:Math.max(10,Math.min(300,Number(event.target.value)||10))})}/></label>
              <label>Rotation (°)<input type="number" min="-180" max="180" step="1" value={Math.round(selectedCharacterTransform?.rotation ?? selectedCharacterLayer.rotation)} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{rotation:Math.max(-180,Math.min(180,Number(event.target.value)||0))})}/></label>
            </div>
            <label className="character-flip-control"><input type="checkbox" checked={selectedCharacterLayer.flipX} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{flipX:event.target.checked})}/> Flip horizontally</label>
            <div className="transform-keyframe-editor">
              <div className="keyframe-panel-heading"><div><div className="section-label">MOTION KEYFRAMES · {(selectedCharacterLayer.keyframes ?? []).length}</div><small>Character movement points</small></div><button type="button" className="keyframe-collapse" aria-expanded={keyframeListOpen} onClick={()=>setKeyframeListOpen(open=>!open)}>{keyframeListOpen?'Collapse':'Expand'} <ChevronDown size={14}/></button></div>
              <p className="character-prompt-note">Move the narration playhead, adjust the character, then capture its position, scale and rotation. Editing the character with existing keyframes creates or updates a keyframe at the playhead.</p>
              <button type="button" className="sync-apply" onClick={addTransformKeyframe}>＋ Add keyframe at current time ({sceneLocalTime.toFixed(2)}s)</button>
              {(selectedCharacterLayer.keyframes ?? []).length > 1 && <button type="button" className="keyframe-simplify" onClick={simplifyCharacterKeyframes}>Simplify keyframes</button>}
              {keyframeListOpen && <>
                {(selectedCharacterLayer.keyframes ?? []).length > 0 && <div className="keyframe-bulk-tools"><button type="button" onClick={()=>setSelectedKeyframeIds((selectedCharacterLayer.keyframes ?? []).map(frame=>frame.id))}>Select all</button><button type="button" onClick={()=>setSelectedKeyframeIds([])}>Clear selection</button><button type="button" className="keyframe-danger" onClick={()=>setConfirmClearKeyframes(true)}>Clear all</button></div>}
                {selectedKeyframeIds.length > 0 && <div className="keyframe-selection-tools"><span>{selectedKeyframeIds.length} selected</span><button type="button" onClick={deleteSelectedKeyframes}>Delete selected</button></div>}
                {confirmClearKeyframes && <div className="keyframe-confirm-clear"><span>Delete all {(selectedCharacterLayer.keyframes ?? []).length} motion keyframes?</span><div><button type="button" onClick={()=>setConfirmClearKeyframes(false)}>Cancel</button><button type="button" onClick={clearCharacterKeyframes}>Delete all</button></div></div>}
                <div className="keyframe-record-list">
                  {(selectedCharacterLayer.keyframes ?? []).map((frame,index)=><div className={`transform-keyframe-record${selectedTransformKeyframeId===frame.id?' active':''}`} key={frame.id}>
                    <input className="keyframe-check" type="checkbox" aria-label={`Select keyframe at ${frame.time.toFixed(2)} seconds`} checked={selectedKeyframeIds.includes(frame.id)} onChange={()=>toggleKeyframeSelection(frame.id)}/>
                    <button type="button" className="keyframe-select" onClick={()=>{setSelectedTransformKeyframeId(frame.id);seekToSceneTime(frame.time)}}>{String(index+1).padStart(2,'0')}</button>
                    <label className="keyframe-time-field"><span>Time (s)</span><input type="number" min="0" max={current.duration} step="0.01" value={frame.time} onChange={event=>updateTransformKeyframe(frame.id,{time:Number(event.target.value)||0})}/></label>
                    <select className="motion-select" aria-label={`Keyframe ${index+1} easing`} value={frame.easing} onChange={event=>updateTransformKeyframe(frame.id,{easing:event.target.value as Easing})}><option value="linear">Linear</option><option value="ease-in">Ease in</option><option value="ease-out">Ease out</option><option value="ease-in-out">Ease in-out</option></select>
                    <button type="button" className="keyframe-delete" onClick={()=>removeTransformKeyframe(frame.id)} aria-label="Delete keyframe"><Trash2 size={13}/></button>
                  </div>)}
                  {(selectedCharacterLayer.keyframes ?? []).length===0 && <div className="keyframe-empty-state">No motion keyframes yet. Add one at the playhead to begin.</div>}
                </div>
              </>}
            </div><div className="eye-editor"><div className="section-label">EYE LAYERS · {(selectedCharacterLayer.eyeLayers ?? []).length}/8</div><p className="character-prompt-note">Drag an eye directly on the preview. Eyes are positioned in character-local coordinates and follow its transforms.</p><button type="button" className="sync-apply" disabled={(selectedCharacterLayer.eyeLayers ?? []).length>=8} onClick={addEyeLayer}><Plus size={14}/> Add eye layer</button><div className="field"><label>Pair spacing (%) <span>{selectedCharacterLayer.eyeSpacing ?? 12}</span></label><input type="number" min="0" max="60" value={selectedCharacterLayer.eyeSpacing ?? 12} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{eyeSpacing:Math.max(0,Math.min(60,Number(event.target.value)||0))})}/><button type="button" className="eye-pair-button" disabled={(selectedCharacterLayer.eyeLayers ?? []).length<2} onClick={()=>{const eyes=[...(selectedCharacterLayer.eyeLayers ?? [])];const spacing=selectedCharacterLayer.eyeSpacing ?? 12;eyes[0]={...eyes[0],x:50-spacing/2};eyes[1]={...eyes[1],x:50+spacing/2};updateCharacterLayer(selectedCharacterLayer.id,{eyeLayers:eyes})}}>Arrange first pair</button></div>{(selectedCharacterLayer.eyeLayers ?? []).map((eye,index)=><div className="eye-record" key={eye.id}><div className="eye-record-head"><strong>Eye {index+1}</strong><button type="button" onClick={()=>updateCharacterLayer(selectedCharacterLayer.id,{eyeLayers:(selectedCharacterLayer.eyeLayers ?? []).filter(item=>item.id!==eye.id)})}>Remove</button></div><div className="character-number-grid"><label>Width (%)<input type="number" min="1" max="40" value={eye.width} onChange={event=>updateEyeLayer(eye.id,{width:Math.max(1,Math.min(40,Number(event.target.value)||1))})}/></label><label>Height (%)<input type="number" min="1" max="50" value={eye.height} onChange={event=>updateEyeLayer(eye.id,{height:Math.max(1,Math.min(50,Number(event.target.value)||1))})}/></label><label>Rotation (°)<input type="number" min="-180" max="180" value={eye.rotation} onChange={event=>updateEyeLayer(eye.id,{rotation:Math.max(-180,Math.min(180,Number(event.target.value)||0))})}/></label><label>Style<select className="motion-select" value={eye.style} onChange={event=>updateEyeLayer(eye.id,{style:event.target.value as EyeStyle})}><option value="round">Round · white + pupil</option><option value="oval">Oval</option><option value="dot">Dot</option></select></label></div></div>)}</div><div className="eye-editor"><div className="section-label">BLINK & LOOK DIRECTION</div><label className="character-flip-control"><input type="checkbox" checked={selectedCharacterLayer.blink?.enabled ?? true} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{blink:{enabled:event.target.checked,intervalMinSeconds:selectedCharacterLayer.blink?.intervalMinSeconds ?? 2.5,intervalMaxSeconds:selectedCharacterLayer.blink?.intervalMaxSeconds ?? 5,durationSeconds:selectedCharacterLayer.blink?.durationSeconds ?? 0.12}})}/> Automatic random blinking</label><div className="character-number-grid"><label>Min interval (s)<input type="number" min="0.5" step="0.1" value={selectedCharacterLayer.blink?.intervalMinSeconds ?? 2.5} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{blink:{enabled:selectedCharacterLayer.blink?.enabled ?? true,intervalMinSeconds:Math.max(0.5,Number(event.target.value)||0.5),intervalMaxSeconds:selectedCharacterLayer.blink?.intervalMaxSeconds ?? 5,durationSeconds:selectedCharacterLayer.blink?.durationSeconds ?? 0.12}})}/></label><label>Max interval (s)<input type="number" min="0.5" step="0.1" value={selectedCharacterLayer.blink?.intervalMaxSeconds ?? 5} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{blink:{enabled:selectedCharacterLayer.blink?.enabled ?? true,intervalMinSeconds:selectedCharacterLayer.blink?.intervalMinSeconds ?? 2.5,intervalMaxSeconds:Math.max(selectedCharacterLayer.blink?.intervalMinSeconds ?? 2.5,Number(event.target.value)||0.5),durationSeconds:selectedCharacterLayer.blink?.durationSeconds ?? 0.12}})}/></label><label>Blink duration (s)<input type="number" min="0.05" max="1" step="0.01" value={selectedCharacterLayer.blink?.durationSeconds ?? 0.12} onChange={event=>updateCharacterLayer(selectedCharacterLayer.id,{blink:{enabled:selectedCharacterLayer.blink?.enabled ?? true,intervalMinSeconds:selectedCharacterLayer.blink?.intervalMinSeconds ?? 2.5,intervalMaxSeconds:selectedCharacterLayer.blink?.intervalMaxSeconds ?? 5,durationSeconds:Math.max(0.05,Math.min(1,Number(event.target.value)||0.05))}})}/></label></div><div className="look-keyframe-editor"><label>Direction<select className="motion-select" value={lookDirectionInput} onChange={event=>setLookDirectionInput(event.target.value as LookDirection)}><option value="left">Left</option><option value="right">Right</option><option value="up">Up</option><option value="down">Down</option><option value="center">Center</option></select></label><label>At scene time (s)<input type="number" min="0" max={current?.duration ?? 30} step="0.1" value={lookTimeInput} onChange={event=>setLookTimeInput(event.target.value)}/></label><button type="button" className="sync-apply" onClick={addLookKeyframe}>＋ Add timed look</button><small>Preview at {sceneLocalTime.toFixed(2)}s · currently looking {selectedLook}</small>{(selectedCharacterLayer.lookKeyframes ?? []).map(item=><div className="look-record" key={item.id}><span>{item.time.toFixed(2)}s · {item.direction}</span><button type="button" onClick={()=>updateCharacterLayer(selectedCharacterLayer.id,{lookKeyframes:(selectedCharacterLayer.lookKeyframes ?? []).filter(record=>record.id!==item.id)})}>Remove</button></div>)}</div></div><button type="button" className="delete-scene character-remove-layer" onClick={()=>{setScenes(existing=>existing.map(scene=>scene.id===active?{...scene,characterLayers:(scene.characterLayers??[]).filter(layer=>layer.id!==selectedCharacterLayer.id)}:scene));setSelectedCharacterLayerId('')}}>Remove selected layer</button>
          </div>}
          <p className="character-prompt-note">Stage 3 · Character transforms interpolate between timeline keyframes; eye overlays follow the parent layer.</p>
        </div>}
        <input ref={inputRef} type="file" multiple accept="image/*,audio/*,video/*" hidden onChange={e=>importFiles(e.target.files)}/>
        {audioTrack && <audio ref={audioRef} src={audioTrack.url} onEnded={()=>{setPlaying(false);syncToAudioTime(audioTrack.duration)}} preload="metadata"/>}
        <AssistantPanel
          assistantInput={assistantInput}
          setAssistantInput={setAssistantInput}
          assistantBusy={assistantBusy}
          assistantReply={assistantReply}
          pendingChanges={pendingChanges}
          scenes={scenes}
          assets={assets}
          changeLog={assistantLog}
          canUndoEdit={canUndoGemini}
          undoGeminiEdit={undoGeminiEdit}
          autoApply={autoApplyAssistant}
          setAutoApply={setAutoApplyAssistant}
          setPendingChanges={setPendingChanges}
          askAssistant={askAssistant}
          applyAssistantChanges={applyAssistantChanges}
        />
      </aside>
    </main>
    {chromaQueue.length > 0 && <ChromaKeyDialog files={chromaQueue} onAdd={saveCharacterAsset} onClose={()=>setChromaQueue([])} />}
    <ExportDialog
      open={exportOpen}
      onClose={() => setExportOpen(false)}
      scenes={scenes}
      assets={assets}
      narrationUrl={audioTrack?.url ?? null}
      narrationName={audioTrack?.name ?? null}
      narrationDuration={audioTrack?.duration ?? null}
      defaultAspect={aspect}
    />
    <footer className="statusbar"><span><span className="status-dot"/> All changes saved locally</span><span>STORYSTUDIO <b>0.1.0</b></span></footer>
  </div>
}
export default App