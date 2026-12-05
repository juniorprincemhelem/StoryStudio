export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not connected.' })
  const assets = Array.isArray(req.body?.assets) ? req.body.assets.slice(0, 8) : []
  const beats = Array.isArray(req.body?.beats) ? req.body.beats.slice(0, 100) : []
  if (!assets.length || !beats.length) return res.status(400).json({ error: 'Provide image thumbnails and narration beats.' })
  if (assets.some((asset: any) => typeof asset.id !== 'string' || typeof asset.name !== 'string' || typeof asset.data !== 'string' || asset.data.length > 1800000)) {
    return res.status(400).json({ error: 'An image preview is invalid or too large. Try importing smaller images.' })
  }
  const parts: any[] = [{
    text: [
      'You are a documentary film editor matching a supplied sequence of existing still images to a narration storyboard.',
      'For EACH image, choose the single best matching narration beat based on what is visibly present. Images are provided in the exact order listed below, each preceded by its index and filename.',
      'Return ONLY JSON: {"matches":[{"imageIndex":0,"beatIndex":0,"reason":"short explanation of the visible match"}]}. Return exactly one match for every image and do not invent image contents.',
      'Keep the narration chronology: later images should generally map to later beats, but do not force a match that contradicts the visual. Multiple images may map to the same beat; a beat may have many images or none.',
      'If a filename is descriptive, use it only as supporting context; the actual image is the primary evidence.',
      'NARRATION BEATS:', JSON.stringify(beats.map((beat: any, index: number) => ({ index, title: String(beat.title || '').slice(0, 100), note: String(beat.note || '').slice(0, 300), excerpt: String(beat.scriptExcerpt || '').slice(0, 220) }))),
      'IMAGE ORDER:', JSON.stringify(assets.map((asset: any, index: number) => ({ imageIndex: index, filename: asset.name }))),
    ].join('\n\n')
  }]
  assets.forEach((asset: any, index: number) => {
    parts.push({ text: 'IMAGE ' + index + ': ' + asset.name })
    parts.push({ inline_data: { mime_type: 'image/jpeg', data: asset.data } })
  })
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey)
  let lastError = 'Gemini could not inspect these images.'
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0.15, maxOutputTokens: 5000, responseMimeType: 'application/json' } }),
      })
      const data: any = await response.json().catch(() => ({}))
      if (!response.ok) {
        const status = response.status
        const detail = String(data?.error?.message || 'Google returned an unspecified error.').replaceAll(apiKey, '[REDACTED]').slice(0, 250)
        console.error('StoryStudio asset matching error:', status, detail)
        const retryable = status === 429 || status >= 500
        lastError = status === 429 ? 'Gemini rate limit reached.' : status === 503 ? 'Gemini is temporarily overloaded.' : 'Gemini could not inspect these images: ' + detail
        if (retryable && attempt < 2) {
          await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)))
          continue
        }
        return res.status(status === 429 ? 429 : status === 503 ? 503 : 502).json({ error: status === 429 ? 'Gemini rate limit reached. Wait a moment and retry this batch.' : status === 503 ? 'Gemini is temporarily overloaded. Retry this batch shortly.' : 'Gemini could not inspect these images: ' + detail })
      }
      const raw = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim()
      if (!raw) return res.status(502).json({ error: 'Gemini returned no image matches.' })
      let parsed: any
      try { parsed = JSON.parse(raw) } catch { return res.status(502).json({ error: 'Gemini returned an unreadable image match list.' }) }
      if (!Array.isArray(parsed.matches)) return res.status(502).json({ error: 'The image matcher returned an invalid result.' })
      const matches = parsed.matches.map((item: any) => ({
        imageIndex: Number(item.imageIndex),
        beatIndex: Number(item.beatIndex),
        reason: String(item.reason || 'Visual match').slice(0, 220),
      })).filter((item: any) => Number.isInteger(item.imageIndex) && item.imageIndex >= 0 && item.imageIndex < assets.length && Number.isInteger(item.beatIndex) && item.beatIndex >= 0 && item.beatIndex < beats.length)
      const byImage = new Map<number, any>()
      matches.forEach((item: any) => byImage.set(item.imageIndex, item))
      if (byImage.size !== assets.length) return res.status(502).json({ error: 'Gemini missed one or more images. Please retry this batch.' })
      return res.status(200).json({ matches: assets.map((asset: any, index: number) => ({ assetId: asset.id, assetName: asset.name, beatIndex: byImage.get(index).beatIndex, reason: byImage.get(index).reason })) })
    } catch (error) {
      lastError = error instanceof Error ? error.message : 'Unknown network error.'
      console.error('StoryStudio image matching attempt failed:', lastError.replaceAll(apiKey, '[REDACTED]'))
      if (attempt < 2) {
        await new Promise(resolve => setTimeout(resolve, 700 * (attempt + 1)))
        continue
      }
    }
  }
  return res.status(503).json({ error: 'Image matching is temporarily unavailable after 3 attempts. ' + lastError.slice(0, 140) })
}
