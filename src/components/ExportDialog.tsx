import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import type { Scene } from '../types'
import { buildRenderPlan } from '../render/types'
import { exportVideo } from '../render/exportVideo'
import type { ExportAsset, ExportProgress, ExportResult } from '../render/exportVideo'

type ExportAspect = '16:9' | '9:16' | '1:1'

type ExportDialogProps = {
  open: boolean
  onClose: () => void
  scenes: Scene[]
  assets: ExportAsset[]
  narrationUrl: string | null
  narrationName: string | null
  narrationDuration: number | null
  defaultAspect: ExportAspect
}

const styles: Record<string, CSSProperties> = {
  overlay: {
    position: 'fixed',
    inset: 0,
    zIndex: 50,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 10,
    background: 'rgba(3, 5, 12, .78)',
    backdropFilter: 'blur(9px)',
  },
  modal: {
    width: 'min(100%, 620px)',
    maxHeight: 'min(92dvh, 900px)',
    overflowY: 'auto',
    overscrollBehavior: 'contain',
    border: '1px solid rgba(167, 139, 250, .3)',
    borderRadius: 16,
    background: '#111520',
    color: '#e8eaf2',
    boxShadow: '0 24px 90px rgba(0,0,0,.6)',
    padding: 18,
  },
  header: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 16,
  },
  title: { margin: 0, fontSize: 18, fontWeight: 700, color: '#f1efff' },
  subtitle: { margin: '5px 0 0', color: '#929bad', fontSize: 12, lineHeight: 1.5 },
  close: {
    flex: '0 0 auto',
    width: 40,
    height: 40,
    borderRadius: 9,
    border: '1px solid #ffffff1c',
    background: '#ffffff08',
    color: '#c8c2dc',
    fontSize: 22,
  },
  section: {
    padding: 13,
    marginBottom: 12,
    border: '1px solid #ffffff12',
    borderRadius: 11,
    background: '#ffffff05',
  },
  sectionTitle: {
    margin: '0 0 12px',
    color: '#c9bbff',
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: '.08em',
    textTransform: 'uppercase',
  },
  fieldGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))',
    gap: 10,
  },
  field: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 },
  label: { color: '#aab1c1', fontSize: 12, fontWeight: 600 },
  select: {
    width: '100%',
    minHeight: 43,
    padding: '9px 10px',
    border: '1px solid #ffffff20',
    borderRadius: 8,
    background: '#0b0f19',
    color: '#e8eaf2',
    fontSize: 14,
  },
  info: { color: '#aeb5c6', fontSize: 12, lineHeight: 1.6, margin: '10px 0 0' },
  warning: {
    padding: 10,
    border: '1px solid #f0ad6540',
    borderRadius: 8,
    background: '#f0ad650d',
    color: '#f0c58e',
    fontSize: 12,
    lineHeight: 1.55,
    marginTop: 10,
  },
  checkboxRow: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 10,
    marginTop: 12,
    color: '#c7cbd6',
    fontSize: 12,
    lineHeight: 1.5,
  },
  checkbox: { width: 18, height: 18, flex: '0 0 auto', accentColor: '#a78bfa' },
  note: { margin: '11px 0 0', color: '#929bad', fontSize: 11, lineHeight: 1.5 },
  buttonRow: { display: 'flex', flexWrap: 'wrap', gap: 9, marginTop: 14 },
  primary: {
    minHeight: 44,
    padding: '10px 17px',
    border: '1px solid #a78bfa55',
    borderRadius: 9,
    background: 'linear-gradient(120deg,#8268e8,#6551c8)',
    color: '#fff',
    fontSize: 13,
    fontWeight: 700,
  },
  secondary: {
    minHeight: 44,
    padding: '10px 16px',
    border: '1px solid #ffffff20',
    borderRadius: 9,
    background: '#ffffff08',
    color: '#d1d5e0',
    fontSize: 13,
    fontWeight: 600,
  },
  disabled: { opacity: .42, cursor: 'not-allowed' },
  progressTrack: {
    height: 10,
    overflow: 'hidden',
    borderRadius: 20,
    background: '#ffffff15',
    margin: '12px 0 8px',
  },
  progressFill: {
    height: '100%',
    borderRadius: 20,
    background: 'linear-gradient(90deg,#7c5cff,#b39bff)',
    transition: 'width .15s linear',
  },
  muted: { color: '#929bad', fontSize: 12, lineHeight: 1.55 },
  video: {
    display: 'block',
    width: '100%',
    maxHeight: 340,
    marginTop: 10,
    borderRadius: 9,
    background: '#05070c',
  },
  download: {
    minHeight: 44,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '10px 16px',
    border: '1px solid #a78bfa55',
    borderRadius: 9,
    background: 'linear-gradient(120deg,#8268e8,#6551c8)',
    color: '#fff',
    fontSize: 13,
    fontWeight: 700,
    textDecoration: 'none',
  },
  failed: {
    padding: 12,
    border: '1px solid #f8717160',
    borderRadius: 9,
    background: '#f8717114',
    color: '#ffb1b1',
    fontSize: 13,
    lineHeight: 1.55,
  },
  tableWrap: { overflowX: 'auto', marginTop: 10 },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 11, textAlign: 'left' },
  cell: { padding: '9px 7px', borderBottom: '1px solid #ffffff12', verticalAlign: 'top' },
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00'
  const whole = Math.floor(seconds)
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor((whole % 3600) / 60)
  const remainder = whole % 60
  return hours > 0
    ? hours + ':' + String(minutes).padStart(2, '0') + ':' + String(remainder).padStart(2, '0')
    : minutes + ':' + String(remainder).padStart(2, '0')
}

function formatElapsed(milliseconds: number): string {
  return formatDuration(milliseconds / 1000)
}

function createFilename(): string {
  const now = new Date()
  const date = now.getFullYear()
    + String(now.getMonth() + 1).padStart(2, '0')
    + String(now.getDate()).padStart(2, '0')
  const time = String(now.getHours()).padStart(2, '0')
    + String(now.getMinutes()).padStart(2, '0')
  return 'storystudio-' + date + '-' + time + '.mp4'
}

function formatCheckValue(value: string | number): string {
  return typeof value === 'number' ? String(Number(value.toFixed(3))) : value
}

export function ExportDialog({
  open,
  onClose,
  scenes,
  assets,
  narrationUrl,
  narrationName,
  narrationDuration,
  defaultAspect,
}: ExportDialogProps) {
  const [aspect, setAspect] = useState<ExportAspect>(defaultAspect)
  const [fps, setFps] = useState<24 | 30>(30)
  const [allowSilent, setAllowSilent] = useState(false)
  const [isRendering, setIsRendering] = useState(false)
  const [progress, setProgress] = useState<ExportProgress | null>(null)
  const [result, setResult] = useState<ExportResult | null>(null)
  const [resultUrl, setResultUrl] = useState<string | null>(null)
  const [filename, setFilename] = useState('')
  const [error, setError] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const controllerRef = useRef<AbortController | null>(null)

  const sceneDuration = scenes.reduce((sum, scene) => {
    const duration = Number.isFinite(scene.duration) ? Math.max(0, scene.duration) : 0
    return sum + duration
  }, 0)
  const hasRenderableScenes = scenes.length > 0 && scenes.some(scene =>
    Number.isFinite(scene.duration) && scene.duration > 0,
  )
  const mismatch = narrationDuration === null ? 0 : narrationDuration - sceneDuration
  const progressPercent = progress && progress.totalFrames > 0
    ? Math.max(0, Math.min(100, progress.framesDone / progress.totalFrames * 100))
    : 0
  const estimatedRemainingMs = progress && progress.framesDone >= 10 && progress.renderFps > 0
    ? Math.max(0, (progress.totalFrames - progress.framesDone) / progress.renderFps * 1000)
    : null

  useEffect(() => {
    if (open) {
      setAspect(defaultAspect)
      setFps(30)
      setAllowSilent(false)
      setError('')
      setCancelled(false)
    } else {
      controllerRef.current?.abort()
      setResultUrl(null)
      setResult(null)
    }
  }, [open, defaultAspect])

  useEffect(() => {
    return () => {
      if (resultUrl) URL.revokeObjectURL(resultUrl)
    }
  }, [resultUrl])

  function closeDialog(): void {
    if (isRendering) {
      const shouldCancel = window.confirm('An export is still running. Cancel the export and close this screen?')
      if (!shouldCancel) return
      controllerRef.current?.abort()
    }
    setResultUrl(null)
    setResult(null)
    onClose()
  }

  async function startExport(): Promise<void> {
    if (!hasRenderableScenes || isRendering) return
    if (resultUrl) {
      URL.revokeObjectURL(resultUrl)
      setResultUrl(null)
    }
    setResult(null)
    setProgress(null)
    setError('')
    setCancelled(false)
    setFilename(createFilename())
    const controller = new AbortController()
    controllerRef.current = controller
    setIsRendering(true)

    try {
      const plan = buildRenderPlan(scenes, aspect, fps)
      const exported = await exportVideo({
        plan,
        assets,
        narrationUrl,
        signal: controller.signal,
        allowSilentIfAudioUnsupported: allowSilent,
        onProgress: nextProgress => setProgress(nextProgress),
      })
      const url = URL.createObjectURL(exported.blob)
      setResult(exported)
      setResultUrl(url)
    } catch (caught) {
      if (caught instanceof Error && caught.name === 'AbortError') {
        setCancelled(true)
      } else {
        setError(caught instanceof Error ? caught.message : String(caught))
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      setIsRendering(false)
    }
  }

  function cancelExport(): void {
    controllerRef.current?.abort()
  }

  if (!open) return null

  const fieldStyle = styles.field
  const isVerified = result?.report.ok === true
  const failedChecks = result?.report.checks.filter(check => !check.pass) ?? []

  return (
    <div
      style={styles.overlay}
      onMouseDown={event => {
        if (event.target === event.currentTarget) closeDialog()
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-dialog-title"
        style={styles.modal}
        onMouseDown={event => event.stopPropagation()}
      >
        <header style={styles.header}>
          <div>
            <h2 id="export-dialog-title" style={styles.title}>Export video</h2>
            <p style={styles.subtitle}>Render your scenes into an MP4 file on this device.</p>
          </div>
          <button type="button" aria-label="Close export dialog" style={styles.close} onClick={closeDialog}>×</button>
        </header>

        {!isRendering && !result && !error && !cancelled && (
          <section style={styles.section}>
            <h3 style={styles.sectionTitle}>Export settings</h3>
            <div style={styles.fieldGrid}>
              <label style={fieldStyle}>
                <span style={styles.label}>Aspect ratio</span>
                <select style={styles.select} value={aspect} onChange={event => setAspect(event.target.value as ExportAspect)}>
                  <option value="16:9">16:9 · Landscape</option>
                  <option value="9:16">9:16 · Portrait</option>
                  <option value="1:1">1:1 · Square</option>
                </select>
              </label>
              <label style={fieldStyle}>
                <span style={styles.label}>Frame rate</span>
                <select style={styles.select} value={fps} onChange={event => setFps(Number(event.target.value) as 24 | 30)}>
                  <option value={24}>24 fps</option>
                  <option value={30}>30 fps</option>
                </select>
              </label>
            </div>
            <p style={styles.info}><strong>Quality:</strong> 720p (1280x720 / 720x1280 / 720x720)</p>
            <p style={styles.info}><strong>Total scene length:</strong> {formatDuration(sceneDuration)}</p>
            {narrationUrl ? (
              <>
                <p style={styles.info}>
                  <strong>Narration:</strong> {formatDuration(narrationDuration ?? 0)}
                  {narrationName ? ' · ' + narrationName : ''}
                </p>
                {Math.abs(mismatch) > 0.05 && (
                  <p style={styles.warning}>
                    {mismatch > 0
                      ? 'Your narration is ' + Math.abs(mismatch).toFixed(1) + ' seconds longer than the scenes. The final scene will stay on screen until the narration ends.'
                      : 'Your narration is ' + Math.abs(mismatch).toFixed(1) + ' seconds shorter than the scenes. The remaining video will have no audio.'}
                    {' '}The narration will never be shortened or sped up.
                  </p>
                )}
                {Math.abs(mismatch) <= 0.05 && (
                  <p style={styles.info}>Narration and scene lengths are approximately matched. The narration will never be shortened or sped up.</p>
                )}
              </>
            ) : (
              <p style={styles.warning}>No narration loaded: the video will have no audio</p>
            )}
            <label style={styles.checkboxRow}>
              <input
                type="checkbox"
                style={styles.checkbox}
                checked={allowSilent}
                onChange={event => setAllowSilent(event.target.checked)}
              />
              <span>If this browser can't encode AAC audio, export without audio</span>
            </label>
            <p style={styles.note}>Keep this screen on and this tab open while rendering.</p>
            <div style={styles.buttonRow}>
              <button
                type="button"
                style={{ ...styles.primary, ...(!hasRenderableScenes ? styles.disabled : {}) }}
                disabled={!hasRenderableScenes}
                onClick={() => void startExport()}
              >
                {error ? 'Try again' : 'Start export'}
              </button>
              <button type="button" style={styles.secondary} onClick={closeDialog}>Close</button>
            </div>
            {!hasRenderableScenes && <p style={styles.warning}>Add at least one scene with a duration greater than zero before exporting.</p>}
            {error && <p role="alert" style={{ ...styles.warning, borderColor: '#f8717160', color: '#ffb1b1' }}>{error}</p>}
          </section>
        )}

        {isRendering && (
          <section style={styles.section}>
            <h3 style={styles.sectionTitle}>Rendering</h3>
            <p style={{ ...styles.info, marginTop: 0, color: '#c9bbff' }}>Phase: {progress?.phase ?? 'preparing'}</p>
            <p style={styles.info}>{progress?.message ?? 'Preparing export…'}</p>
            <div
              role="progressbar"
              aria-label="Video frames rendered"
              aria-valuemin={0}
              aria-valuemax={progress?.totalFrames ?? 0}
              aria-valuenow={progress?.framesDone ?? 0}
              style={styles.progressTrack}
            >
              <div style={{ ...styles.progressFill, width: progressPercent + '%' }} />
            </div>
            <p style={styles.info}>
              {progress && progress.totalFrames > 0
                ? progress.framesDone + ' / ' + progress.totalFrames + ' frames'
                : 'Waiting for frame rendering to begin'}
            </p>
            <p style={styles.info}>
              Render speed: {progress && progress.framesDone > 0 ? progress.renderFps.toFixed(1) + ' fps' : 'Measuring…'}
            </p>
            <p style={styles.info}>Elapsed: {progress ? formatElapsed(progress.elapsedMs) : '—'}</p>
            {estimatedRemainingMs !== null && (
              <p style={styles.info}>Estimated time remaining: {formatElapsed(estimatedRemainingMs)}</p>
            )}
            <div style={styles.buttonRow}>
              <button type="button" style={styles.secondary} onClick={cancelExport}>Cancel export</button>
            </div>
          </section>
        )}

        {cancelled && !isRendering && !result && (
          <section style={styles.section}>
            <p style={styles.info}>Export cancelled.</p>
            <div style={styles.buttonRow}>
              <button type="button" style={styles.primary} onClick={() => void startExport()}>Start again</button>
              <button type="button" style={styles.secondary} onClick={closeDialog}>Close</button>
            </div>
          </section>
        )}

        {error && !isRendering && !result && !cancelled && (
          <section style={styles.section}>
            <div role="alert" style={styles.failed}>{error}</div>
            <div style={styles.buttonRow}>
              <button type="button" style={styles.primary} onClick={() => void startExport()}>Try again</button>
              <button type="button" style={styles.secondary} onClick={closeDialog}>Close</button>
            </div>
          </section>
        )}

        {result && resultUrl && (
          <section style={styles.section}>
            {isVerified ? (
              <p style={{ ...styles.info, color: '#a8d9bd', marginTop: 0 }}>Export completed and passed verification.</p>
            ) : (
              <div role="alert" style={styles.failed}>
                <strong>This file did not pass verification.</strong>
                {failedChecks.length > 0 ? (
                  <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                    {failedChecks.map(check => <li key={check.name}>{check.name}: expected {formatCheckValue(check.expected)}, got {formatCheckValue(check.actual)}</li>)}
                  </ul>
                ) : <p style={{ margin: '7px 0 0' }}>The verification checks could not be completed.</p>}
                <p style={{ margin: '7px 0 0' }}>You can still preview and download the MP4, but check the report before using it.</p>
              </div>
            )}
            <video controls playsInline preload="metadata" src={resultUrl} style={styles.video}>
              Your browser does not support MP4 video playback.
            </video>
            <div style={styles.buttonRow}>
              <a href={resultUrl} download={filename || 'storystudio-export.mp4'} style={styles.download}>Download MP4</a>
              <button type="button" style={styles.secondary} onClick={() => void startExport()}>Export again</button>
              <button type="button" style={styles.secondary} onClick={closeDialog}>Close</button>
            </div>
            <h3 style={{ ...styles.sectionTitle, marginTop: 20 }}>Verification report</h3>
            <p style={styles.info}>File size: {result.report.blobSizeMB.toFixed(2)} MB</p>
            <div style={styles.tableWrap}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    <th style={styles.cell}>Check</th>
                    <th style={styles.cell}>Expected</th>
                    <th style={styles.cell}>Actual</th>
                    <th style={styles.cell}>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {result.report.checks.map((check, index) => (
                    <tr key={check.name + '-' + index}>
                      <td style={styles.cell}>{check.name}</td>
                      <td style={styles.cell}>{formatCheckValue(check.expected)}</td>
                      <td style={styles.cell}>{formatCheckValue(check.actual)}</td>
                      <td style={{ ...styles.cell, color: check.pass ? '#a8d9bd' : '#ffaaaa', fontWeight: 700 }}>
                        {check.pass ? '✓ Pass' : '✕ Fail'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.report.warnings.length > 0 && (
              <div style={styles.warning}>
                <strong>Warnings</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 19 }}>
                  {result.report.warnings.map((warning, index) => <li key={index}>{warning}</li>)}
                </ul>
              </div>
            )}
            {result.report.notes.length > 0 && (
              <div style={{ ...styles.section, margin: '10px 0 0', background: '#ffffff03' }}>
                <strong style={{ color: '#c9bbff', fontSize: 12 }}>Notes</strong>
                <ul style={{ margin: '7px 0 0', paddingLeft: 19, color: '#aeb5c6', fontSize: 11, lineHeight: 1.6 }}>
                  {result.report.notes.map((note, index) => <li key={index}>{note}</li>)}
                </ul>
              </div>
            )}
          </section>
        )}
      </section>
    </div>
  )
}
