export type VideoSupportResult = {
  codec: string
  width: number
  height: number
  framerate: number
  bitrate: number
  hardwareAcceleration: 'prefer-hardware' | 'prefer-software'
  supported: boolean
  error?: string
}

export type AudioSupportResult = {
  codec: string
  sampleRate: number
  numberOfChannels: number
  bitrate: number
  supported: boolean
  error?: string
}

export type RenderBenchmarkResult = {
  width: number
  height: number
  targetFrames: number
  encodedFrames: number
  elapsedMs: number
  framesPerSecond: number
  outputBytes: number
  estimatedSixMinuteRenderMs: number | null
  error?: string
}

export type RenderProbeReport = {
  environment: {
    userAgent: string
    hardwareConcurrency: number | null
    deviceMemory: number | null
    videoEncoder: boolean
    audioEncoder: boolean
    videoFrame: boolean
    audioData: boolean
    offscreenCanvas: boolean
    wakeLock: boolean
    compressionStream: boolean
  }
  videoSupport: VideoSupportResult[]
  audioSupport: AudioSupportResult[]
  benchmark: RenderBenchmarkResult | null
  summary: string
}

type ProbeConfig = {
  codec: string
  width: number
  height: number
  framerate: number
  bitrate: number
  hardwareAcceleration: 'prefer-hardware' | 'prefer-software'
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function runRenderProbe(
  onProgress: (message: string) => void,
): Promise<RenderProbeReport> {
  const report: RenderProbeReport = {
    environment: {
      userAgent: '',
      hardwareConcurrency: null,
      deviceMemory: null,
      videoEncoder: false,
      audioEncoder: false,
      videoFrame: false,
      audioData: false,
      offscreenCanvas: false,
      wakeLock: false,
      compressionStream: false,
    },
    videoSupport: [],
    audioSupport: [],
    benchmark: null,
    summary: 'The 720p encoding benchmark did not run.',
  }

  try {
    try {
      onProgress('Checking browser and device capabilities…')
      const root = globalThis as any
      const nav = root.navigator
      report.environment = {
        userAgent: typeof nav?.userAgent === 'string' ? nav.userAgent : '',
        hardwareConcurrency: typeof nav?.hardwareConcurrency === 'number' ? nav.hardwareConcurrency : null,
        deviceMemory: typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : null,
        videoEncoder: typeof root.VideoEncoder !== 'undefined',
        audioEncoder: typeof root.AudioEncoder !== 'undefined',
        videoFrame: typeof root.VideoFrame !== 'undefined',
        audioData: typeof root.AudioData !== 'undefined',
        offscreenCanvas: typeof root.OffscreenCanvas !== 'undefined',
        wakeLock: typeof nav?.wakeLock !== 'undefined',
        compressionStream: typeof root.CompressionStream !== 'undefined',
      }
    } catch (error) {
      onProgress(`Some environment checks failed: ${errorMessage(error)}`)
    }

    onProgress('Testing H.264 video configurations…')
    const videoApi = (globalThis as any).VideoEncoder
    const sizes = [
      { width: 720, height: 1280, bitrate: 4_000_000 },
      { width: 1280, height: 720, bitrate: 4_000_000 },
      { width: 720, height: 720, bitrate: 4_000_000 },
      { width: 1080, height: 1920, bitrate: 8_000_000 },
      { width: 1920, height: 1080, bitrate: 8_000_000 },
    ]
    const codecs = ['avc1.42001f', 'avc1.640028']
    const accelerationModes: Array<'prefer-hardware' | 'prefer-software'> = [
      'prefer-hardware',
      'prefer-software',
    ]

    for (const size of sizes) {
      for (const codec of codecs) {
        for (const hardwareAcceleration of accelerationModes) {
          const config: ProbeConfig = {
            codec,
            width: size.width,
            height: size.height,
            framerate: 30,
            bitrate: size.bitrate,
            hardwareAcceleration,
          }
          const result: VideoSupportResult = { ...config, supported: false }
          try {
            if (!videoApi || typeof videoApi.isConfigSupported !== 'function') {
              result.error = 'VideoEncoder.isConfigSupported is unavailable.'
            } else {
              const support = await videoApi.isConfigSupported(config)
              result.supported = support?.supported === true
            }
          } catch (error) {
            result.error = errorMessage(error)
          }
          report.videoSupport.push(result)
        }
      }
    }

    onProgress('Testing AAC and Opus audio configurations…')
    const audioApi = (globalThis as any).AudioEncoder
    for (const codec of ['mp4a.40.2', 'opus']) {
      for (const sampleRate of [44100, 48000]) {
        const config = { codec, sampleRate, numberOfChannels: 2, bitrate: 128_000 }
        const result: AudioSupportResult = { ...config, supported: false }
        try {
          if (!audioApi || typeof audioApi.isConfigSupported !== 'function') {
            result.error = 'AudioEncoder.isConfigSupported is unavailable.'
          } else {
            const support = await audioApi.isConfigSupported(config)
            result.supported = support?.supported === true
          }
        } catch (error) {
          result.error = errorMessage(error)
        }
        report.audioSupport.push(result)
      }
    }

    const supported720 = report.videoSupport.find(
      item => item.width === 720 && item.height === 1280 && item.supported,
    )

    if (report.environment.videoEncoder && supported720) {
      onProgress('Benchmarking 90 frames at 720×1280…')
      const benchmark: RenderBenchmarkResult = {
        width: 720,
        height: 1280,
        targetFrames: 90,
        encodedFrames: 0,
        elapsedMs: 0,
        framesPerSecond: 0,
        outputBytes: 0,
        estimatedSixMinuteRenderMs: null,
      }
      const startedAt = performance.now()
      let encoder: any = null
      let canvas: any = null
      let firstError = ''

      try {
        const root = globalThis as any
        if (typeof root.OffscreenCanvas === 'function') {
          canvas = new root.OffscreenCanvas(720, 1280)
        } else {
          canvas = document.createElement('canvas')
          canvas.width = 720
          canvas.height = 1280
        }

        const context = canvas.getContext('2d')
        if (!context) throw new Error('A 2D canvas context could not be created.')

        const Encoder = root.VideoEncoder
        encoder = new Encoder({
          output: (chunk: any) => {
            benchmark.encodedFrames++
            benchmark.outputBytes += typeof chunk?.byteLength === 'number' ? chunk.byteLength : 0
          },
          error: (error: unknown) => {
            if (!firstError) firstError = errorMessage(error)
          },
        })

        encoder.configure({
          codec: supported720.codec,
          width: 720,
          height: 1280,
          framerate: 30,
          bitrate: 4_000_000,
          hardwareAcceleration: supported720.hardwareAcceleration,
        })

        for (let frameIndex = 0; frameIndex < 90; frameIndex++) {
          const progress = frameIndex / 89
          const gradient = context.createLinearGradient(0, 0, 720, 1280)
          gradient.addColorStop(0, '#14233b')
          gradient.addColorStop(1, '#49315b')
          context.fillStyle = gradient
          context.fillRect(0, 0, 720, 1280)

          context.fillStyle = '#ffffff'
          context.font = 'bold 42px sans-serif'
          context.fillText('StoryStudio render check', 42, 100)
          context.font = '26px sans-serif'
          context.fillText(`Frame ${frameIndex + 1} / 90`, 42, 150)

          const rectangleX = 40 + progress * 520
          const rectangleY = 570 + Math.sin(progress * Math.PI * 4) * 90
          context.fillStyle = '#f5b942'
          context.fillRect(rectangleX, rectangleY, 150, 110)

          const Frame = root.VideoFrame
          if (typeof Frame !== 'function') throw new Error('VideoFrame is unavailable.')
          const frame = new Frame(canvas, {
            timestamp: Math.round((frameIndex * 1_000_000) / 30),
            duration: Math.round(1_000_000 / 30),
          })
          try {
            encoder.encode(frame)
          } finally {
            frame.close()
          }

          await new Promise<void>(resolve => setTimeout(resolve, 1))
          if (firstError) throw new Error(firstError)
        }

        await encoder.flush()
        if (firstError) throw new Error(firstError)
      } catch (error) {
        benchmark.error = firstError || errorMessage(error)
      } finally {
        if (encoder) {
          try {
            if (encoder.state !== 'closed') encoder.close()
          } catch {
            // Encoder may already have closed after an error.
          }
        }
        if (canvas && typeof canvas.width === 'number') {
          try {
            canvas.width = 0
            canvas.height = 0
          } catch {
            // Releasing the canvas is best-effort.
          }
        }
      }

      benchmark.elapsedMs = Math.max(0, performance.now() - startedAt)
      benchmark.framesPerSecond = benchmark.elapsedMs > 0
        ? benchmark.encodedFrames / (benchmark.elapsedMs / 1000)
        : 0
      benchmark.estimatedSixMinuteRenderMs = benchmark.framesPerSecond > 0
        ? (10_800 / benchmark.framesPerSecond) * 1000
        : null
      report.benchmark = benchmark
      report.summary = benchmark.framesPerSecond > 0
        ? `720p benchmark: ${benchmark.framesPerSecond.toFixed(1)} fps.`
        : '720p benchmark ran but did not produce a measurable frame rate.'
    } else {
      onProgress('Skipping the benchmark because a supported 720×1280 H.264 configuration was not verified.')
      report.summary = '720p benchmark not run: no supported 720×1280 H.264 configuration was verified.'
    }
  } catch (error) {
    report.summary = `Render check could not complete: ${errorMessage(error)}`
  }

  return report
}
