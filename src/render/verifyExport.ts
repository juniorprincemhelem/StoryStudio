import {
  ALL_FORMATS,
  BlobSource,
  Input,
} from 'mediabunny'

export type ExportCheck = {
  name: string
  expected: string | number
  actual: string | number
  pass: boolean
}

export type ExportReport = {
  ok: boolean
  checks: ExportCheck[]
  blobSizeMB: number
  warnings: string[]
  notes: string[]
  missingImageCount?: number
}

type ExportExpectations = {
  width: number
  height: number
  fps: number
  durationSeconds: number
  expectAudio: boolean
  framesExpected: number
}

function makeCheck(
  name: string,
  expected: string | number,
  actual: string | number,
  pass: boolean,
): ExportCheck {
  return { name, expected, actual, pass }
}

function within(actual: number, expected: number, tolerance: number): boolean {
  return Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance
}

async function readVideoMetadata(blob: Blob): Promise<{
  duration: number
  width: number
  height: number
}> {
  const video = document.createElement('video')
  const objectUrl = URL.createObjectURL(blob)
  video.preload = 'metadata'
  video.muted = true
  try {
    return await new Promise((resolve, reject) => {
      video.onloadedmetadata = () => resolve({
        duration: video.duration,
        width: video.videoWidth,
        height: video.videoHeight,
      })
      video.onerror = () => reject(new Error('The browser could not read MP4 metadata.'))
      video.src = objectUrl
      video.load()
    })
  } finally {
    video.onloadedmetadata = null
    video.onerror = null
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(objectUrl)
  }
}

function makeUnmeasuredCheck(
  name: string,
  expected: string | number,
): ExportCheck {
  return makeCheck(name, expected, 'not measured', false)
}

export async function verifyExport(
  blob: Blob,
  expected: ExportExpectations,
): Promise<ExportReport> {
  const checks: ExportCheck[] = []
  const warnings: string[] = []
  const notes: string[] = []
  const blobSizeMB = blob.size / (1024 * 1024)

  let input: Input | null = null
  try {
    input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(blob),
    })
    const duration = await input.computeDuration()
    const videoTracks = await input.getVideoTracks()
    const videoTrack = videoTracks[0]
    if (!videoTrack) throw new Error('The finished MP4 contains no readable video track.')

    const [width, height, packetStats, audioTracks] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      videoTrack.computePacketStats(),
      input.getAudioTracks(),
    ])

    checks.push(makeCheck('Duration', expected.durationSeconds, duration,
      within(duration, expected.durationSeconds, 0.15)))
    checks.push(makeCheck('Video width', expected.width, width, width === expected.width))
    checks.push(makeCheck('Video height', expected.height, height, height === expected.height))
    checks.push(makeCheck('Video frame count', expected.framesExpected, packetStats.packetCount,
      Math.abs(packetStats.packetCount - expected.framesExpected) <= 2))
    checks.push(makeCheck('Average frame rate', expected.fps, packetStats.averagePacketRate,
      within(packetStats.averagePacketRate, expected.fps, 0.5)))

    const audioTrack = audioTracks[0]
    if (expected.expectAudio) {
      if (!audioTrack) {
        checks.push(makeCheck('Audio track', 'present', 'not present', false))
        checks.push(makeUnmeasuredCheck('Audio codec', 'aac'))
        checks.push(makeUnmeasuredCheck('Audio duration', 'measured'))
      } else {
        const [codec, audioDuration] = await Promise.all([
          audioTrack.getCodec(),
          audioTrack.computeDuration(),
        ])
        const codecName = codec ?? 'unknown'
        checks.push(makeCheck('Audio track', 'present', 'present', true))
        checks.push(makeCheck('Audio codec', 'aac', codecName, codecName === 'aac'))
        checks.push(makeCheck('Audio duration', 'greater than 0 seconds', audioDuration,
          Number.isFinite(audioDuration) && audioDuration > 0))
      }
    } else {
      const present = Boolean(audioTrack)
      checks.push(makeCheck('Audio track', 'not present', present ? 'present' : 'not present', !present))
      checks.push(makeCheck('Audio codec', 'not present', present ? (await audioTrack!.getCodec()) ?? 'unknown' : 'not present', !present))
      checks.push(makeCheck('Audio duration', 'not present', present ? await audioTrack!.computeDuration() : 'not present', !present))
    }
  } catch (error) {
    checks.length = 0
    warnings.push(`Mediabunny could not fully inspect the finished MP4: ${error instanceof Error ? error.message : String(error)}`)
    try {
      const metadata = await readVideoMetadata(blob)
      checks.push(makeCheck('Duration', expected.durationSeconds, metadata.duration,
        within(metadata.duration, expected.durationSeconds, 0.15)))
      checks.push(makeCheck('Video width', expected.width, metadata.width, metadata.width === expected.width))
      checks.push(makeCheck('Video height', expected.height, metadata.height, metadata.height === expected.height))
    } catch (fallbackError) {
      warnings.push(`Browser metadata fallback failed: ${fallbackError instanceof Error ? fallbackError.message : String(fallbackError)}`)
      checks.push(makeUnmeasuredCheck('Duration', expected.durationSeconds))
      checks.push(makeUnmeasuredCheck('Video width', expected.width))
      checks.push(makeUnmeasuredCheck('Video height', expected.height))
    }
    checks.push(makeUnmeasuredCheck('Video frame count', expected.framesExpected))
    checks.push(makeUnmeasuredCheck('Average frame rate', expected.fps))
    checks.push(makeUnmeasuredCheck('Audio track', expected.expectAudio ? 'present' : 'not present'))
    checks.push(makeUnmeasuredCheck('Audio codec', expected.expectAudio ? 'aac' : 'not present'))
    checks.push(makeUnmeasuredCheck('Audio duration', expected.expectAudio ? 'measured' : 'not present'))
    notes.push('Mediabunny verification was unavailable; HTMLVideoElement metadata is only a partial fallback.')
  } finally {
    input?.dispose()
  }

  return {
    ok: checks.length > 0 && checks.every(check => check.pass),
    checks,
    blobSizeMB: Number(blobSizeMB.toFixed(2)),
    warnings,
    notes,
  }
}
