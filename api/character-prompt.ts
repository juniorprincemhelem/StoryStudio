const ALLOWED_BACKGROUNDS = ['#00FF00', '#FF00FF', '#0000FF', '#00FFFF', '#FFFF00']
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed.' }) }
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : ''
  const style = typeof req.body?.style === 'string' ? req.body.style.trim() : ''
  if (!description) return res.status(400).json({ error: 'Describe one character first.' })
  if (description.length > 500) return res.status(400).json({ error: 'Keep the character description under 500 characters.' })
  if (style.length > 300) return res.status(400).json({ error: 'Keep the style line under 300 characters.' })
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) return res.status(503).json({ error: 'Gemini is not connected. Character prompt suggestions are unavailable right now.' })
  const instructions = `You are the character prompt builder for StoryStudio, a tool for making faceless story videos with flat 2D cutout characters.

The creator will describe one character (an animal, insect, person, or object). Return ONLY valid JSON, with no markdown fences, in this exact shape:
{"backgroundHex":"#00FF00","reason":"short explanation","avoidColors":["pink","brown"],"prompt":"the full image prompt"}

BACKGROUND COLOR RULES:
1. First list every color that appears on the character, including small parts: ears, nose, feet, tail, tongue, beak, wings, spots, stripes, shadows, and highlights.
2. Choose ONE flat background from this list that is clearly different from every color on the character: bright green #00FF00, bright magenta #FF00FF, bright blue #0000FF, bright cyan #00FFFF, bright yellow #FFFF00.
3. Prefer green #00FF00 by default. Use magenta if the character is green, use blue if the character is green AND pink, and avoid yellow for tan, golden or orange characters.
4. Never choose a background color that also appears on the character, even in a small area. If two options seem equally safe, choose the one farthest from the character's main colors.
5. The reason must name the colors you avoided and why, in one sentence.

IMAGE PROMPT RULES. The prompt field must be one ready-to-paste prompt that includes ALL of these:
- A single full-body character, neutral relaxed pose, centered in frame, with generous empty space on all sides so no part of it (ears, tail, antennae, legs, wings, whiskers) touches the image edges.
- A flat solid background in the chosen hex color, completely uniform, with no floor, no shadow, no gradient, and no texture.
- NO eyes drawn: the eye areas must be smooth and empty, because animated eyes are added later in the editor. If the character normally has eyes, say explicitly: smooth empty eye areas, no eyes, no pupils.
- The chosen background color must not appear anywhere on the character.
- Dark reddish-brown outlines with soft hand-painted shading, in a cinematic 2D storybook style.
- Thick, clean, solid outlines on thin parts such as legs, antennae, whiskers, and tails. Wings must be opaque, not see-through.
- No text, no labels, no props touching the edges, 16:9.
- Include real-world size if given or well known.
Do not add scenery, other characters, or extra objects. If description contains several characters, use only the main one and mention in reason that others should be generated separately.

CREATOR DESCRIPTION:
${description}${style ? `

CREATOR STYLE LINE:
${style}` : ''}`
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`
  const retryDelays = [700, 1400, 2800]
  let response: Response | undefined
  let data: any
  let networkError = ''
  for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
    try {
      response = await fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: instructions }] }], generationConfig: { temperature: 0.25, maxOutputTokens: 1200, responseMimeType: 'application/json' } }) })
      if (response.ok) { data = await response.json(); break }
      if (![500, 502, 503, 504].includes(response.status) || attempt === retryDelays.length) { data = await response.json().catch(() => ({})); break }
      await wait(retryDelays[attempt])
    } catch (error) {
      networkError = (error instanceof Error ? error.message : 'Network error').replaceAll(apiKey, '[REDACTED]')
      if (attempt === retryDelays.length) break
      await wait(retryDelays[attempt])
    }
  }
  if (!response?.ok) {
    const status = response?.status || 502
    const detail = String(data?.error?.message || networkError || 'Google returned an unspecified error.').replaceAll(apiKey, '[REDACTED]').slice(0, 240)
    console.error('Character prompt Gemini error:', status, detail)
    if (status === 429) return res.status(429).json({ error: 'Gemini rate limit reached. Please try again shortly.' })
    return res.status(status === 503 ? 503 : 502).json({ error: status === 503 ? 'Gemini is temporarily unavailable. Please try again shortly.' : `Character prompt request failed (${status}): ${detail}` })
  }
  const raw = data?.candidates?.[0]?.content?.parts?.map((part: any) => part.text || '').join('').trim()
  let parsed: any
  try { parsed = JSON.parse(raw || '') } catch { return res.status(502).json({ error: 'Gemini returned an unreadable character prompt. Please try again.' }) }
  const backgroundHex = typeof parsed.backgroundHex === 'string' ? parsed.backgroundHex : ''
  const generatedPrompt = typeof parsed.prompt === 'string' ? parsed.prompt.trim() : ''
  const prompt = generatedPrompt ? `${generatedPrompt}\n\nCharacter description: ${description}${style ? `\nStyle direction: ${style}` : ''}` : ''
  const avoidColors = Array.isArray(parsed.avoidColors) ? parsed.avoidColors.filter((value: any) => typeof value === 'string' && value.trim()).slice(0, 12).map((value: string) => value.trim().slice(0, 32)) : null
  const reason = typeof parsed.reason === 'string' ? parsed.reason.trim().slice(0, 300) : ''
  if (!/^#[0-9A-Fa-f]{6}$/.test(backgroundHex) || !ALLOWED_BACKGROUNDS.includes(backgroundHex.toUpperCase())) return res.status(502).json({ error: 'Gemini suggested an unsupported background color. Please try again.' })
  if (!prompt || prompt.length >= 2500 || !prompt.toUpperCase().includes(backgroundHex.toUpperCase())) return res.status(502).json({ error: 'Gemini returned an incomplete image prompt. Please try again.' })
  if (!avoidColors || !reason) return res.status(502).json({ error: 'Gemini returned incomplete color guidance. Please try again.' })
  return res.status(200).json({ backgroundHex: backgroundHex.toUpperCase(), reason, avoidColors, prompt })
}
