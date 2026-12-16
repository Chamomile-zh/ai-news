import { useState, useCallback, useRef } from 'react'
import type { ArticleContent, ArticlesPayload, NewsItem } from '../types'

function countWords(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length
  const latin = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length
  return cjk + latin
}

function parseJinaMarkdown(md: string, item: NewsItem): ArticleContent {
  let title: string | null = null
  let body = md

  const titleMatch = md.match(/^Title:\s*(.+)$/m)
  if (titleMatch) title = titleMatch[1].trim()

  const markerIdx = md.indexOf('Markdown Content:')
  if (markerIdx !== -1) {
    body = md.slice(markerIdx + 'Markdown Content:'.length)
  }

  const lines = body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  const paragraphs: string[] = []
  const seen = new Set<string>()
  let totalChars = 0

  for (const raw of lines) {
    if (paragraphs.length >= 80 || totalChars >= 12000) break
    // Strip markdown image syntax and simplify markdown links `[text](url)` -> `text`
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(raw)) continue
    if (/^[-=*_]{3,}$/.test(raw)) continue

    let cleaned = raw
      .replace(/!\[[^\]]*\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()

    if (!cleaned || cleaned.length < 4) continue

    if (cleaned.startsWith('# ')) {
      cleaned = `## ${cleaned.slice(2).trim()}`
    } else if (cleaned.startsWith('## ')) {
      cleaned = `## ${cleaned.slice(3).trim()}`
    } else if (/^#{3,6}\s+/.test(cleaned)) {
      cleaned = `### ${cleaned.replace(/^#{3,6}\s+/, '').trim()}`
    } else if (/^[-*+]\s+/.test(cleaned)) {
      const text = cleaned.replace(/^[-*+]\s+/, '').trim()
      if (text.length < 10) continue
      cleaned = `• ${text}`
    } else if (cleaned.startsWith('>')) {
      cleaned = `> ${cleaned.replace(/^>+\s*/, '').trim()}`
    } else if (cleaned.length < 14 && !/[\u4e00-\u9fff]{6,}/.test(cleaned)) {
      continue
    }

    if (seen.has(cleaned)) continue
    seen.add(cleaned)
    paragraphs.push(cleaned)
    totalChars += cleaned.length
  }

  const status: 'ok' | 'partial' | 'failed' =
    (totalChars >= 120 && paragraphs.length >= 2) || totalChars >= 220
      ? 'ok'
      : paragraphs.length > 0
        ? 'partial'
        : 'failed'

  return {
    id: item.id,
    url: item.url,
    title: title || item.title_zh || item.title,
    byline: item.source || null,
    excerpt: paragraphs[0] ? paragraphs[0].replace(/^[#>\s•]+/, '').slice(0, 200) : null,
    lead_image: null,
    paragraphs,
    word_count: countWords(paragraphs.join(' ')),
    fetched_at: new Date().toISOString(),
    status,
    error: status === 'failed' ? '在线解析未能提取到正文内容' : null,
    origin: 'jina-reader',
  }
}

export function useArticleReader() {
  const [activeItem, setActiveItem] = useState<NewsItem | null>(null)
  const [article, setArticle] = useState<ArticleContent | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const staticMapRef = useRef<Record<string, ArticleContent> | null>(null)
  const staticLoadedRef = useRef(false)
  const sessionCacheRef = useRef<Map<string, ArticleContent>>(new Map())
  const abortRef = useRef<AbortController | null>(null)

  const ensureStaticArticles = useCallback(async (): Promise<Record<string, ArticleContent>> => {
    if (staticLoadedRef.current) {
      return staticMapRef.current || {}
    }
    staticLoadedRef.current = true
    try {
      const basePath = import.meta.env.BASE_URL || '/'
      const res = await fetch(`${basePath}data/articles-24h.json`)
      if (res.ok) {
        const payload = (await res.json()) as ArticlesPayload
        staticMapRef.current = payload.articles || {}
        return staticMapRef.current
      }
    } catch {
      // Optional static cache file may not exist yet
    }
    staticMapRef.current = {}
    return {}
  }, [])

  const fetchLive = useCallback(
    async (item: NewsItem, signal: AbortSignal): Promise<ArticleContent | null> => {
      // 1. Local Vite dev middleware (zero external dependency, works in dev mode)
      if (import.meta.env.DEV) {
        try {
          const res = await fetch(`/api/extract?url=${encodeURIComponent(item.url)}`, { signal })
          if (res.ok) {
            const data = (await res.json()) as Omit<ArticleContent, 'id'>
            if (data && data.status !== 'failed' && data.paragraphs?.length > 0) {
              return {
                ...data,
                id: item.id,
                origin: 'local-api',
              }
            }
          }
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') throw err
        }
      }

      // 2. Online fallback via Jina Reader (works on static GitHub Pages)
      try {
        const jinaUrl = `https://r.jina.ai/${item.url}`
        const res = await fetch(jinaUrl, {
          signal,
          headers: { Accept: 'text/plain' },
        })
        if (res.ok) {
          const text = await res.text()
          const parsed = parseJinaMarkdown(text, item)
          if (parsed.status !== 'failed' && parsed.paragraphs.length > 0) {
            return parsed
          }
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') throw err
      }

      return null
    },
    []
  )

  const loadForItem = useCallback(
    async (item: NewsItem, forceLive: boolean = false) => {
      if (abortRef.current) {
        abortRef.current.abort()
      }
      const controller = new AbortController()
      abortRef.current = controller

      setError(null)

      // Check session cache first
      if (!forceLive) {
        const cached = sessionCacheRef.current.get(item.id)
        if (cached && cached.status === 'ok') {
          setArticle(cached)
          setLoading(false)
          return
        }

        // Check static pre-fetched articles-24h.json
        setLoading(true)
        const staticMap = await ensureStaticArticles()
        if (controller.signal.aborted) return

        const staticHit = staticMap[item.id]
        if (staticHit && staticHit.status === 'ok') {
          const withOrigin: ArticleContent = { ...staticHit, origin: 'static' }
          sessionCacheRef.current.set(item.id, withOrigin)
          setArticle(withOrigin)
          setLoading(false)
          return
        }

        // Show partial static/summary content immediately while trying live fetch
        if (staticHit && staticHit.paragraphs.length > 0) {
          setArticle({ ...staticHit, origin: 'static' })
        } else if (item.summary && item.summary.trim().length > 0) {
          setArticle({
            id: item.id,
            url: item.url,
            title: item.title_zh || item.title,
            byline: item.source || null,
            excerpt: item.summary.trim(),
            lead_image: null,
            paragraphs: [item.summary.trim()],
            word_count: countWords(item.summary),
            fetched_at: new Date().toISOString(),
            status: 'partial',
            origin: 'summary',
          })
        } else {
          setArticle(null)
        }
      } else {
        setLoading(true)
      }

      // Live extraction fallback
      try {
        const live = await fetchLive(item, controller.signal)
        if (controller.signal.aborted) return

        if (live) {
          sessionCacheRef.current.set(item.id, live)
          setArticle(live)
          setError(null)
        } else {
          setError('目标站点可能存在反爬保护或需要动态渲染，未能提取完整正文')
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return
        setError('正文解析请求超时或失败，可直接前往原文阅读')
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    },
    [ensureStaticArticles, fetchLive]
  )

  const openArticle = useCallback(
    (item: NewsItem) => {
      setActiveItem(item)
      loadForItem(item, false)
    },
    [loadForItem]
  )

  const retryLiveExtract = useCallback(() => {
    if (activeItem) {
      loadForItem(activeItem, true)
    }
  }, [activeItem, loadForItem])

  const closeArticle = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort()
    }
    setActiveItem(null)
    setLoading(false)
    setError(null)
  }, [])

  return {
    activeItem,
    article,
    loading,
    error,
    openArticle,
    retryLiveExtract,
    closeArticle,
  }
}
