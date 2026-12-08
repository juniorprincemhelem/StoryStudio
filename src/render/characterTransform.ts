import type { CharacterLayer } from '../types'

export type CharacterTransform = {
  x: number
  y: number
  scale: number
  rotation: number
}

export function getCharacterTransformAtTime(
  layer: CharacterLayer,
  time: number,
): CharacterTransform {
  const frames = [...(layer.keyframes ?? [])]
    .filter(frame => Number.isFinite(frame.time))
    .sort((left, right) => left.time - right.time)
  const base = { x: layer.x, y: layer.y, scale: layer.scale, rotation: layer.rotation }

  if (!frames.length || time < frames[0].time) return base

  if (time >= frames[frames.length - 1].time) {
    const last = frames[frames.length - 1]
    return { x: last.x, y: last.y, scale: last.scale, rotation: last.rotation }
  }

  const nextIndex = frames.findIndex(frame => frame.time > time)
  if (nextIndex <= 0) {
    const first = frames[0]
    return { x: first.x, y: first.y, scale: first.scale, rotation: first.rotation }
  }

  const from = frames[nextIndex - 1]
  const to = frames[nextIndex]
  const progress = Math.max(
    0,
    Math.min(1, (time - from.time) / Math.max(0.0001, to.time - from.time)),
  )
  const eased = from.easing === 'ease-in' ? progress * progress
    : from.easing === 'ease-out' ? 1 - (1 - progress) * (1 - progress)
    : from.easing === 'ease-in-out'
      ? progress < 0.5
        ? 2 * progress * progress
        : 1 - Math.pow(-2 * progress + 2, 2) / 2
      : progress

  return {
    x: from.x + (to.x - from.x) * eased,
    y: from.y + (to.y - from.y) * eased,
    scale: from.scale + (to.scale - from.scale) * eased,
    rotation: from.rotation + (to.rotation - from.rotation) * eased,
  }
}
