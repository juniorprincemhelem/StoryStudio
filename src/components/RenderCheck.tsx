import { useState } from 'react'
import { runRenderProbe, type RenderProbeReport } from '../utils/renderProbe'

export function RenderCheck() {
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('Ready to test this browser and device.')
  const [report, setReport] = useState<RenderProbeReport | null>(null)
  const [copyStatus, setCopyStatus] = useState('')

  async function runCheck() {
    setRunning(true)
    setReport(null)
    setCopyStatus('')
    setStatus('Starting render check…')
    try {
      const result = await runRenderProbe(setStatus)
      setReport(result)
      setStatus('Render check finished.')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error))
    } finally {
      setRunning(false)
    }
  }

  async function copyResults() {
    if (!report) return
    const value = JSON.stringify(report, null, 2)
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value)
      } else {
        throw new Error('Clipboard API unavailable')
      }
      setCopyStatus('Results copied.')
    } catch {
      try {
        const textarea = document.createElement('textarea')
        textarea.value = value
        textarea.setAttribute('readonly', '')
        textarea.style.position = 'fixed'
        textarea.style.opacity = '0'
        document.body.appendChild(textarea)
        textarea.select()
        const copied = document.execCommand('copy')
        textarea.remove()
        setCopyStatus(copied ? 'Results copied.' : 'Copy failed. Select and copy the JSON below.')
      } catch {
        setCopyStatus('Copy failed. Select and copy the JSON below.')
      }
    }
  }

  return (
    <div className="inspector-content">
      <div className="section-label">RENDER CHECK · WEBCODECS</div>
      <p className="character-prompt-note">
        Tests actual browser codec support and runs a short 720p encoding benchmark.
        Results describe this browser and device only.
      </p>
      <button type="button" className="sync-apply" onClick={runCheck} disabled={running}>
        {running ? 'Testing…' : 'Run render check'}
      </button>
      <p className="sync-hint" aria-live="polite">{status}</p>

      {report && (
        <div className="sync-results">
          <div className="section-label">SUMMARY</div>
          <p>{report.summary}</p>

          <div className="section-label">DEVICE & BROWSER</div>
          <p>Hardware threads: {report.environment.hardwareConcurrency ?? 'Not reported'}</p>
          <p>Device memory: {report.environment.deviceMemory === null ? 'Not reported' : `${report.environment.deviceMemory} GB`}</p>
          <p>User agent: {report.environment.userAgent || 'Not reported'}</p>
          <p>
            APIs: {Object.entries({
              VideoEncoder: report.environment.videoEncoder,
              AudioEncoder: report.environment.audioEncoder,
              VideoFrame: report.environment.videoFrame,
              AudioData: report.environment.audioData,
              OffscreenCanvas: report.environment.offscreenCanvas,
              'Wake Lock': report.environment.wakeLock,
              CompressionStream: report.environment.compressionStream,
            }).map(([name, available]) => `${name}: ${available ? 'yes' : 'no'}`).join(' · ')}
          </p>

          <div className="section-label">VIDEO CONFIGURATIONS</div>
          {report.videoSupport.map((item, index) => (
            <p key={index}>
              {item.codec} · {item.width}×{item.height} · {item.hardwareAcceleration}: {item.supported ? 'supported' : 'not supported'}
              {item.error ? ` · ${item.error}` : ''}
            </p>
          ))}

          <div className="section-label">AUDIO CONFIGURATIONS</div>
          {report.audioSupport.map((item, index) => (
            <p key={index}>
              {item.codec} · {item.sampleRate} Hz · {item.numberOfChannels} channels: {item.supported ? 'supported' : 'not supported'}
              {item.error ? ` · ${item.error}` : ''}
            </p>
          ))}

          <div className="section-label">720P BENCHMARK</div>
          {report.benchmark ? (
            <>
              <p>Encoded frames: {report.benchmark.encodedFrames} / {report.benchmark.targetFrames}</p>
              <p>Elapsed: {report.benchmark.elapsedMs.toFixed(0)} ms</p>
              <p>Measured speed: {report.benchmark.framesPerSecond.toFixed(2)} frames per second</p>
              <p>Encoded output: {report.benchmark.outputBytes.toLocaleString()} bytes</p>
              <p>
                Estimated time for 6 minutes (10,800 frames): {report.benchmark.estimatedSixMinuteRenderMs === null
                  ? 'Unavailable'
                  : `${(report.benchmark.estimatedSixMinuteRenderMs / 1000 / 60).toFixed(1)} minutes`}
              </p>
              {report.benchmark.error && <p className="sync-hint">Benchmark error: {report.benchmark.error}</p>}
            </>
          ) : (
            <p>No 720p benchmark was run.</p>
          )}
          <button type="button" className="sync-apply" onClick={copyResults}>Copy results</button>
          {copyStatus && <p className="sync-hint" aria-live="polite">{copyStatus}</p>}
          <details>
            <summary>Full report (JSON)</summary>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '11px' }}>
              {JSON.stringify(report, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </div>
  )
}
