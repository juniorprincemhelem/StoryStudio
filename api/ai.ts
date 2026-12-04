export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).json({ error: 'Method not allowed.' })
  }
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not connected yet. Add GEMINI_API_KEY in Vercel Environment Variables, then redeploy.' })
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : ''
  if (!message) return res.status(400).json({ error: 'Write a message first.' })
  if (message.length > 4000) return res.status(400).json({ error: 'Please keep each request under 4,000 characters.' })
  const project = typeof req.body?.project === 'string' ? req.body.project.slice(0, 120) : 'Untitled story'
  const scenes = Array.isArray(req.body?.scenes) ? req.body.scenes.slice(0, 150).map((scene: any) => ({
    title: String(scene.title ?? '').slice(0, 160),
    duration: Math.max(0, Math.min(600, Number(scene.duration) || 0)),
    note: String(scene.note ?? '').slice(0, 500),
  })) : []
  const prompt = [
    'You are StoryStudio, a practical AI storytelling and video-editing assistant.',
    'Help creators turn narrated scripts and still images into engaging videos, commonly 5–7 minutes long.',
    'Give concrete, editable suggestions for pacing, scene order, visual direction, camera movement, transitions, sound design and continuity.',
    'Do not claim to have changed the project or edited its timeline. Explain suggested changes clearly.',
    'Be concise but useful. Use numbered steps when recommending a sequence.',
    '',
    'PROJECT CONTEXT:',
    JSON.stringify({ project, scenes }),
    '',
    'USER REQUEST:',
    message,
  ].join('\\n')
  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const requestBody = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.7, maxOutputTokens: 1200 },
    })

    let response: Response | undefined
    let data: any
    const retryDelays = [700, 1400, 2800]
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: requestBody,
      })
      if (response.ok) {
        data = await response.json()
        break
      }
      if (![500, 502, 503, 504].includes(response.status) || attempt === retryDelays.length) {
        data = await response.json().catch(() => ({}))
        break
      }
      console.warn(`StoryStudio Gemini temporary error ${response.status}; retry ${attempt + 1}/${retryDelays.length}`)
      await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]))
    }

    if (!response?.ok) {
      const status = response?.status || 502
      const providerMessage = String(data?.error?.message || 'Google returned an unspecified error.')
        .replaceAll(apiKey, '[REDACTED]')
        .slice(0, 700)
      console.error('StoryStudio Gemini API error:', {
        status,
        statusText: response?.statusText,
        model,
        message: providerMessage,
      })
      if (status === 503) {
        return res.status(503).json({ error: 'Gemini is temporarily overloaded after several retries. Please try again in a minute. Your project has not been changed.' })
      }
      return res.status(status === 429 ? 429 : 502).json({
        error: status === 429
          ? 'Gemini rate limit reached. Please wait a little and try again.'
          : `Gemini API error (${status}): ${providerMessage}`,
      })
    }

    const reply = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('\\n').trim()
    if (!reply) return res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' })
    return res.status(200).json({ reply })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown server error.'
    console.error('StoryStudio Gemini request failed:', errorMessage.replaceAll(apiKey, '[REDACTED]'))
    return res.status(500).json({ error: 'Could not reach Gemini: ' + errorMessage.slice(0, 300) })
  }
}
