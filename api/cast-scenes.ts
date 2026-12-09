export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not connected.' })

  let requestSize = 0
  try {
    requestSize = JSON.stringify(req.body ?? {}).length
  } catch {
    return res.status(400).json({ error: 'The request body is invalid.' })
  }
  if (requestSize > 4_000_000) return res.status(413).json({ error: 'The cast request is too large. Use smaller thumbnails or fewer assets.' })

  const inputWarnings: string[] = []
  const rawBeats = Array.isArray(req.body?.beats) ? req.body.beats : []
  const rawBackgrounds = Array.isArray(req.body?.backgrounds) ? req.body.backgrounds : []
  const rawCharacters = Array.isArray(req.body?.characters) ? req.body.characters : []
  if (rawBeats.length > 200) inputWarnings.push('Beat list was limited to 200 items.')
  if (rawBackgrounds.length > 40) inputWarnings.push('Background list was limited to 40 items.')
  if (rawCharacters.length > 20) inputWarnings.push('Character list was limited to 20 items.')

  const sanitizeText = (value: unknown, max: number, label = 'Text') => {
    if (typeof value !== 'string') return ''
    if (value.length > max) inputWarnings.push(`${label} was truncated to ${max} characters.`)
    return value.slice(0, max)
  }
  const suppliedBeats = rawBeats.slice(0, 200)
  if (suppliedBeats.some((beat: any) => !beat || !Number.isInteger(beat.index))) {
    return res.status(400).json({ error: 'Every beat must have an integer index.' })
  }
  const beats = suppliedBeats.map((beat: any) => {
    const duration = Number(beat.duration)
    return {
      index: beat.index,
      title: sanitizeText(beat.title, 120, 'Beat title'),
      note: sanitizeText(beat.note, 600, 'Beat note'),
      scriptExcerpt: sanitizeText(beat.scriptExcerpt, 800, 'Script excerpt'),
      duration: Number.isFinite(duration) ? Math.max(0, Math.min(600, duration)) : 0,
    }
  })
  if (!beats.length) return res.status(400).json({ error: 'Provide at least one narration beat.' })
  const beatIndices = new Set<number>()
  for (const beat of beats) {
    if (beatIndices.has(beat.index)) return res.status(400).json({ error: 'Beat indices must be unique.' })
    beatIndices.add(beat.index)
  }
  const uniqueBeats = beats

  const parseThumbnail = (thumbnail: unknown) => {
    if (typeof thumbnail !== 'string' || !thumbnail.startsWith('data:image/')) return null
    if (thumbnail.length > 200 * 1024) return null
    const match = thumbnail.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/)
    if (!match) return null
    return { mimeType: match[1], data: match[2] }
  }
  const normalizeAssets = (items: any[], limit: number, label: string) => items.slice(0, limit).flatMap((asset: any) => {
    const id = sanitizeText(asset?.id, 200, 'Asset id')
    const name = sanitizeText(asset?.name, 120, 'Asset name')
    const thumbnail = parseThumbnail(asset?.thumbnail)
    if (!id || !name || !thumbnail) {
      inputWarnings.push(`An invalid or oversized ${label} thumbnail or asset entry was skipped.`)
      return []
    }
    return [{ id, name, thumbnail }]
  })
  const frameAspectValue = req.body?.frameAspect ?? '16:9'
  if (frameAspectValue !== '16:9' && frameAspectValue !== '9:16' && frameAspectValue !== '1:1') {
    return res.status(400).json({ error: 'Frame aspect must be 16:9, 9:16, or 1:1.' })
  }
  const frameAspect: '16:9' | '9:16' | '1:1' = frameAspectValue
  const backgrounds = normalizeAssets(rawBackgrounds, 40, 'background')
  const characters = rawCharacters.slice(0, 20).flatMap((asset: any) => {
    const normalized = normalizeAssets([asset], 1, 'character')[0]
    if (!normalized) return []
    if (asset.aspectRatio === undefined || asset.aspectRatio === null) return [normalized]
    const aspectRatio = Number(asset.aspectRatio)
    if (!Number.isFinite(aspectRatio) || aspectRatio <= 0 || aspectRatio > 20) {
      inputWarnings.push('A character with an invalid aspect ratio was sent without aspect guidance.')
      return [normalized]
    }
    return [{ ...normalized, aspectRatio }]
  })
  if (!backgrounds.length && !characters.length) {
    return res.status(400).json({ error: 'Add at least one valid background or character thumbnail before casting scenes.' })
  }

  const instructions = sanitizeText(req.body?.instructions, 1000, 'Creator instructions')
  const parts: any[] = [{
    text: [
      'You are a visual story editor assigning reusable backgrounds and character cutouts to a sequence of narration beats.',
      'For EVERY supplied beat, choose the best available background and the characters who should appear, including each character’s on-screen placement.',
      'Use ONLY the supplied background ids and character ids. NEVER invent assets or ids. If nothing fits a beat, return null for the background.',
      'Backgrounds MAY and SHOULD be reused across many beats. Keep visual continuity: keep the same background for consecutive beats unless the location or mood of the story clearly changes.',
      'Characters appear only when the narration or story involves them; at most 3 per beat. The same character should stay on the same side of the frame across consecutive beats unless the story moves them.',
      'Place each character with x and y as percentages of the frame (centre of the character), a scale percentage, and flipX if it should face the other way. Keep characters inside the safe area (x 12-88, y 45-90) and away from the middle where captions will go.',
      `A character's on-screen width equals 28% of the frame width multiplied by scale/100. So scale 100 = 28% of the frame width. The main character should be clearly visible: choose scale about 90-130 for 16:9 (25-36% of the width), about 140-200 for 9:16 (39-56% of the width), and about 100-150 for 1:1. Secondary characters should be about 60-80% of the main character's size. Do NOT go below 50 unless the story clearly needs the character to look tiny or far away. A tall narrow character (aspectRatio well below 1) can use a larger scale; a wide one a smaller scale. Frame shape: ${frameAspect}.`,
      'Never rewrite, shorten or reorder the narration; this step only chooses visuals.',
      'If the creator\'s instructions conflict with these rules about assets, the supplied assets and ids still win.',
      'Return ONLY JSON: { "casts": [ { "beatIndex": number, "backgroundId": string | null, "characters": [ { "assetId": string, "x": number, "y": number, "scale": number, "flipX": boolean } ], "reason": string } ], "summary": string }.',
      'Do not include markdown fences or any text outside the JSON object.',
      'NARRATION BEATS (in chronological order):',
      JSON.stringify(uniqueBeats),
      'AVAILABLE BACKGROUNDS (each image follows its label):',
      JSON.stringify(backgrounds.map((asset: any) => ({ id: asset.id, name: asset.name }))),
      'AVAILABLE CHARACTERS (each image follows its label):',
      JSON.stringify(characters.map((asset: any) => ({ id: asset.id, name: asset.name, aspectRatio: asset.aspectRatio ?? null }))),
      instructions ? 'CREATOR INSTRUCTIONS:\n' + instructions : 'CREATOR INSTRUCTIONS: None.',
    ].join('\n\n')
  }]
  backgrounds.forEach((asset: any) => {
    parts.push({ text: 'BACKGROUND ' + asset.id + ': ' + asset.name })
    parts.push({ inline_data: { mime_type: asset.thumbnail.mimeType, data: asset.thumbnail.data } })
  })
  characters.forEach((asset: any) => {
    parts.push({ text: 'CHARACTER ' + asset.id + ': ' + asset.name })
    parts.push({ inline_data: { mime_type: asset.thumbnail.mimeType, data: asset.thumbnail.data } })
  })

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey)
  const retryDelays = [700, 1400, 2800]
  let response: Response | undefined
  let data: any
  let networkError = ''
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.2, maxOutputTokens: 9000, responseMimeType: 'application/json' } }),
      })
      if (response.ok) {
        data = await response.json()
        break
      }
      if (![500, 502, 503, 504].includes(response.status) || attempt === retryDelays.length) {
        data = await response.json().catch(() => ({}))
        break
      }
      console.warn(`StoryStudio scene casting temporary error ${response.status}; retry ${attempt + 1}/${retryDelays.length}`)
      await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]))
    } catch (error) {
      networkError = (error instanceof Error ? error.message : 'Unknown network error.').replaceAll(apiKey, '[REDACTED]')
      if (attempt === retryDelays.length) break
      console.warn(`StoryStudio scene casting network error; retry ${attempt + 1}/${retryDelays.length}`)
      await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]))
    }
  }
  if (!response?.ok) {
    const status = response?.status || 502
    const detail = String(data?.error?.message || networkError || 'Google returned an unspecified error.').replaceAll(apiKey, '[REDACTED]').slice(0, 250)
    console.error('StoryStudio scene casting error:', status, detail)
    if (status === 503) return res.status(503).json({ error: 'Gemini is temporarily overloaded. Retry scene casting shortly.' })
    if (status === 429) return res.status(429).json({ error: 'Gemini rate limit reached. Wait a moment and retry scene casting.' })
    return res.status(502).json({ error: 'Gemini could not cast these scenes: ' + detail })
  }

  const raw = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim()
  if (!raw) return res.status(502).json({ error: 'Gemini returned no scene casts.' })
  let parsed: any
  try { parsed = JSON.parse(raw) } catch { return res.status(502).json({ error: 'Gemini returned an unreadable scene cast list.' }) }
  if (!Array.isArray(parsed.casts)) return res.status(502).json({ error: 'The scene caster returned an invalid result.' })

  const validBackgroundIds = new Set(backgrounds.map((asset: any) => asset.id))
  const validCharacterIds = new Set(characters.map((asset: any) => asset.id))
  const castsByBeat = new Map<number, any>()
  const warnings = inputWarnings
  parsed.casts.forEach((item: any) => {
    if (!item || !Number.isInteger(item.beatIndex) || !beatIndices.has(item.beatIndex)) {
      warnings.push('An invalid or unknown beat cast was dropped.')
      return
    }
    if (castsByBeat.has(item.beatIndex)) {
      warnings.push('A duplicate beat cast was dropped; the first cast was kept.')
      return
    }
    let backgroundId: string | null = null
    if (item.backgroundId === null || item.backgroundId === undefined || item.backgroundId === '') {
      backgroundId = null
    } else if (typeof item.backgroundId === 'string' && validBackgroundIds.has(item.backgroundId)) {
      backgroundId = item.backgroundId
    } else {
      warnings.push('An unknown background id was replaced with null.')
    }

    const selectedCharacters: any[] = []
    const seenCharacterIds = new Set<string>()
    const sourceCharacters = Array.isArray(item.characters) ? item.characters : []
    if (!Array.isArray(item.characters)) warnings.push('An invalid or missing character list was replaced with an empty list.')
    sourceCharacters.forEach((character: any) => {
      if (selectedCharacters.length >= 3) {
        warnings.push('Characters beyond the three-per-beat limit were dropped.')
        return
      }
      if (!character || typeof character.assetId !== 'string' || !validCharacterIds.has(character.assetId)) {
        warnings.push('A character with an unknown asset id was dropped.')
        return
      }
      if (seenCharacterIds.has(character.assetId)) {
        warnings.push('A duplicate character in one beat was dropped.')
        return
      }
      seenCharacterIds.add(character.assetId)
      const xValue = Number(character.x)
      const yValue = Number(character.y)
      if (!Number.isFinite(xValue) || !Number.isFinite(yValue)) {
        warnings.push('A character with invalid placement coordinates was dropped.')
        return
      }
      const x = Math.max(5, Math.min(95, xValue))
      const y = Math.max(5, Math.min(95, yValue))
      const rawScale = typeof character.scale === 'number' ? character.scale : Number.NaN
      const scale = Number.isFinite(rawScale) ? Math.max(30, Math.min(400, rawScale)) : 110
      const flipX = typeof character.flipX === 'boolean' ? character.flipX : false
      if (x !== xValue || y !== yValue || scale !== rawScale || typeof character.flipX !== 'boolean') {
        warnings.push('A character placement value was clamped or defaulted.')
      }
      selectedCharacters.push({ assetId: character.assetId, x, y, scale, flipX })
    })
    castsByBeat.set(item.beatIndex, {
      beatIndex: item.beatIndex,
      backgroundId,
      characters: selectedCharacters,
      reason: sanitizeText(item.reason, 300, 'Cast reason'),
    })
  })

  let previousBackgroundId: string | null = null
  const firstBackgroundId = backgrounds[0]?.id ?? null
  const casts = uniqueBeats.map((beat: any) => {
    const existing = castsByBeat.get(beat.index)
    if (existing) {
      previousBackgroundId = existing.backgroundId
      return existing
    }
    warnings.push(`Gemini skipped beat ${beat.index}; a carry-over cast was created.`)
    const carriedBackgroundId = previousBackgroundId ?? firstBackgroundId
    previousBackgroundId = carriedBackgroundId
    return {
      beatIndex: beat.index,
      backgroundId: carriedBackgroundId,
      characters: [],
      reason: 'Carried over from the previous scene',
    }
  })
  const summary = sanitizeText(parsed.summary, 1000, 'Cast summary') || 'Scene visuals assigned using the supplied assets.'
  return res.status(200).json({ casts, summary, warnings: [...new Set(warnings)] })
}
