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
    ...( ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'float'].includes(scene.motion) ? { motion: scene.motion } : {}),
    ...(Number.isFinite(Number(scene.motionAmount)) ? { motionAmount: Math.max(4, Math.min(24, Number(scene.motionAmount))) } : {}),
    ...( ['cut', 'dissolve', 'fade'].includes(scene.transitionIn) ? { transitionIn: scene.transitionIn } : {}),
    ...(typeof scene.imageAssetId === 'string' ? { imageAssetId: scene.imageAssetId.slice(0, 200) } : {}),
    ...(typeof scene.shotFraming === 'string' ? { shotFraming: scene.shotFraming.slice(0, 120) } : {}),
    ...(typeof scene.shotMotion === 'string' ? { shotMotion: scene.shotMotion.slice(0, 120) } : {}),
  })) : []
  const hasAssets = Array.isArray(req.body?.assets)
  const allowedAssetKinds = ['image', 'character', 'audio', 'video']
  const assets = Array.isArray(req.body?.assets) ? req.body.assets.slice(0, 300).flatMap((asset: any) => {
    if (typeof asset?.id !== 'string' || typeof asset?.name !== 'string' || !allowedAssetKinds.includes(asset.kind)) return []
    return [{ id: asset.id.slice(0, 200), name: asset.name.slice(0, 120), kind: asset.kind }]
  }) : []
  const beatCount = Number.isInteger(req.body?.beatCount) && req.body.beatCount >= 0 ? req.body.beatCount : undefined
  const prompt = [
    'You are StoryStudio, an AI storytelling and video-editing assistant.',
    'Analyze the user request and current project. Return ONLY valid JSON, with no markdown fences, in this exact shape:',
    '{"reply":"A concise explanation for the creator","actions":[{"type":"set_scene_duration","sceneId":1,"duration":6},{"type":"rename_scene","sceneId":2,"title":"New title"},{"type":"update_scene_note","sceneId":3,"note":"New direction"}]}',
    'Allowed actions and exact JSON shapes:',
    '{"type":"set_scene_duration","sceneId":1,"duration":6}',
    '{"type":"rename_scene","sceneId":1,"title":"New title"}',
    '{"type":"update_scene_note","sceneId":1,"note":"New direction"}',
    '{"type":"set_scene_motion","sceneId":1,"motion":"zoom-in","amount":12}',
    '{"type":"set_scene_transition","sceneId":1,"transition":"dissolve"}',
    '{"type":"assign_scene_image","sceneId":1,"assetId":"asset-id"}',
    '{"type":"add_scene","afterSceneId":1,"title":"New scene","duration":5,"note":"Scene direction"}',
    '{"type":"delete_scene","sceneId":1}',
    '{"type":"move_scene","sceneId":2,"afterSceneId":1}',
    'Motion values: none, zoom-in, zoom-out, pan-left, pan-right, float. Motion amount (optional, 4 to 24) is how many percent the camera zooms over the scene: 12 is the default and is subtle, 16 to 20 is clearly visible, 24 is dramatic. Only include amount when the creator asks for a stronger or weaker move; otherwise omit it so the default is kept. Transition values: cut, dissolve, fade. Durations are 1 to 600 seconds. Scene titles are max 160 chars; notes are max 500 chars.',
    'SCENE AND ASSET ID RULES: Use only scene ids from validSceneIds for sceneId and non-null afterSceneId values. Use only asset ids from supplied assets. assign_scene_image may ONLY use assets whose kind is image (never character, audio, or video). afterSceneId may be null where its action shape permits it; null means the start of the scene order. Never invent IDs.',
    'Only include actions the creator explicitly asked for or clearly approved. Advice-only requests return an empty actions array. Never claim an action was already applied. Keep reply useful and concise.',
    '',
    'PROJECT CONTEXT:',
    JSON.stringify({ project, validSceneIds: scenes.map((scene: any) => scene.id), scenes, ...(hasAssets ? { assets } : {}), ...(beatCount !== undefined ? { beatCount } : {}) }),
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
    const imageAssetIds = new Set(assets.filter((asset: any) => asset.kind === 'image').map((asset: any) => asset.id))
    const remainingSceneIds = new Set(validIds)
    const allowedMotions = ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'float']
    const allowedTransitions = ['cut', 'dissolve', 'fade']
    const actions = Array.isArray(parsed.actions) ? parsed.actions.slice(0, 100).flatMap((action: any) => {
      if (!action || typeof action !== 'object' || !['set_scene_duration', 'rename_scene', 'update_scene_note', 'set_scene_motion', 'set_scene_transition', 'assign_scene_image', 'add_scene', 'delete_scene', 'move_scene'].includes(action.type)) return []
      const requestedId = action.sceneId ?? action.scene_id ?? action.id
      const sceneId = Number(requestedId)
      if (action.type === 'add_scene') {
        const afterSceneId = action.afterSceneId === null ? null : Number(action.afterSceneId)
        if (action.afterSceneId !== null && !validIds.has(afterSceneId)) return []
        if (typeof action.title !== 'string' || !action.title.trim() || typeof action.note !== 'string' || !Number.isFinite(Number(action.duration))) return []
        return [{ type: action.type, afterSceneId, title: action.title.trim().slice(0, 160), duration: Math.max(1, Math.min(600, Math.round(Number(action.duration)))), note: action.note.slice(0, 500) }]
      }
      if (!validIds.has(sceneId) || !remainingSceneIds.has(sceneId)) return []
      if (action.type === 'set_scene_duration') {
        const duration = Number(action.duration)
        return Number.isFinite(duration) ? [{ type: action.type, sceneId, duration: Math.max(1, Math.min(600, Math.round(duration))) }] : []
      }
      if (action.type === 'rename_scene' && typeof action.title === 'string' && action.title.trim()) return [{ type: action.type, sceneId, title: action.title.trim().slice(0, 160) }]
      if (action.type === 'update_scene_note' && typeof action.note === 'string') return [{ type: action.type, sceneId, note: action.note.slice(0, 500) }]
      if (action.type === 'set_scene_motion' && allowedMotions.includes(action.motion)) {
        const amount = Number(action.amount)
        return [{ type: action.type, sceneId, motion: action.motion, ...(action.amount !== undefined && Number.isFinite(amount) ? { amount: Math.max(4, Math.min(24, amount)) } : {}) }]
      }
      if (action.type === 'set_scene_transition' && allowedTransitions.includes(action.transition)) return [{ type: action.type, sceneId, transition: action.transition }]
      if (action.type === 'assign_scene_image' && typeof action.assetId === 'string' && imageAssetIds.has(action.assetId)) return [{ type: action.type, sceneId, assetId: action.assetId }]
      if (action.type === 'delete_scene') {
        if (remainingSceneIds.size <= 1) return []
        remainingSceneIds.delete(sceneId)
        return [{ type: action.type, sceneId }]
      }
      if (action.type === 'move_scene') {
        const afterSceneId = action.afterSceneId === null ? null : Number(action.afterSceneId)
        if (action.afterSceneId !== null && (!validIds.has(afterSceneId) || !remainingSceneIds.has(afterSceneId))) return []
        if (afterSceneId === sceneId) return []
        return [{ type: action.type, sceneId, afterSceneId }]
      }
      return []
    }) : []
    return res.status(200).json({ reply: String(parsed.reply || 'Here is your editing plan.'), actions })
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown server error.'
    console.error('StoryStudio Gemini request failed:', errorMessage.replaceAll(apiKey, '[REDACTED]'))
    return res.status(500).json({ error: 'Could not reach Gemini: ' + errorMessage.slice(0, 300) })
  }
}
