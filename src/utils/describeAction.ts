import type { Asset, EditAction, Scene } from '../types'

export function describeAction(action: EditAction, scenes: Scene[], assets: ReadonlyArray<Pick<Asset, 'id' | 'name'>> = []): string {
  if (action.type === 'add_scene') {
    return `Added scene “${action.title}” (${action.duration}s)`
  }

  const sceneIndex = scenes.findIndex(scene => scene.id === action.sceneId)
  const scene = scenes[sceneIndex]
  if (!scene) return 'Scene (not found)'

  const label = `Scene ${sceneIndex + 1} “${scene.title}”`
  switch (action.type) {
    case 'set_scene_duration':
      return `${label}: duration set to ${action.duration}s`
    case 'rename_scene':
      return `${label}: renamed to “${action.title}”`
    case 'update_scene_note':
      return `${label}: direction updated`
    case 'set_scene_motion':
      return `${label}: ${action.motion} motion${action.amount === undefined ? '' : ` (strength ${action.amount})`}`
    case 'set_scene_transition':
      return `${label}: transition set to ${action.transition}`
    case 'assign_scene_image': {
      const assetName = assets.find(asset => asset.id === action.assetId)?.name
      return assetName ? `${label}: image “${assetName}” assigned` : `${label}: image assigned`
    }
    case 'delete_scene':
      return `Deleted ${label}`
    case 'move_scene': {
      if (action.afterSceneId === null) return `Moved ${label} to the start`
      const afterIndex = scenes.findIndex(item => item.id === action.afterSceneId)
      return afterIndex < 0
        ? `Moved ${label} after scene (not found)`
        : `Moved ${label} after scene ${afterIndex + 1}`
    }
  }
  return 'Scene updated'
}
