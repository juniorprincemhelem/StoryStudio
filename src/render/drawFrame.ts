import type { RenderPlan, RenderScene } from './types'
import { getSceneAtTime } from './sceneAt'
import { getCharacterTransformAtTime } from './characterTransform'

type RenderImage = ImageBitmap | HTMLImageElement

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function easeInOut(progress: number): number {
  return progress < 0.5
    ? 2 * progress * progress
    : 1 - Math.pow(-2 * progress + 2, 2) / 2
}

function imageDimensions(image: RenderImage): { width: number; height: number } {
  if ('naturalWidth' in image) {
    return { width: image.naturalWidth, height: image.naturalHeight }
  }
  return { width: image.width, height: image.height }
}

function drawCover(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  image: RenderImage,
  width: number,
  height: number,
): void {
  const dimensions = imageDimensions(image)
  if (dimensions.width <= 0 || dimensions.height <= 0) return

  const sourceRatio = dimensions.width / dimensions.height
  const targetRatio = width / height
  let sourceX = 0
  let sourceY = 0
  let sourceWidth = dimensions.width
  let sourceHeight = dimensions.height

  if (sourceRatio > targetRatio) {
    sourceWidth = dimensions.height * targetRatio
    sourceX = (dimensions.width - sourceWidth) / 2
  } else {
    sourceHeight = dimensions.width / targetRatio
    sourceY = (dimensions.height - sourceHeight) / 2
  }

  ctx.drawImage(
    image,
    sourceX,
    sourceY,
    sourceWidth,
    sourceHeight,
    0,
    0,
    width,
    height,
  )
}

function drawBackground(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  scene: RenderScene,
  localTime: number,
  plan: RenderPlan,
  images: Map<string, RenderImage>,
): void {
  const { width, height } = plan.size
  ctx.fillStyle = scene.color || '#111318'
  ctx.fillRect(0, 0, width, height)

  const image = scene.imageAssetId ? images.get(scene.imageAssetId) : undefined
  if (!image) return

  const progress = scene.duration > 0
    ? easeInOut(clamp(localTime / scene.duration, 0, 1))
    : 1
  let scale = 1
  let translateX = 0
  let translateY = 0
  const amount = clamp(Number.isFinite(scene.motionAmount) ? scene.motionAmount : 12, 4, 24)

  switch (scene.motion) {
    case 'zoom-in':
      scale = 1 + (amount / 100) * progress
      break
    case 'zoom-out':
      scale = 1 + (amount / 100) * (1 - progress)
      break
    case 'pan-left':
      scale = 1.08
      translateX = width * (0.02 - 0.04 * progress)
      break
    case 'pan-right':
      scale = 1.08
      translateX = width * (-0.02 + 0.04 * progress)
      break
    case 'float':
      scale = 1.06 + 0.04 * progress
      translateX = width * (-0.01 + 0.02 * progress)
      translateY = height * (-0.005 + 0.01 * progress)
      break
    case 'none':
    default:
      break
  }

  // Export uses one eased move across the scene; the CSS preview intentionally ping-pongs.
  ctx.save()
  ctx.translate(width / 2 + translateX, height / 2 + translateY)
  ctx.scale(scale, scale)
  ctx.translate(-width / 2, -height / 2)
  drawCover(ctx, image, width, height)
  ctx.restore()
}

function drawCharacters(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  scene: RenderScene,
  localTime: number,
  plan: RenderPlan,
  images: Map<string, RenderImage>,
): void {
  const { width, height } = plan.size

  for (const layer of scene.characterLayers) {
    const image = images.get(layer.assetId)
    if (!image) continue

    const dimensions = imageDimensions(image)
    if (dimensions.width <= 0 || dimensions.height <= 0) continue

    const transform = getCharacterTransformAtTime(layer, localTime)
    const layerWidth = width * 0.28 * (transform.scale / 100)
    const layerHeight = height
    if (!Number.isFinite(layerWidth) || layerWidth <= 0) continue

    const fitScale = Math.min(layerWidth / dimensions.width, layerHeight / dimensions.height)
    const drawWidth = dimensions.width * fitScale
    const drawHeight = dimensions.height * fitScale
    const centerX = (transform.x / 100) * width
    const centerY = (transform.y / 100) * height

    ctx.save()
    ctx.translate(centerX, centerY)
    ctx.rotate((transform.rotation * Math.PI) / 180)
    ctx.scale(layer.flipX ? -1 : 1, 1)
    ctx.drawImage(image, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight)
    ctx.restore()
  }

  // TODO: Render eyeLayers, look keyframes, and deterministic blinking in a later commit.
}

function drawScene(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  plan: RenderPlan,
  scene: RenderScene,
  localTime: number,
  images: Map<string, RenderImage>,
): void {
  drawBackground(ctx, scene, localTime, plan, images)
  drawCharacters(ctx, scene, localTime, plan, images)
}

export function drawFrame(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  plan: RenderPlan,
  time: number,
  images: Map<string, ImageBitmap | HTMLImageElement>,
): void {
  try {
    const { width, height } = plan.size
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return

    ctx.save()
    ctx.globalAlpha = 1
    ctx.fillStyle = '#111318'
    ctx.fillRect(0, 0, width, height)

    const scene = getSceneAtTime(plan, time)
    if (!scene) {
      ctx.restore()
      return
    }

    const safeTime = Number.isFinite(time) ? time : 0
    const localTime = clamp(safeTime - scene.start, 0, Math.max(0, scene.duration))
    const sceneIndex = plan.scenes.findIndex(item => item.id === scene.id)
    const transitionDuration = scene.transitionIn === 'fade' ? 0.55
      : scene.transitionIn === 'dissolve' ? 0.7
      : 0
    const transitionProgress = transitionDuration > 0
      ? clamp(localTime / transitionDuration, 0, 1)
      : 1

    if (transitionDuration > 0 && localTime < transitionDuration && sceneIndex > 0) {
      const previous = plan.scenes[sceneIndex - 1]
      drawScene(ctx, plan, previous, previous.duration, images)
    }

    if (transitionDuration > 0 && localTime < transitionDuration) {
      const initialOpacity = scene.transitionIn === 'dissolve' ? 0.15 : 0
      ctx.globalAlpha = initialOpacity + (1 - initialOpacity) * transitionProgress
    }

    drawScene(ctx, plan, scene, localTime, images)
    ctx.restore()
  } catch {
    try {
      ctx.restore()
    } catch {
      // Keep malformed or unavailable render inputs from escaping the frame renderer.
    }
  }
}
