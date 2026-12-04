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
    id: Number(scene.id),
    title: String(scene.title ?? '').slice(0, 160),
    duration: Math.max(1, Math.min(600, Number(scene.duration) || 1)),
    note: String(scene.note ?? '').slice(0, 500),
  })) : []
  const prompt = [
    'You are StoryStudio, an AI storytelling and video-editing assistant.',
    'Analyze the user request and current project. Return ONLY valid JSON, with no markdown fences, in this exact shape:',
    '{"reply":"A concise explanation for the creator","actions":[{"type":"set_scene_duration","sceneId":1,"duration":6},{"type":"rename_scene","sceneId":2,"title":"New title"},{"type":"update_scene_note","sceneId":3,"note":"New direction"}]}',
    'Allowed action types are set_scene_duration (duration must be 1 to 600 seconds), rename_scene (title max 160 chars), and update_scene_note (note max 500 chars).',
    'SCENE ID RULE: Every supplied scene has a valid positive integer id. The exact valid IDs are listed below. You MUST use the matching numeric id as sceneId; never claim IDs are missing or invalid. Match scene names and order to the supplied IDs. If the user asks to apply timings from the current request, return one set_scene_duration action per matching scene. Only include actions the user explicitly asked for or clearly approved. Suggestions and analysis alone are NOT permission to modify the project: when the user asks for advice, return actions as an empty array.',
    'Do not invent scene IDs. Keep reply useful and concise. Never claim an action has already been applied.',
    '',
    'PROJECT CONTEXT:',
    JSON.stringify({ project, validSceneIds: scenes.map((scene: any) => scene.id), scenes }),
    '',
    'USER REQUEST:',
    message,
  ].join('\n')
  try {
    const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
    const requestBody = JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 1400, responseMimeType: 'application/json' },
    })
    let response: Response | undefined
    let data: any
    const retryDelays = [700, 1400, 2800]
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: requestBody })
      if (response.ok) { data = await response.json(); break }
      if (![500, 502, 503, 504].includes(response.status) || attempt === retryDelays.length) {
        data = await response.json().catch(() => ({}))
        break
      }
      console.warn(`StoryStudio Gemini temporary error ${response.status}; retry ${attempt + 1}/${retryDelays.length}`)
      await new Promise(resolve => setTimeout(resolve, retryDelays[attempt]))
    }
    if (!response?.ok) {
      const status = response?.status || 502
      const providerMessage = String(data?.error?.message || 'Google returned an unspecified error.').replaceAll(apiKey, '[REDACTED]').slice(0, 700)
      console.error('StoryStudio Gemini API error:', { status, model, message: providerMessage })
      if (status === 503) return res.status(503).json({ error: 'Gemini is temporarily overloaded after several retries. Please try again in a minute. Your project has not been changed.' })
      return res.status(status === 429 ? 429 : 502).json({ error: status === 429 ? 'Gemini rate limit reached. Please wait a little and try again.' : `Gemini API error (${status}): ${providerMessage}` })
    }
    const raw = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim()
    if (!raw) return res.status(502).json({ error: 'Gemini returned an empty response. Please try again.' })
    let parsed: any
    try { parsed = JSON.parse(raw) } catch { return res.status(502).json({ error: 'Gemini returned an unreadable edit plan. Please try again.' }) }
    const validIds = new Set(scenes.map((scene: any) => scene.id))
    const actions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 100).flatMap((action: any) => {
      const requestedId = action.sceneId ?? action.scene_id ?? action.id\n      const sceneId = Number(requestedId)
      if (!validIds.has(sceneId)) return []
      if (action.type === 'set_scene_duration') {
        const duration = Number(action.duration)
        return Number.isFinite(duration) ? [{ type: action.type, sceneId, duration: Math.max(1, Math.min(600, Math.round(duration))) }] : []
      }
      if (action.type === 'rename_scene' && typeof action.title === 'string' && action.title.trim()) return [{ type: action.type, sceneId, title: action.title.trim().slice(0, 160) }]
      if (action.type === 'update_scene_note' && typeof action.note === 'string') return [{ type: action.type, sceneId, note: action.note.slice(0, 500) }]
      return []
    }) : []
    return res.status(200).json({ reply: String(parsed.reply || 'Here is your editing plan.'), actions })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown server error.'
    console.error('StoryStudio Gemini request failed:', errorMessage.replaceAll(apiKey, '[REDACTED]'))
    return res.status(500).json({ error: 'Could not reach Gemini: ' + errorMessage.slice(0, 300) })
  }
}
