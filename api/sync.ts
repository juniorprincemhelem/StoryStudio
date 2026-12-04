export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not connected. Add GEMINI_API_KEY in Vercel and redeploy.' })
  const script = typeof req.body?.script === 'string' ? req.body.script.trim() : ''
  const duration = Number(req.body?.duration)
  if (!script) return res.status(400).json({ error: 'Paste your narration script first.' })
  if (script.length > 20000) return res.status(400).json({ error: 'Please keep the script under 20,000 characters for this first version.' })
  if (!Number.isFinite(duration) || duration < 1 || duration > 3600) return res.status(400).json({ error: 'Upload a narration between 1 second and 60 minutes first.' })
  const prompt = [
    'You are StoryStudio, a professional visual story editor. Convert this narration script into a chronological shot list for a YouTube video.',
    'Return ONLY valid JSON: {"summary":"short summary","scenes":[{"title":"short visual shot title","note":"what the viewer should see; concrete visual direction","duration":4.2,"scriptExcerpt":"short exact phrase from the supplied script"}]}',
    'Create one scene per distinct visual beat, not one per sentence. Use enough scenes to keep the video visually engaging: usually shots of about 3 to 7 seconds, shorter for fast action and longer for calm or complex moments. For a five-minute video, expect many dozens of shots if the script supports it. Do not pad with repeated or invented events.',
    'Keep every scene in script order. Every script excerpt must be copied from the supplied script, not invented. Visual notes must faithfully represent the narration; do not add new factual claims. Give each scene a duration weight in seconds. The server will scale the weights to the exact narration duration, so the weights do not need to sum to the duration.',
    'Do not create intro/outro filler unless the script contains it. Do not exceed 100 scenes. Titles should be concise and distinct. Notes should be useful to an image-generation artist.',
    'NARRATION DURATION SECONDS: ' + duration.toFixed(2),
    'SCRIPT:',
    script,
  ].join('\n\n')
  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const body = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.25, maxOutputTokens: 10000, responseMimeType: 'application/json' },
    })
    let response: Response | undefined
    let data: any
    const delays = [700, 1400, 2800]
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      if (response.ok) { data = await response.json(); break }
      if (![500, 502, 503, 504].includes(response.status) || attempt === delays.length) {
        data = await response.json().catch(() => ({}))
        break
      }
      await new Promise(resolve => setTimeout(resolve, delays[attempt]))
    }
    if (!response?.ok) {
      const status = response?.status || 502
      const detail = String(data?.error?.message || 'Google returned an unspecified error.').replaceAll(apiKey, '[REDACTED]').slice(0, 400)
      console.error('StoryStudio sync API error:', status, detail)
      return res.status(status === 429 ? 429 : status === 503 ? 503 : 502).json({ error: status === 503 ? 'Gemini is temporarily overloaded. Try again shortly.' : status === 429 ? 'Gemini rate limit reached. Please wait and try again.' : `Gemini could not analyse this script: ${detail}` })
    }
    const raw = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim()
    if (!raw) return res.status(502).json({ error: 'Gemini returned an empty shot list. Try a shorter script.' })
    let parsed: any
    try { parsed = JSON.parse(raw) } catch { return res.status(502).json({ error: 'Gemini returned an unreadable shot list. Try again or shorten the script.' }) }
    if (!Array.isArray(parsed.scenes) || parsed.scenes.length < 1) return res.status(502).json({ error: 'No visual scenes were found in that script.' })
    const source = parsed.scenes.slice(0, 100).map((item: any, index: number) => ({
      title: String(item.title || `Visual beat ${index + 1}`).trim().slice(0, 100),
      note: String(item.note || '').trim().slice(0, 500),
      scriptExcerpt: String(item.scriptExcerpt || '').trim().slice(0, 300),
      weight: Math.max(1, Math.min(60, Number(item.duration) || 4)),
    }))
    if (source.length > Math.floor(duration)) return res.status(422).json({ error: 'The AI created more shots than the narration has seconds. Try again with a shorter or more condensed shot list.' })
    const totalWeight = source.reduce((sum: number, item: any) => sum + item.weight, 0)
    const distributable = duration - source.length
    const scenes = source.map((item: any) => ({ title: item.title, note: item.note, scriptExcerpt: item.scriptExcerpt, duration: Math.round((1 + distributable * item.weight / totalWeight) * 100) / 100 }))
    const roundedTotal = scenes.reduce((sum: number, item: any) => sum + item.duration, 0)
    scenes[scenes.length - 1].duration = Math.round((scenes[scenes.length - 1].duration + duration - roundedTotal) * 100) / 100
    return res.status(200).json({ summary: String(parsed.summary || 'Your script has been mapped into visual beats.'), duration, scenes })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown server error.'
    console.error('StoryStudio script sync failed:', detail.replaceAll(apiKey, '[REDACTED]'))
    return res.status(500).json({ error: 'Could not analyse the script: ' + detail.slice(0, 250) })
  }
}
