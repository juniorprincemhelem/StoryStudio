export type RGB = [number, number, number]

export type ChromaKeyOptions = {
  /** Background colour to remove. null = auto-detect from the image border. */
  keyColor: RGB | null
  /** 0-100. Higher removes more colours similar to the key. */
  tolerance: number
  /** 0-100. Width of the soft edge band (anti-aliasing). */
  softness: number
  /** 0-100. How strongly key-colour spill is removed from edges. */
  despill: number
  /** 'everywhere' also removes enclosed gaps (between legs); 'edge-connected' only removes background touching the border. */
  mode: 'everywhere' | 'edge-connected'
  /** Crop to the subject with this many pixels of padding. null = no crop. */
  cropPadding: number | null
}

export type ChromaKeyResult = {
  data: Uint8ClampedArray
  width: number
  height: number
  keyColor: RGB
  /** Bounding box of the subject (alpha > 16) in the ORIGINAL image, or null if nothing was left. */
  bbox: { x: number; y: number; width: number; height: number } | null
  /** Fraction of pixels left fully or partly visible (0-1). */
  coverage: number
}

export const DEFAULT_CHROMA_OPTIONS: ChromaKeyOptions = {
  keyColor: null,
  tolerance: 40,
  softness: 30,
  despill: 80,
  mode: 'everywhere',
  cropPadding: 8,
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function chroma(r: number, g: number, b: number): { y: number; cb: number; cr: number } {
  return {
    y: 0.299 * r + 0.587 * g + 0.114 * b,
    cb: -0.168736 * r - 0.331264 * g + 0.5 * b,
    cr: 0.5 * r - 0.418688 * g - 0.081312 * b,
  }
}

/** Median colour of the outer border pixels (robust to a subject touching one edge). */
export function detectKeyColor(data: Uint8ClampedArray, width: number, height: number): RGB {
  const band = Math.max(1, Math.round(Math.min(width, height) * 0.02))
  const rs: number[] = []
  const gs: number[] = []
  const bs: number[] = []
  const step = Math.max(1, Math.floor(Math.max(width, height) / 400))
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      if (x >= band && x < width - band && y >= band && y < height - band) continue
      const i = (y * width + x) * 4
      if (data[i + 3] < 128) continue
      rs.push(data[i])
      gs.push(data[i + 1])
      bs.push(data[i + 2])
    }
  }
  if (!rs.length) return [0, 255, 0]
  const median = (values: number[]) => {
    values.sort((a, b) => a - b)
    return values[Math.floor(values.length / 2)]
  }
  return [median(rs), median(gs), median(bs)]
}

export function chromaKey(
  source: { data: Uint8ClampedArray; width: number; height: number },
  options: ChromaKeyOptions,
): ChromaKeyResult {
  const { width, height } = source
  const total = width * height
  const src = source.data
  const out = new Uint8ClampedArray(src)
  const key: RGB = options.keyColor ?? detectKeyColor(src, width, height)
  const keyC = chroma(key[0], key[1], key[2])
  const keyChromaMag = Math.hypot(keyC.cb, keyC.cr)
  // Low-saturation keys (white/grey/black screens) need luminance in the distance.
  const lumaWeight = keyChromaMag < 30 ? 1 : 0.12
  const t0 = clamp(options.tolerance, 0, 100) * 0.45
  const t1 = t0 + clamp(options.softness, 0, 100) * 0.5 + 2

  // 1. Per-pixel key distance and raw alpha.
  const alpha = new Float32Array(total)
  const dist = new Float32Array(total)
  for (let p = 0, i = 0; p < total; p++, i += 4) {
    const c = chroma(src[i], src[i + 1], src[i + 2])
    const d = Math.sqrt((c.cb - keyC.cb) ** 2 + (c.cr - keyC.cr) ** 2 + (lumaWeight * (c.y - keyC.y)) ** 2)
    dist[p] = d
    const t = clamp((d - t0) / (t1 - t0), 0, 1)
    alpha[p] = t * t * (3 - 2 * t) * (src[i + 3] / 255)
  }

  // 2. Optional: only remove background connected to the border.
  if (options.mode === 'edge-connected') {
    const reached = new Uint8Array(total)
    const queue = new Int32Array(total)
    let head = 0
    let tail = 0
    const push = (p: number) => {
      if (reached[p] || alpha[p] >= 0.5) return
      reached[p] = 1
      queue[tail++] = p
    }
    for (let x = 0; x < width; x++) { push(x); push((height - 1) * width + x) }
    for (let y = 0; y < height; y++) { push(y * width); push(y * width + width - 1) }
    while (head < tail) {
      const p = queue[head++]
      const x = p % width
      const y = (p - x) / width
      if (x > 0) push(p - 1)
      if (x < width - 1) push(p + 1)
      if (y > 0) push(p - width)
      if (y < height - 1) push(p + width)
    }
    // Keep soft edge pixels only near the reached background (within 2 px).
    const near = new Uint8Array(total)
    for (let pass = 0; pass < 3; pass++) {
      const from = pass === 0 ? reached : near
      const next = pass === 0 ? near : near.slice()
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const p = y * width + x
          if (from[p]) {
            next[p] = 1
            if (x > 0) next[p - 1] = 1
            if (x < width - 1) next[p + 1] = 1
            if (y > 0) next[p - width] = 1
            if (y < height - 1) next[p + width] = 1
          }
        }
      }
      if (pass > 0) near.set(next)
    }
    for (let p = 0; p < total; p++) {
      if (!near[p] && alpha[p] < 1) alpha[p] = src[p * 4 + 3] / 255
    }
  }

  // 3. Colour clean-up: un-mix the key from soft edge pixels, then despill.
  const meanK = (key[0] + key[1] + key[2]) / 3
  const kd: RGB = [key[0] - meanK, key[1] - meanK, key[2] - meanK]
  const kdLen2 = kd[0] ** 2 + kd[1] ** 2 + kd[2] ** 2
  const despill = clamp(options.despill, 0, 100) / 100
  const spillMargin = 40
  let visible = 0
  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let p = 0, i = 0; p < total; p++, i += 4) {
    const a = alpha[p]
    let r = src[i]
    let g = src[i + 1]
    let b = src[i + 2]
    if (a > 0 && a < 1) {
      const inv = 1 - a
      r = clamp((r - inv * key[0]) / a, 0, 255)
      g = clamp((g - inv * key[1]) / a, 0, 255)
      b = clamp((b - inv * key[2]) / a, 0, 255)
    }
    if (a > 0 && kdLen2 > 1 && despill > 0) {
      const w = 1 - clamp((dist[p] - t1) / spillMargin, 0, 1)
      if (w > 0) {
        const mean = (r + g + b) / 3
        const spill = Math.max(0, ((r - mean) * kd[0] + (g - mean) * kd[1] + (b - mean) * kd[2]) / kdLen2)
        const amount = despill * w * spill
        r = clamp(r - amount * kd[0], 0, 255)
        g = clamp(g - amount * kd[1], 0, 255)
        b = clamp(b - amount * kd[2], 0, 255)
      }
    }
    out[i] = r
    out[i + 1] = g
    out[i + 2] = b
    out[i + 3] = Math.round(a * 255)
    if (a > 0) visible++
    if (out[i + 3] > 16) {
      const x = p % width
      const y = (p - x) / width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
  }

  const bbox = maxX >= minX && maxY >= minY
    ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
    : null
  return { data: out, width, height, keyColor: key, bbox, coverage: total ? visible / total : 0 }
}
