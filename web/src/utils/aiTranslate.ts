import type { AiSettings } from '../hooks/useAiSettings'

export function isMostlyEnglishText(paragraphs: string[]): boolean {
  const joined = paragraphs.join(' ')
  if (joined.length < 30) return false
  const cjkCount = (joined.match(/[\u4e00-\u9fff]/g) || []).length
  const latinCount = (joined.match(/[A-Za-z]/g) || []).length
  if (latinCount < 40) return false
  return cjkCount / (cjkCount + latinCount) < 0.15
}

function buildChatCompletionsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '')
  if (clean.endsWith('/chat/completions')) return clean
  return `${clean}/chat/completions`
}

async function callChatCompletion(
  settings: AiSettings,
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  signal?: AbortSignal
): Promise<string> {
  const endpoint = buildChatCompletionsUrl(settings.baseUrl)
  const payload = {
    model: settings.model.trim(),
    temperature: 0.2,
    messages,
  }

  const doDirect = async () => {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${settings.apiKey.trim()}`,
      },
      body: JSON.stringify(payload),
    })
    return res
  }

  const doDevProxy = async () => {
    return fetch('/api/ai-proxy', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpoint,
        apiKey: settings.apiKey.trim(),
        payload,
      }),
    })
  }

  let res: Response
  try {
    res = await doDirect()
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') throw err
    // In local Vite dev mode, transparently fall back to server-side proxy if CORS fails
    if (import.meta.env.DEV) {
      res = await doDevProxy()
    } else {
      throw new Error(
        '浏览器直连该 API 失败（可能是网络不可达或该接口未开启跨域 CORS，建议更换支持 CORS 的接口如 DeepSeek / OpenRouter）'
      )
    }
  }

  if (!res.ok) {
    let detail = `HTTP ${res.status}`
    try {
      const errJson = await res.json()
      const msg = errJson?.error?.message || errJson?.message || errJson?.error
      if (typeof msg === 'string' && msg.trim()) {
        detail = `${detail}: ${msg.trim().slice(0, 180)}`
      }
    } catch {
      // ignore body parse failure
    }
    throw new Error(`AI 接口请求失败 (${detail})`)
  }

  const data = await res.json()
  const content = data?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim()) {
    throw new Error('AI 接口返回内容为空，请检查模型名称是否正确')
  }
  return content.trim()
}

export async function testAiConnection(settings: AiSettings): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = performance.now()
  try {
    const reply = await callChatCompletion(settings, [
      { role: 'user', content: '请只回复“连接成功”四个字。' },
    ])
    const latencyMs = Math.round(performance.now() - start)
    return {
      ok: true,
      latencyMs,
      message: `连接成功（${latencyMs}ms）· 模型响应：${reply.slice(0, 30)}`,
    }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      message: err instanceof Error ? err.message : '连接失败',
    }
  }
}

const DEFAULT_SYSTEM_PROMPT = `你是一位专业的 AI 与科技领域英文编辑。请将用户提供的 JSON 字符串数组中的每一段英文内容准确、自然、流畅地翻译成简体中文。
严格遵守以下要求：
1. 保留专有名词、模型名、公司名与常见技术缩写（如 LLM、GPT、Claude、DeepSeek、Agent、API、Transformer、GitHub 等）。
2. 必须严格保留原段落前缀标记（如 "## "、"### "、"> "、"• "），不要增删或合并段落。
3. 只返回一个合法的 JSON 字符串数组，数组长度必须与输入完全一致，不要输出 markdown 代码块或任何额外解释。`

function parseTranslatedArray(raw: string, expectedLen: number): string[] {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()

  try {
    const parsed = JSON.parse(trimmed)
    if (Array.isArray(parsed) && parsed.length === expectedLen) {
      return parsed.map((v) => String(v ?? '').trim())
    }
  } catch {
    // Try extracting the JSON array substring
    const start = trimmed.indexOf('[')
    const end = trimmed.lastIndexOf(']')
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(trimmed.slice(start, end + 1))
        if (Array.isArray(parsed) && parsed.length === expectedLen) {
          return parsed.map((v) => String(v ?? '').trim())
        }
      } catch {
        // fall through
      }
    }
  }

  // Graceful line-based fallback if the model ignored strict JSON array output
  const lines = trimmed
    .split(/\n{2,}|\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === expectedLen) {
    return lines
  }

  if (expectedLen === 1) {
    return [trimmed]
  }

  // Pad or merge cleanly so indexes stay aligned
  const out: string[] = []
  for (let i = 0; i < expectedLen; i++) {
    out.push(lines[i] || '')
  }
  return out
}

function chunkParagraphs(paragraphs: string[], maxCharsPerBatch = 2200, maxItemsPerBatch = 12): string[][] {
  const batches: string[][] = []
  let current: string[] = []
  let currentChars = 0

  for (const p of paragraphs) {
    if (
      current.length > 0 &&
      (currentChars + p.length > maxCharsPerBatch || current.length >= maxItemsPerBatch)
    ) {
      batches.push(current)
      current = []
      currentChars = 0
    }
    current.push(p)
    currentChars += p.length
  }

  if (current.length > 0) {
    batches.push(current)
  }

  return batches
}

export interface TranslateProgress {
  completedBatches: number
  totalBatches: number
  translatedParagraphs: string[]
}

export async function translateParagraphsWithAi(
  paragraphs: string[],
  settings: AiSettings,
  onProgress?: (progress: TranslateProgress) => void,
  signal?: AbortSignal
): Promise<string[]> {
  const batches = chunkParagraphs(paragraphs)
  const translatedAll: string[] = []
  const systemPrompt = settings.customPrompt.trim()
    ? `${DEFAULT_SYSTEM_PROMPT}\n补充要求：${settings.customPrompt.trim()}`
    : DEFAULT_SYSTEM_PROMPT

  for (let i = 0; i < batches.length; i++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError')
    }
    const batch = batches[i]
    const rawReply = await callChatCompletion(
      settings,
      [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: JSON.stringify(batch) },
      ],
      signal
    )

    const translatedBatch = parseTranslatedArray(rawReply, batch.length)
    for (let j = 0; j < batch.length; j++) {
      translatedAll.push(translatedBatch[j] || batch[j])
    }

    onProgress?.({
      completedBatches: i + 1,
      totalBatches: batches.length,
      translatedParagraphs: [...translatedAll],
    })
  }

  return translatedAll
}
