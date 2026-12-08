import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeAudio,
  canEncodeVideo,
} from 'mediabunny'
import type { RenderPlan } from './types'
import { getSceneAtTime } from './sceneAt'
import { drawFrame } from './drawFrame'
import { verifyExport } from './verifyExport'
import type { ExportReport } from './verifyExport'

export type ExportAsset = { id: string; url: string; type: string; kind?: string }
export type ExportProgress = {
  phase: 'preparing' | 'audio' | 'rendering' | 'finalizing' | 'verifying'
  framesDone: number
  totalFrames: number
  elapsedMs: number
  renderFps: number
  message: string
}
export type ExportRequest = {
  plan: RenderPlan
  assets: ExportAsset[]
  narrationUrl: string | null
  onProgress: (p: ExportProgress) => void
  signal?: AbortSignal
  allowSilentIfAudioUnsupported?: boolean
}
export type ExportResult = { blob: Blob; report: ExportReport }

type WakeLockHandle = { release: () => Promise<void> }
type NavigatorWithWakeLock = Navigator & {
  wakeLock?: { request: (type: 'screen') => Promise<WakeLockHandle> }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function collectSceneAssetIds(plan: RenderPlan, sceneIndex: number): Set<string> {
  const ids = new Set<string>()
  for (const index of [sceneIndex - 1, sceneIndex, sceneIndex + 1]) {
    const scene = plan.scenes[index]
    if (!scene) continue
    if (scene.imageAssetId) ids.add(scene.imageAssetId)
    for (const layer of scene.characterLayers) ids.add(layer.assetId)
  }
  return ids
}

async function loadBitmap(asset: ExportAsset, signal?: AbortSignal): Promise<ImageBitmap> {
  const response = await fetch(asset.url, { signal })
  if (!response.ok) {
    throw new Error(`Image request failed with HTTP ${response.status}`)
  }
  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  const image = new Image()
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve()
      image.onerror = () => reject(new Error('The image could not be decoded'))
      image.src = objectUrl
    })

    const width = image.naturalWidth
    const height = image.naturalHeight
    if (width <= 0 || height <= 0) throw new Error('The image has invalid dimensions')

    const longestSide = Math.max(width, height)
    if (longestSide <= 1600) return await createImageBitmap(blob)

    const scale = 1600 / longestSide
    return await createImageBitmap(blob, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'high',
    })
  } finally {
    image.onload = null
    image.onerror = null
    image.src = ''
    URL.revokeObjectURL(objectUrl)
  }
}

function reportProgress(
  request: ExportRequest,
  startedAt: number,
  phase: ExportProgress['phase'],
  framesDone: number,
  totalFrames: number,
  message: string,
  renderStartedAt?: number,
): void {
  const now = performance.now()
  const elapsedMs = Math.max(0, now - startedAt)
  const renderElapsedMs = Math.max(0, now - (renderStartedAt ?? startedAt))
  request.onProgress({
    phase,
    framesDone,
    totalFrames,
    elapsedMs,
    renderFps: renderElapsedMs > 0 ? framesDone / (renderElapsedMs / 1000) : 0,
    message,
  })
}

export async function exportVideo(request: ExportRequest): Promise<ExportResult> {
  const startedAt = performance.now()
  let wakeLock: WakeLockHandle | null = null
  let audioBuffer: AudioBuffer | null = null
  let output: Output | null = null
  let outputStarted = false
  let outputFinalized = false
  let videoSource: CanvasSource | null = null
  let audioSource: AudioBufferSource | null = null
  const images = new Map<string, ImageBitmap>()
  const failedAssetIds = new Set<string>()
  const warnings: string[] = []
  const notes: string[] = []

  try {
    reportProgress(request, startedAt, 'preparing', 0, 0, 'Preparing the render')

    try {
      const wakeLockApi = (navigator as NavigatorWithWakeLock).wakeLock
      if (wakeLockApi) wakeLock = await wakeLockApi.request('screen')
    } catch {
      // Wake locks are optional; rendering can continue without one.
    }

    const { width, height } = request.plan.size
    const fps = request.plan.fps
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      throw new Error('The render size is invalid.')
    }
    if (!Number.isFinite(fps) || fps <= 0) throw new Error('The frame rate is invalid.')

    const offscreenConstructor = (globalThis as typeof globalThis & {
      OffscreenCanvas?: new (width: number, height: number) => OffscreenCanvas
    }).OffscreenCanvas
    const canvas: HTMLCanvasElement | OffscreenCanvas = offscreenConstructor
      ? new offscreenConstructor(width, height)
      : Object.assign(document.createElement('canvas'), { width, height })
    const context = canvas.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null
    if (!context) throw new Error('This browser could not create a 2D canvas context.')

    const quality = new Quality('high')
    const videoSupported = await canEncodeVideo('avc', {
      width,
      height,
      frameRate: fps,
      quality,
    })
    if (!videoSupported) {
      throw new Error(`This browser cannot encode H.264 video at ${width}×${height} and ${fps} fps.`)
    }

    let includeAudio = Boolean(request.narrationUrl)
    if (request.narrationUrl) {
      reportProgress(request, startedAt, 'audio', 0, 0, 'Checking narration audio support')
      const audioSupported = await canEncodeAudio('aac', {
        numberOfChannels: 2,
        sampleRate: 48000,
        quality,
      })
      if (!audioSupported) {
        if (!request.allowSilentIfAudioUnsupported) {
          throw new Error('This browser cannot encode AAC narration audio. Choose silent export only if you want to continue without narration.')
        }
        includeAudio = false
        notes.push('Narration was omitted because AAC encoding is unsupported in this browser; silent export was explicitly allowed.')
        warnings.push('Narration was not included: AAC encoding is unsupported.')
      }
    }

    let narrationDuration = 0
    if (includeAudio && request.narrationUrl) {
      reportProgress(request, startedAt, 'audio', 0, 0, 'Loading and decoding narration')
      const audioResponse = await fetch(request.narrationUrl, { signal: request.signal })
      if (!audioResponse.ok) {
        throw new Error(`Narration request failed with HTTP ${audioResponse.status}.`)
      }
      const audioBytes = await audioResponse.arrayBuffer()
      const AudioContextConstructor = window.AudioContext
      if (!AudioContextConstructor) throw new Error('This browser does not provide the Web Audio API needed for narration.')
      const audioContext = new AudioContextConstructor({ sampleRate: 48000 })
      try {
        audioBuffer = await audioContext.decodeAudioData(audioBytes)
        narrationDuration = audioBuffer.duration
      } finally {
        await audioContext.close().catch(() => {})
      }
    }

    const sceneDuration = Math.max(0, request.plan.duration)
    const totalDuration = Math.max(sceneDuration, narrationDuration)
    if (!Number.isFinite(totalDuration) || totalDuration <= 0) {
      throw new Error('There is no video or narration duration to export.')
    }
    const totalFrames = Math.round(totalDuration * fps)
    if (totalFrames <= 0) throw new Error('The export duration is too short to produce a video frame.')

    const difference = narrationDuration - sceneDuration
    if (request.narrationUrl && includeAudio) {
      notes.push(`Scene duration: ${sceneDuration.toFixed(2)}s. Narration duration: ${narrationDuration.toFixed(2)}s. Difference (narration minus scenes): ${difference >= 0 ? '+' : ''}${difference.toFixed(2)}s.`)
      if (difference > 0.01) {
        notes.push(`Narration is ${difference.toFixed(2)}s longer than the scenes; the last scene is held.`)
      } else if (difference < -0.01) {
        notes.push(`Scenes are ${Math.abs(difference).toFixed(2)}s longer than the narration; the remainder is silent.`)
      }
    } else {
      notes.push(`Scene duration: ${sceneDuration.toFixed(2)}s. Narration duration: ${request.narrationUrl ? 'not decoded (silent export)' : '0.00s'}.`)
    }

    const assetById = new Map(request.assets.map(asset => [asset.id, asset]))
    const ensureImageWindow = async (sceneIndex: number): Promise<void> => {
      const needed = collectSceneAssetIds(request.plan, sceneIndex)
      for (const [id, bitmap] of images) {
        if (!needed.has(id)) {
          bitmap.close()
          images.delete(id)
        }
      }

      const missing = [...needed].filter(id => !images.has(id) && !failedAssetIds.has(id))
      const loadResults = await Promise.allSettled(missing.map(async id => {
        const asset = assetById.get(id)
        if (!asset) {
          failedAssetIds.add(id)
          warnings.push(`Missing image asset id: ${id}`)
          return
        }
        try {
          const bitmap = await loadBitmap(asset, request.signal)
          images.set(id, bitmap)
        } catch (error) {
          if (request.signal?.aborted) throw error
          failedAssetIds.add(id)
          warnings.push(`Image asset ${id} was skipped: ${errorMessage(error)}`)
        }
      }))
      const rejected = loadResults.find(result => result.status === 'rejected')
      if (rejected && rejected.status === 'rejected') throw rejected.reason
    }

    const target = new BufferTarget()
    output = new Output({
      format: new Mp4OutputFormat(),
      target,
    })
    videoSource = new CanvasSource(canvas, {
      codec: 'avc',
      quality,
    })
    output.addVideoTrack(videoSource, { frameRate: fps })

    if (includeAudio && audioBuffer) {
      audioSource = new AudioBufferSource({
        codec: 'aac',
        quality,
        transform: { numberOfChannels: 2, sampleRate: 48000 },
      })
      output.addAudioTrack(audioSource)
    }

    await output.start()
    outputStarted = true

    const renderStartedAt = performance.now()
    let audioAddError: unknown = null
    let audioAddPromise: Promise<void> = Promise.resolve()
    if (audioSource && audioBuffer) {
      const activeAudioSource = audioSource
      audioAddPromise = activeAudioSource.add(audioBuffer).catch(error => {
        audioAddError = error
      })
    }

    reportProgress(request, startedAt, 'rendering', 0, totalFrames, 'Rendering video frames', renderStartedAt)
    let framesDone = 0
    for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
      if (audioAddError) throw audioAddError
      if (request.signal?.aborted) {
        await output.cancel()
        throw new DOMException('Video export was cancelled.', 'AbortError')
      }

      const time = frameIndex / fps
      const scene = getSceneAtTime(request.plan, time)
      const sceneIndex = scene
        ? request.plan.scenes.findIndex(item => item.id === scene.id)
        : -1
      await ensureImageWindow(sceneIndex)
      if (request.signal?.aborted) {
        await output.cancel()
        throw new DOMException('Video export was cancelled.', 'AbortError')
      }
      drawFrame(context, request.plan, time, images as Map<string, ImageBitmap | HTMLImageElement>)
      await videoSource.add(time, 1 / fps)
      if (audioAddError) throw audioAddError
      framesDone++

      if (framesDone % 10 === 0 || framesDone === totalFrames) {
        await new Promise<void>(resolve => setTimeout(resolve, 0))
        reportProgress(
          request,
          startedAt,
          'rendering',
          framesDone,
          totalFrames,
          `Rendered ${framesDone} of ${totalFrames} frames`,
          renderStartedAt,
        )
      }
    }

    await audioAddPromise
    if (audioAddError) throw audioAddError
    if (audioSource) {
      audioSource.close()
      audioSource = null
    }
    videoSource.close()
    videoSource = null

    reportProgress(request, startedAt, 'finalizing', framesDone, totalFrames, 'Finalizing MP4 file', renderStartedAt)
    await output.finalize()
    outputFinalized = true

    const buffer = target.buffer
    if (!buffer || buffer.byteLength === 0) throw new Error('The MP4 encoder produced an empty file.')
    const blob = new Blob([buffer], { type: 'video/mp4' })
    if (blob.size === 0) throw new Error('The MP4 export is empty.')

    reportProgress(request, startedAt, 'verifying', framesDone, totalFrames, 'Verifying the finished MP4', renderStartedAt)
    const report = await verifyExport(blob, {
      width,
      height,
      fps,
      durationSeconds: totalFrames / fps,
      expectAudio: includeAudio,
      framesExpected: totalFrames,
    })
    report.warnings.push(...warnings)
    report.notes.push(...notes)
    report.missingImageCount = failedAssetIds.size
    reportProgress(request, startedAt, 'verifying', framesDone, totalFrames, report.ok
      ? 'Export verified'
      : 'Export finished, but verification found issues', renderStartedAt)

    return { blob, report }
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') throw error
    throw new Error(`Video export failed: ${errorMessage(error)}`)
  } finally {
    for (const bitmap of images.values()) bitmap.close()
    images.clear()

    if (output && outputStarted && !outputFinalized) {
      try {
        await output.cancel()
      } catch {
        // Preserve the original export error while still attempting cleanup.
      }
    } else {
      videoSource?.close()
      audioSource?.close()
    }

    if (wakeLock) {
      try {
        await wakeLock.release()
      } catch {
        // The browser may already have released the wake lock.
      }
    }
  }
}
