import type { RenderPlan, RenderScene } from './types'

export function getSceneAtTime(plan: RenderPlan, time: number): RenderScene | null {
  const scenes = plan.scenes
  if (!scenes.length) return null

  const safeTime = Number.isFinite(time) ? time : 0
  for (let index = 0; index < scenes.length; index++) {
    const scene = scenes[index]
    const end = scene.start + scene.duration
    if (safeTime >= scene.start && safeTime < end) return scene
    if (scene.duration === 0 && safeTime === scene.start) continue
  }

  if (safeTime < scenes[0].start) return scenes[0]
  return scenes[scenes.length - 1]
}
