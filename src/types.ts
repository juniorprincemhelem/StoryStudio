export type Asset = { id: string; name: string; url: string; type: string; kind?: 'character' }
export type CharacterPrompt = { backgroundHex: string; reason: string; avoidColors: string[]; prompt: string }
export type MotionPreset = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'float'
export type EyeStyle = 'round' | 'oval' | 'dot'
export type LookDirection = 'left' | 'right' | 'up' | 'down' | 'center'
export type Easing = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'
export type CharacterEyeLayer = { id: string; x: number; y: number; width: number; height: number; rotation: number; style: EyeStyle }
export type CharacterLookKeyframe = { id: string; time: number; direction: LookDirection }
export type CharacterTransformKeyframe = { id: string; time: number; x: number; y: number; scale: number; rotation: number; easing: Easing }
export type CharacterBlinkSettings = { enabled: boolean; intervalMinSeconds: number; intervalMaxSeconds: number; durationSeconds: number }
export type CharacterLayer = {
  id: string
  assetId: string
  x: number
  y: number
  scale: number
  rotation: number
  flipX: boolean
  eyeLayers?: CharacterEyeLayer[]
  eyeSpacing?: number
  blink?: CharacterBlinkSettings
  lookKeyframes?: CharacterLookKeyframe[]
  keyframes?: CharacterTransformKeyframe[]
}
export type Scene = { id: number; title: string; duration: number; color: string; note: string; image?: string; characterLayers?: CharacterLayer[]; transitionIn?: 'cut' | 'dissolve' | 'fade'; motion?: MotionPreset; motionAmount?: number; shotFraming?: string; shotMotion?: string; assetStrategy?: 'reuse' | 'new-image' }
export type SyncScene = { title: string; note: string; scriptExcerpt: string; duration: number; framing?: string; motion?: string; assetStrategy?: 'reuse' | 'new-image'; parentIndex?: number }
export type AssetMatch = { assetId: string; assetName: string; beatIndex: number; reason: string }
export type EditAction =
  | { type: 'set_scene_duration'; sceneId: number; duration: number }
  | { type: 'rename_scene'; sceneId: number; title: string }
  | { type: 'update_scene_note'; sceneId: number; note: string }
  | { type: 'set_scene_motion'; sceneId: number; motion: MotionPreset; amount?: number }
  | { type: 'set_scene_transition'; sceneId: number; transition: 'cut' | 'dissolve' | 'fade' }
  | { type: 'assign_scene_image'; sceneId: number; assetId: string }
  | { type: 'add_scene'; afterSceneId: number | null; title: string; duration: number; note: string }
  | { type: 'delete_scene'; sceneId: number }
  | { type: 'move_scene'; sceneId: number; afterSceneId: number | null }
export type HistorySnapshot = { scenes: Scene[]; project: string; scriptText: string; syncPlan: SyncScene[]; syncSummary: string; audioTrack: { name: string; url: string; duration: number; peaks: number[] } | null }
export type SavedProject = { characterRigSchemaVersion?: 1; scenes: Scene[]; active: number; project: string; scriptText: string; syncPlan: SyncScene[]; syncSummary: string }
