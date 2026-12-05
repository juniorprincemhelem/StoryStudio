export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not connected. Add GEMINI_API_KEY in Vercel and redeploy.' })
  const input = Array.isArray(req.body?.scenes) ? req.body.scenes : []
  if (!input.length || input.length > 100) return res.status(400).json({ error: 'Provide between 1 and 100 visual beats.' })
  const parents = input.map((item: any, index: number) => ({
    index, title: String(item?.title || ('Visual beat ' + (index + 1))).slice(0, 100),
    note: String(item?.note || '').slice(0, 500),
    scriptExcerpt: String(item?.scriptExcerpt || '').slice(0, 300),
    duration: Number(item?.duration),
  }))
  if (parents.some((item: any) => !Number.isFinite(item.duration) || item.duration <= 0)) return res.status(400).json({ error: 'Every visual beat must have a valid duration.' })
  const totalDuration = parents.reduce((sum: number, item: any) => sum + item.duration, 0)
  const prompt = [
    'You are StoryStudio, a professional film editor. Expand each supplied visual beat into 2 or 3 consecutive camera shots covering the SAME moment or action.',
    'Return ONLY JSON: {"summary":"short summary","shots":[{"parentIndex":0,"title":"shot title","note":"visual direction","framing":"wide|medium|close-up|extreme close-up|overhead|low angle|detail","motion":"static|slow push-in|pull-back|pan left|pan right|tilt|subtle handheld","assetStrategy":"reuse|new-image"}]}',
    'Do not invent events, facts, characters, props or actions. Keep parent beat order. Split one moment into useful alternate framings/details/camera moves, not unrelated scenes.',
    'Prefer reuse when a crop, zoom or camera move can tell the same moment. Choose new-image only when a genuinely different visual is necessary. Do not claim an image has been created.',
    'Use 2 shots for short/simple beats and 3 for longer/complex beats. Maximum 250 shots. Every parentIndex must match an input index.',
    'INPUT BEATS:', JSON.stringify(parents),
  ].join('\n\n')
  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
    const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(apiKey)
    const body = JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { temperature: 0.2, maxOutputTokens: 12000, responseMimeType: 'application/json' } })
    let response: Response | undefined
    let data: any
    const delays = [700, 1400, 2800]
    for (let attempt = 0; attempt <= delays.length; attempt++) {
      response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })
      if (response.ok) { data = await response.json(); break }
      if (![500, 502, 503, 504].includes(response.status) || attempt === delays.length) { data = await response.json().catch(() => ({})); break }
      await new Promise(resolve => setTimeout(resolve, delays[attempt]))
    }
    if (!response?.ok) {
      const status = response?.status || 502
      const detail = String(data?.error?.message || 'Google returned an unspecified error.').replaceAll(apiKey, '[REDACTED]').slice(0, 300)
      console.error('StoryStudio shot expansion error:', status, detail)
      return res.status(status === 429 ? 429 : status === 503 ? 503 : 502).json({ error: status === 429 ? 'Gemini rate limit reached. Please wait and try again.' : status === 503 ? 'Gemini is temporarily overloaded. Try again shortly.' : 'Gemini could not expand these shots: ' + detail })
    }
    const raw = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim()
    if (!raw) return res.status(502).json({ error: 'Gemini returned an empty expanded shot list.' })
    let parsed: any
    try { parsed = JSON.parse(raw) } catch { return res.status(502).json({ error: 'Gemini returned an unreadable shot list. Try again.' }) }
    if (!Array.isArray(parsed.shots) || !parsed.shots.length || parsed.shots.length > 250) return res.status(502).json({ error: 'The expanded shot list was empty or too large.' })
    const grouped = new Map<number, any[]>()
    for (const shot of parsed.shots) {
      const parentIndex = Number(shot.parentIndex)
      if (!Number.isInteger(parentIndex) || parentIndex < 0 || parentIndex >= parents.length) continue
      const list = grouped.get(parentIndex) || []
      if (list.length < 3) list.push(shot)
      grouped.set(parentIndex, list)
    }
    if (parents.some((parent: any) => !grouped.get(parent.index)?.length)) return res.status(502).json({ error: 'Gemini missed one or more visual beats. Please try again.' })
    const scenes: any[] = []
    parents.forEach((parent: any) => {
      const shots = grouped.get(parent.index) || []
      const weights = shots.map((shot: any) => Math.max(1, Math.min(60, Number(shot.duration) || 4)))
      const weightTotal = weights.reduce((sum: number, value: number) => sum + value, 0)
      let used = 0
      shots.forEach((shot: any, index: number) => {
        const duration = index === shots.length - 1 ? Math.round((parent.duration - used) * 100) / 100 : Math.round(parent.duration * weights[index] / weightTotal * 100) / 100
        used += duration
        scenes.push({
          title: String(shot.title || parent.title).slice(0, 100),
          note: String(shot.note || parent.note).slice(0, 500),
          scriptExcerpt: parent.scriptExcerpt,
          duration,
          framing: String(shot.framing || 'medium').slice(0, 40),
          motion: String(shot.motion || 'static').slice(0, 40),
          assetStrategy: shot.assetStrategy === 'new-image' ? 'new-image' : 'reuse',
          parentIndex: parent.index,
        })
      })
    })
    const sum = scenes.reduce((value: number, scene: any) => value + scene.duration, 0)
    scenes[scenes.length - 1].duration = Math.round((scenes[scenes.length - 1].duration + totalDuration - sum) * 100) / 100
    return res.status(200).json({ summary: String(parsed.summary || 'Visual beats expanded into alternate camera shots.'), scenes, duration: totalDuration })
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown server error.'
    console.error('StoryStudio shot expansion failed:', detail.replaceAll(apiKey, '[REDACTED]'))
    return res.status(500).json({ error: 'Could not expand shots: ' + detail.slice(0, 200) })
  }
}
