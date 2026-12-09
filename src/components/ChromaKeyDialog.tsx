import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent } from 'react'
import { chromaKey, detectKeyColor, DEFAULT_CHROMA_OPTIONS } from '../utils/chromaKey'
import type { ChromaKeyOptions, RGB } from '../utils/chromaKey'

type Props = {
  files: File[]
  onAdd: (blob: Blob, name: string) => Promise<unknown>
  onClose: () => void
}

type PreviewSource = { data: Uint8ClampedArray; width: number; height: number; hasTransparency: boolean }
type PreviewResult = { data: Uint8ClampedArray; width: number; height: number; coverage: number; keyColor: RGB; bbox: {x:number;y:number;width:number;height:number}|null }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const rgbHex = (rgb: RGB) => '#' + rgb.map(value => Math.round(value).toString(16).padStart(2, '0')).join('')
const hexRgb = (hex: string): RGB => [parseInt(hex.slice(1,3),16),parseInt(hex.slice(3,5),16),parseInt(hex.slice(5,7),16)]

export function ChromaKeyDialog({ files, onAdd, onClose }: Props) {
  const [index, setIndex] = useState(0)
  const [options, setOptions] = useState<ChromaKeyOptions>({...DEFAULT_CHROMA_OPTIONS})
  const [source, setSource] = useState<PreviewSource|null>(null)
  const [result, setResult] = useState<PreviewResult|null>(null)
  const [loading, setLoading] = useState(true)
  const [processing, setProcessing] = useState(false)
  const [error, setError] = useState('')
  const [showOriginal, setShowOriginal] = useState(false)
  const [transparentSource, setTransparentSource] = useState(false)
  const [removeAnyway, setRemoveAnyway] = useState(false)
  const [saving, setSaving] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const originalCanvasRef = useRef<HTMLCanvasElement>(null)
  const file = files[index]
  const detected = useMemo(() => source ? detectKeyColor(source.data, source.width, source.height) : [0,255,0] as RGB, [source])
  const activeKey = options.keyColor ?? detected

  useEffect(() => {
    let cancelled = false
    setLoading(true); setError(''); setSource(null); setResult(null); setTransparentSource(false); setRemoveAnyway(false); setShowOriginal(false)
    const load = async () => {
      try {
        const bitmap = await createImageBitmap(file)
        try {
          const scale = Math.min(1, 800 / Math.max(bitmap.width, bitmap.height))
          const canvas = document.createElement('canvas')
          canvas.width = Math.max(1, Math.round(bitmap.width * scale))
          canvas.height = Math.max(1, Math.round(bitmap.height * scale))
          const context = canvas.getContext('2d', {willReadFrequently:true})
          if (!context) throw new Error('Could not create an image preview canvas.')
          context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
          const image = context.getImageData(0, 0, canvas.width, canvas.height)
          let transparent = 0
          for (let i=3;i<image.data.length;i+=4) if (image.data[i] < 250) transparent++
          if (cancelled) return
          const hasTransparency = transparent / (canvas.width * canvas.height) > 0.02
          setTransparentSource(hasTransparency)
          setSource({data:new Uint8ClampedArray(image.data),width:canvas.width,height:canvas.height,hasTransparency})
          setLoading(false)
        } finally { bitmap.close() }
      } catch (cause) {
        if (!cancelled) { setError(cause instanceof Error ? cause.message : String(cause)); setLoading(false) }
      }
    }
    void load()
    return () => { cancelled = true }
  }, [file])

  useEffect(() => {
    if (!source) return
    setProcessing(true)
    const timer = window.setTimeout(() => {
      try {
        const keyed = chromaKey({data:source.data,width:source.width,height:source.height},{...options})
        setResult({data:keyed.data,width:keyed.width,height:keyed.height,coverage:keyed.coverage,keyColor:keyed.keyColor,bbox:keyed.bbox})
        setError('')
      } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setResult(null) }
      finally { setProcessing(false) }
    }, 120)
    return () => window.clearTimeout(timer)
  }, [source, options])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !result) return
    canvas.width = result.width; canvas.height = result.height
    const context = canvas.getContext('2d')
    if (!context) { setError('Could not draw the processed preview.'); return }
    const image = context.createImageData(result.width,result.height)
    image.data.set(result.data)
    context.putImageData(image,0,0)
  }, [result])

  useEffect(() => {
    const canvas = originalCanvasRef.current
    if (!canvas || !source) return
    canvas.width = source.width; canvas.height = source.height
    const context = canvas.getContext('2d')
    if (!context) return
    const image = context.createImageData(source.width,source.height)
    image.data.set(source.data)
    context.putImageData(image,0,0)
  }, [source])

  const pickColor = useCallback((event: MouseEvent<HTMLCanvasElement>) => {
    if (!source) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = clamp(Math.floor((event.clientX-bounds.left)/bounds.width*source.width),0,source.width-1)
    const y = clamp(Math.floor((event.clientY-bounds.top)/bounds.height*source.height),0,source.height-1)
    const offset=(y*source.width+x)*4
    setOptions(current=>({...current,keyColor:[source.data[offset],source.data[offset+1],source.data[offset+2]]}))
  }, [source])

  const nextFile = () => {
    setIndex(current=>current+1)
    setOptions(current=>({...current,keyColor:null}))
  }

  const save = async () => {
    if (!file || saving) return
    setSaving(true); setError('')
    let bitmap: ImageBitmap|undefined
    try {
      bitmap = await createImageBitmap(file)
      const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height))
      const width=Math.max(1,Math.round(bitmap.width*scale)), height=Math.max(1,Math.round(bitmap.height*scale))
      const canvas=document.createElement('canvas'); canvas.width=width; canvas.height=height
      const context=canvas.getContext('2d',{willReadFrequently:true})
      if(!context) throw new Error('Could not create the full-resolution processing canvas.')
      context.drawImage(bitmap,0,0,width,height)
      const input=context.getImageData(0,0,width,height)
      const keyed=chromaKey({data:input.data,width,height},{...options})
      const crop=options.cropPadding!==null && keyed.bbox
        ? {x:Math.max(0,keyed.bbox.x-options.cropPadding),y:Math.max(0,keyed.bbox.y-options.cropPadding),width:Math.min(width, keyed.bbox.x+keyed.bbox.width+options.cropPadding)-Math.max(0,keyed.bbox.x-options.cropPadding),height:Math.min(height,keyed.bbox.y+keyed.bbox.height+options.cropPadding)-Math.max(0,keyed.bbox.y-options.cropPadding)}
        : {x:0,y:0,width,height}
      const output=document.createElement('canvas'); output.width=crop.width; output.height=crop.height
      const outContext=output.getContext('2d')
      if(!outContext) throw new Error('Could not create the transparent PNG output canvas.')
      const pixels=new ImageData(crop.width,crop.height)
      for(let y=0;y<crop.height;y++){
        const from=((crop.y+y)*width+crop.x)*4
        pixels.data.set(keyed.data.subarray(from,from+crop.width*4),y*crop.width*4)
      }
      outContext.putImageData(pixels,0,0)
      const blob=await new Promise<Blob>((resolve,reject)=>output.toBlob(value=>value?resolve(value):reject(new Error('The browser could not export the transparent PNG.')),'image/png'))
      const name=file.name.replace(/\.[^.]+$/,'')+'.png'
      await onAdd(blob,name)
      bitmap.close(); bitmap=undefined
      if(index+1<files.length) nextFile()
      else onClose()
    } catch(cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { bitmap?.close(); setSaving(false) }
  }

  const addAsIs = async () => {
    if (!file || saving) return
    setSaving(true); setError('')
    try {
      let blob: Blob
      if (file.type === 'image/png') blob = file
      else {
        const bitmap = await createImageBitmap(file)
        try {
          const canvas = document.createElement('canvas')
          canvas.width = bitmap.width; canvas.height = bitmap.height
          const context = canvas.getContext('2d')
          if (!context) throw new Error('Could not convert the transparent image to PNG.')
          context.drawImage(bitmap, 0, 0)
          blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('The browser could not export the PNG.')), 'image/png'))
        } finally { bitmap.close() }
      }
      const name = file.name.replace(/\.[^.]+$/, '') + '.png'
      await onAdd(blob, name)
      if (index + 1 < files.length) nextFile(); else onClose()
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
    finally { setSaving(false) }
  }

  const skip = () => { if(index+1<files.length) nextFile(); else onClose() }
  const update = (patch: Partial<ChromaKeyOptions>) => setOptions(current=>({...current,...patch}))
  const updateNumeric = (key: 'tolerance'|'softness'|'despill', value: number) => setOptions(current=>({...current,[key]:value}))

  return <div style={{position:'fixed',inset:0,zIndex:10000,background:'#101318',color:'#f4f5f7',display:'flex',flexDirection:'column',overflowY:'auto',padding:'max(12px, env(safe-area-inset-top)) 14px max(18px, env(safe-area-inset-bottom))'}}>
    <header style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:12,position:'sticky',top:0,background:'#101318',padding:'8px 0',zIndex:2}}>
      <div><strong style={{fontSize:18}}>Remove green screen</strong><div style={{fontSize:13,color:'#aeb6c2'}}>Image {index+1} of {files.length}</div></div>
      <button type="button" onClick={onClose} style={{padding:'12px 16px',minHeight:46,borderRadius:10}}>Cancel all</button>
    </header>
    {loading && <p>Loading image…</p>}
    {error && <p role="alert" style={{color:'#ffb4a8',padding:12,background:'#402522',borderRadius:8}}>{error}</p>}
    {transparentSource && <div style={{padding:12,background:'#273b32',borderRadius:8,margin:'8px 0'}}>This image already has a transparent background. <button type="button" onClick={()=>setRemoveAnyway(false)} style={{padding:10,margin:4}}>Add as is</button><button type="button" onClick={()=>setRemoveAnyway(true)} style={{padding:10,margin:4}}>Remove a colour anyway</button></div>}
    {source && <>
      <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:8,margin:'8px 0'}}><strong>Preview</strong><button type="button" onPointerDown={()=>setShowOriginal(true)} onPointerUp={()=>setShowOriginal(false)} onPointerCancel={()=>setShowOriginal(false)} onPointerLeave={()=>setShowOriginal(false)} style={{padding:'10px 14px',minHeight:44}}>Show original (hold)</button></div>
      <div style={{backgroundColor:'#fff',backgroundImage:'linear-gradient(45deg,#bbb 25%,transparent 25%),linear-gradient(-45deg,#bbb 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#bbb 75%),linear-gradient(-45deg,transparent 75%,#bbb 75%)',backgroundSize:'20px 20px',backgroundPosition:'0 0,0 10px,10px -10px,-10px 0',borderRadius:12,overflow:'hidden',display:'grid',placeItems:'center',minHeight:180,maxHeight:420}}>
        {showOriginal?<canvas ref={originalCanvasRef} onClick={pickColor} style={{maxWidth:'100%',maxHeight:420,objectFit:'contain',width:'auto',height:'auto'}}/>:<canvas ref={canvasRef} style={{maxWidth:'100%',maxHeight:420,objectFit:'contain',width:'auto',height:'auto'}}/>}
      </div>
      <p style={{fontSize:13,color:'#b6c0cc',margin:'8px 0'}}>{processing?'Processing…':result?Math.round(result.coverage*100)+'% of image remains':''} · Tap the original image to sample the screen colour.</p>
      {result && result.coverage<0.02 && <p role="alert" style={{color:'#ffb4a8'}}>The screen colour matches the character, pick a different screen colour or key colour</p>}
      {result && result.coverage>0.95 && <p role="alert" style={{color:'#ffcf8a'}}>Nothing was removed; tap the background to pick the screen colour</p>}
      <section style={{display:'grid',gap:14,marginTop:12}}>
        <label style={{display:'flex',alignItems:'center',gap:12}}>Key colour <span style={{width:30,height:30,borderRadius:6,background:rgbHex(activeKey),border:'1px solid #fff'}}/><input aria-label="Override key colour" type="color" value={rgbHex(activeKey)} onChange={event=>update({keyColor:hexRgb(event.target.value)})}/><button type="button" onClick={()=>update({keyColor:null})} style={{padding:8}}>Auto detect</button></label>
        {([
          ['Tolerance','tolerance',0,100],['Edge softness','softness',0,100],['Spill removal','despill',0,100]
        ] as const).map(([label,key,min,max])=><label key={key} style={{display:'grid',gridTemplateColumns:'1fr auto',gap:8}}>{label}<span>{options[key]}</span><input style={{gridColumn:'1 / -1',width:'100%',minHeight:32}} type="range" min={min} max={max} value={options[key]} onChange={event=>updateNumeric(key,Number(event.target.value))}/></label>)}
        <label style={{display:'grid',gap:6}}>Remove<select value={options.mode} onChange={event=>update({mode:event.target.value as ChromaKeyOptions['mode']})} style={{padding:12,minHeight:46,borderRadius:8}}><option value="everywhere">everywhere (includes gaps between legs)</option><option value="edge-connected">only background touching the edges</option></select></label>
        <label style={{display:'flex',alignItems:'center',gap:10}}><input type="checkbox" checked={options.cropPadding!==null} onChange={event=>update({cropPadding:event.target.checked?8:null})}/> Crop to the character (8 px padding)</label>
        <button type="button" onClick={()=>setOptions({...DEFAULT_CHROMA_OPTIONS})} style={{padding:12,minHeight:46,borderRadius:8}}>Reset</button>
      </section>
    </>}
    <footer style={{display:'flex',flexWrap:'wrap',gap:10,marginTop:18,paddingBottom:8}}>
      {transparentSource && !removeAnyway ? <button type="button" disabled={saving} onClick={()=>void addAsIs()} style={{padding:14,minHeight:50,flex:1}}>Add as is</button> : <button type="button" disabled={!source||processing||saving||!!error} onClick={()=>void save()} style={{padding:14,minHeight:50,flex:1}}>{saving?'Saving…':'Add as character'}</button>}
      <button type="button" disabled={saving} onClick={skip} style={{padding:14,minHeight:50}}>Skip this image</button>
    </footer>
  </div>
}
