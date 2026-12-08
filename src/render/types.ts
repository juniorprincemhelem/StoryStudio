import type { CharacterLayer, MotionPreset, Scene } from '../types'

export type RenderSize = { width: number; height: number }

export function getRenderSize(aspect: '16:9' | '9:16' | '1:1'): RenderSize {
  if (aspect === '9:16') return { width: 720, height: 1280 }
  if (aspect === '1:1') return { width: 720, height: 720 }
  return { width: 1280, height: 720 }
}

export type RenderScene = {
  id: number
  start: number
  duration: number
  imageAssetId: string | null
  motion: MotionPreset | 'none'
  motionAmount: number
  transitionIn: 'cut' | 'dissolve' | 'fade'
  characterLayers: CharacterLayer[]
  color: string
}

export type RenderPlan = {
  size: RenderSize
  fps: number
  duration: number
  scenes: RenderScene[]
}

export function buildRenderPlan(
  scenes: Scene[],
  aspect: '16:9' | '9:16' | '1:1',
  fps: number,
): RenderPlan {
  let start = 0
  const renderScenes = scenes.map(scene => {
    const duration = Number.isFinite(scene.duration) ? Math.max(0, scene.duration) : 0
    const renderScene: RenderScene = {
      id: scene.id,
      start,
      duration,
      imageAssetId: scene.image ?? null,
      motion: scene.motion ?? 'none',
      motionAmount: scene.motionAmount ?? 12,
      transitionIn: scene.transitionIn ?? 'cut',
      characterLayers: scene.characterLayers ?? [],
      color: scene.color,
    }
    start += duration
    return renderScene
  })

  return {
    size: getRenderSize(aspect),
    fps,
    duration: start,
    scenes: renderScenes,
  }
}
