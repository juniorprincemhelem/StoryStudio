import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Brush, Check, Download, Eraser, Pipette, RefreshCw, ShieldCheck, Upload } from 'lucide-react'

type CutoutAsset = { id: string; name: string; url: string; type: string }
type Props = { assets: CutoutAsset[]; onSave: (blob: Blob, filename: string) => Promise<void> }

type RGB = { r: number; g: number; b: number }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const toHex = ({ r, g, b }: RGB) => '#' + [r, g, b].map(value => Math.round(value).toString(16).padStart(2, '0')).join('').toUpperCase()
function parseHex(value: string): RGB | null {
  const match = /^#?([0-9a-f]{6})$/i.exec(value.trim())
  if (!match) return null
  return { r: parseInt(match[1].slice(0, 2), 16), g: parseInt(match[1].slice(2, 4), 16), b: parseInt(match[1].slice(4, 6), 16) }
}
function nearColor(data: Uint8ClampedArray, index: number, color: RGB, tolerance: number) {
  const dr = data[index] - color.r, dg = data[index + 1] - color.g, db = data[index + 2] - color.b
  return dr * dr + dg * dg + db * db <= tolerance * tolerance * 3
}
function floodMask(image: ImageData, color: RGB, tolerance: number, protectInside: boolean) {
  const { width, height, data } = image
  const length = width * height
  const mask = new Uint8Array(length)
  const matches = new Uint8Array(length)
  for (let i = 0; i < length; i++) matches[i] = nearColor(data, i * 4, color, tolerance) ? 1 : 0
  if (!protectInside) {
    for (let i = 0; i < length; i++) mask[i] = matches[i]
    return mask
  }
  const queue = new Int32Array(length)
  let head = 0, tail = 0
  const seed = (index: number) => {
    if (matches[index] && !mask[index]) { mask[index] = 1; queue[tail++] = index }
  }
  for (let x = 0; x < width; x++) { seed(x); seed((height - 1) * width + x) }
  for (let y = 1; y < height - 1; y++) { seed(y * width); seed(y * width + width - 1) }
  while (head < tail) {
    const index = queue[head++]
    const x = index % width
    if (x > 0) seed(index - 1)
    if (x < width - 1) seed(index + 1)
    if (index >= width) seed(index - width)
    if (index < length - width) seed(index + width)
  }
  return mask
}
function renderCutout(source: ImageData, mask: Uint8Array, cleanup: number) {
  const output = new ImageData(new Uint8ClampedArray(source.data), source.width, source.height)
  const { width, height } = source
  const isEdge = (index: number) => {
    const x = index % width, y = Math.floor(index / width)
    return (x > 0 && mask[index - 1]) || (x < width - 1 && mask[index + 1]) || (y > 0 && mask[index - width]) || (y < height - 1 && mask[index + width])
  }
  for (let i = 0; i < mask.length; i++) {
    const p = i * 4
    if (mask[i]) { output.data[p + 3] = 0; continue }
    if (cleanup > 0 && isEdge(i)) {
      let red = 0, green = 0, blue = 0, count = 0
      const x = i % width, y = Math.floor(i / width)
      const neighbors = [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1]
      for (const n of neighbors) if (n >= 0 && !mask[n]) {
        const q = n * 4
        red += source.data[q]; green += source.data[q + 1]; blue += source.data[q + 2]; count++
      }
      if (count) {
        const strength = cleanup / 100 * 0.72
        output.data[p] = source.data[p] * (1 - strength) + red / count * strength
        output.data[p + 1] = source.data[p + 1] * (1 - strength) + green / count * strength
        output.data[p + 2] = source.data[p + 2] * (1 - strength) + blue / count * strength
      }
    }
  }
  return output
}

export default function CharacterCutout({ assets, onSave }: Props) {
  const imageAssets = useMemo(() => assets.filter(asset => asset.type.startsWith('image/')), [assets])
  const [assetId, setAssetId] = useState('')
  const [sourceImage, setSourceImage] = useState<HTMLImageElement | null>(null)
  const [sourcePixels, setSourcePixels] = useState<ImageData | null>(null)
  const [backgroundHex, setBackgroundHex] = useState('#000000')
  const [hexInput, setHexInput] = useState('#000000')
  const [tolerance, setTolerance] = useState(38)
  const [protectInside, setProtectInside] = useState(true)
  const [edgeCleanup, setEdgeCleanup] = useState(65)
  const [brushSize, setBrushSize] = useState(22)
  const [brushMode, setBrushMode] = useState<'erase' | 'restore'>('erase')
  const [mask, setMask] = useState<Uint8Array | null>(null)
  const [sampleMode, setSampleMode] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const sourceCanvas = useRef<HTMLCanvasElement>(null)
  const resultCanvas = useRef<HTMLCanvasElement>(null)
  const imageRef = useRef<HTMLImageElement | null>(null)
  const maskRef = useRef<Uint8Array | null>(null)
  const drawingRef = useRef(false)

  useEffect(() => { if (!assetId && imageAssets.length) setAssetId(imageAssets[0].id) }, [assetId, imageAssets])
  useEffect(() => {
    const asset = imageAssets.find(item => item.id === assetId)
    if (!asset) { setSourceImage(null); setSourcePixels(null); setMask(null); return }
    let cancelled = false
    const image = new Image()
    image.onload = () => {
      if (cancelled) return
      const canvas = document.createElement('canvas')
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) { setError('Your browser could not read this image.'); return }
      context.drawImage(image, 0, 0)
      try {
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
        const topLeft = { r: pixels.data[0], g: pixels.data[1], b: pixels.data[2] }
        setSourceImage(image); imageRef.current = image
        setSourcePixels(pixels)
        setBackgroundHex(toHex(topLeft)); setHexInput(toHex(topLeft))
        setError('')
      } catch { setError('This image cannot be read by the browser. Try a standard PNG or JPG image.') }
    }
    image.onerror = () => { if (!cancelled) setError('Could not open this image.') }
    image.src = asset.url
    return () => { cancelled = true }
  }, [assetId, imageAssets])

  useEffect(() => {
    const canvas = sourceCanvas.current
    if (!canvas || !sourcePixels) return
    canvas.width = sourcePixels.width; canvas.height = sourcePixels.height
    canvas.getContext('2d')?.putImageData(sourcePixels, 0, 0)
  }, [sourcePixels])

  const updateResult = useCallback((nextMask: Uint8Array, pixels = sourcePixels) => {
    if (!pixels) return
    maskRef.current = nextMask
    setMask(nextMask)
    const canvas = resultCanvas.current
    if (!canvas) return
    canvas.width = pixels.width; canvas.height = pixels.height
    const context = canvas.getContext('2d')
    if (context) context.putImageData(renderCutout(pixels, nextMask, edgeCleanup), 0, 0)
  }, [sourcePixels, edgeCleanup])

  useEffect(() => {
    if (!sourcePixels) return
    const color = parseHex(backgroundHex)
    if (!color) return
    const next = floodMask(sourcePixels, color, tolerance, protectInside)
    updateResult(next, sourcePixels)
  }, [sourcePixels, backgroundHex, tolerance, protectInside, edgeCleanup, updateResult])

  useEffect(() => {
    if (!sourcePixels || !mask) return
    const canvas = resultCanvas.current
    const context = canvas?.getContext('2d')
    if (canvas && context) context.putImageData(renderCutout(sourcePixels, mask, edgeCleanup), 0, 0)
  }, [edgeCleanup, mask, sourcePixels])

  function sampleColor(event: React.MouseEvent<HTMLCanvasElement>) {
    if (!sampleMode || !sourcePixels) return
    const rect = event.currentTarget.getBoundingClientRect()
    const x = clamp(Math.floor((event.clientX - rect.left) / rect.width * sourcePixels.width), 0, sourcePixels.width - 1)
    const y = clamp(Math.floor((event.clientY - rect.top) / rect.height * sourcePixels.height), 0, sourcePixels.height - 1)
    const p = (y * sourcePixels.width + x) * 4
    const hex = toHex({ r: sourcePixels.data[p], g: sourcePixels.data[p + 1], b: sourcePixels.data[p + 2] })
    setBackgroundHex(hex); setHexInput(hex); setSampleMode(false)
  }

  function paint(event: React.PointerEvent<HTMLCanvasElement>) {
    if (!sourcePixels || !maskRef.current) return
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    const x = clamp((event.clientX - rect.left) / rect.width * sourcePixels.width, 0, sourcePixels.width - 1)
    const y = clamp((event.clientY - rect.top) / rect.height * sourcePixels.height, 0, sourcePixels.height - 1)
    const next = new Uint8Array(maskRef.current)
    const radius = brushSize / 2
    const left = Math.max(0, Math.floor(x - radius)), right = Math.min(sourcePixels.width - 1, Math.ceil(x + radius))
    const top = Math.max(0, Math.floor(y - radius)), bottom = Math.min(sourcePixels.height - 1, Math.ceil(y + radius))
    for (let py = top; py <= bottom; py++) for (let px = left; px <= right; px++) {
      if ((px - x) ** 2 + (py - y) ** 2 <= radius ** 2) next[py * sourcePixels.width + px] = brushMode === 'erase' ? 1 : 0
    }
    updateResult(next)
  }

  async function saveCutout() {
    if (!sourcePixels || !mask || saving) return
    setSaving(true); setError('')
    try {
      const canvas = document.createElement('canvas')
      canvas.width = sourcePixels.width; canvas.height = sourcePixels.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Could not prepare the transparent PNG.')
      context.putImageData(renderCutout(sourcePixels, mask, edgeCleanup), 0, 0)
      const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Could not export the cutout PNG.')), 'image/png'))
      const originalName = imageAssets.find(item => item.id === assetId)?.name || 'character'
      const filename = originalName.replace(/\.[^.]+$/, '') + '-cutout.png'
      await onSave(blob, filename)
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save the cutout.') }
    finally { setSaving(false) }
  }

  const removed = mask?.reduce((sum, value) => sum + value, 0) ?? 0
  const removedPercent = mask?.length ? (removed / mask.length * 100).toFixed(1) : '0.0'

  return <div className="inspector-content cutout-workspace">
    <div className="section-label">CHARACTER CUTOUT · STAGE 1</div>
    <p className="rig-intro">Remove a flat background in your browser. Your original image stays untouched; the transparent PNG is saved as a separate media asset.</p>
    {imageAssets.length === 0 ? <div className="cutout-empty"><Upload size={22}/><strong>No character images yet</strong><span>Import a PNG or JPG in the Media tab first.</span></div> : <>
      <div className="field"><label>Character image</label><select className="motion-select" value={assetId} onChange={event => setAssetId(event.target.value)}>{imageAssets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}</select></div>
      <div className="cutout-color-panel">
        <div className="section-label">BACKGROUND COLOR</div>
        <div className="cutout-color-controls">
          <span className="cutout-swatch" style={{ background: backgroundHex }}/>
          <input aria-label="Background color hex" value={hexInput} maxLength={7} onChange={event => setHexInput(event.target.value)} onBlur={() => { const color = parseHex(hexInput); if (color) setBackgroundHex(toHex(color)); else setHexInput(backgroundHex) }} onKeyDown={event => { if (event.key === 'Enter') { const color = parseHex(hexInput); if (color) setBackgroundHex(toHex(color)); else setHexInput(backgroundHex) } }}/>
          <button type="button" className={sampleMode ? 'cutout-tool active' : 'cutout-tool'} onClick={() => setSampleMode(value => !value)}><Pipette size={14}/> {sampleMode ? 'Click image…' : 'Sample'}</button>
        </div>
        <small>Default sample is the top-left pixel. You can sample any point or enter a hex color.</small>
      </div>
      <div className="cutout-preview-grid">
        <div className="cutout-preview-card"><div className="cutout-preview-head"><strong>Original</strong><span>{sourcePixels ? sourcePixels.width + ' × ' + sourcePixels.height : 'Loading…'}</span></div><div className="cutout-image-frame"><canvas ref={sourceCanvas} onClick={sampleColor} className={sampleMode ? 'sample-canvas' : ''}/></div>{sampleMode && <small className="cutout-tip">Tap the background color in this image.</small>}</div>
        <div className="cutout-preview-card"><div className="cutout-preview-head"><strong>Transparent result</strong><span>PNG preview</span></div><div className="cutout-image-frame checkerboard"><canvas ref={resultCanvas} onPointerDown={event => { drawingRef.current = true; event.currentTarget.setPointerCapture(event.pointerId); paint(event) }} onPointerMove={event => { if (drawingRef.current) paint(event) }} onPointerUp={event => { drawingRef.current = false; event.currentTarget.releasePointerCapture(event.pointerId) }} onPointerCancel={() => { drawingRef.current = false }} /></div></div>
      </div>
      <div className="field cutout-range"><label>Color tolerance <span>{tolerance}</span></label><input type="range" min="0" max="140" value={tolerance} onChange={event => setTolerance(Number(event.target.value))}/><small>Higher values remove a wider range of similar background shades.</small></div>
      <label className="cutout-check"><input type="checkbox" checked={protectInside} onChange={event => setProtectInside(event.target.checked)}/><span><ShieldCheck size={15}/><span><strong>Protect enclosed areas</strong><small>Only remove matching pixels connected to the image edges. Similar colors enclosed inside the character stay visible.</small></span></span></label>
      <div className="field cutout-range"><label>Edge cleanup <span>{edgeCleanup}%</span></label><input type="range" min="0" max="100" value={edgeCleanup} onChange={event => setEdgeCleanup(Number(event.target.value))}/><small>Reduce leftover background tint around the character outline.</small></div>
      <div className="cutout-brush-panel"><div className="section-label">MANUAL EDGE REPAIR</div><div className="cutout-brush-actions"><button type="button" className={brushMode === 'erase' ? 'cutout-tool active' : 'cutout-tool'} onClick={() => setBrushMode('erase')}><Eraser size={14}/> Erase</button><button type="button" className={brushMode === 'restore' ? 'cutout-tool active' : 'cutout-tool'} onClick={() => setBrushMode('restore')}><Brush size={14}/> Restore</button><button type="button" className="cutout-tool" onClick={() => { if (sourcePixels) updateResult(floodMask(sourcePixels, parseHex(backgroundHex)!, tolerance, protectInside)) }}><RefreshCw size={13}/> Reset</button></div><div className="field cutout-range"><label>Brush size <span>{brushSize}px</span></label><input type="range" min="4" max="100" value={brushSize} onChange={event => setBrushSize(Number(event.target.value))}/></div><small>Paint directly on the transparent preview. Erase removes pixels; Restore brings them back.</small></div>
      <div className="cutout-save-row"><span>{removedPercent}% of pixels marked for removal</span><button className="sync-apply" disabled={!sourcePixels || saving} onClick={() => void saveCutout()}>{saving ? 'Saving PNG…' : <><Download size={14}/> Save cutout as new PNG</>}</button></div>
    </>}
    {error && <p className="character-prompt-error" role="alert">{error}</p>}
    <p className="character-prompt-note">Browser-only processing · No paid service · Original asset is never overwritten</p>
  </div>
}
