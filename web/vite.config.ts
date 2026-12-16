import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'
import fs from 'fs'

const repositoryName = process.env.GITHUB_REPOSITORY?.split('/')[1]
const pagesBase = repositoryName?.endsWith('.github.io')
  ? '/'
  : `/${repositoryName || 'ai-news-aggregator'}/`

function isBlockedHost(hostname: string): boolean {
  const h = hostname.toLowerCase()
  if (
    h === 'localhost' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true
  }
  if (/^127\./.test(h) || /^10\./.test(h) || /^192\.168\./.test(h) || /^169\.254\./.test(h)) {
    return true
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(h)) {
    return true
  }
  return false
}

function decodeHtmlEntities(input: string): string {
  const named: Record<string, string> = {
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
    '&nbsp;': ' ',
    '&mdash;': '—',
    '&ndash;': '–',
    '&hellip;': '…',
    '&ldquo;': '“',
    '&rdquo;': '”',
    '&lsquo;': '‘',
    '&rsquo;': '’',
  }
  return input
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      try {
        return String.fromCodePoint(parseInt(hex, 16))
      } catch {
        return ''
      }
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      try {
        return String.fromCodePoint(parseInt(dec, 10))
      } catch {
        return ''
      }
    })
    .replace(/&[a-zA-Z0-9#]+;/g, (m) => named[m] ?? m)
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

function matchMeta(html: string, attrName: string, attrValue: string): string | null {
  const re1 = new RegExp(
    `<meta[^>]*${attrName}=["']${attrValue}["'][^>]*content=["']([^"']+)["'][^>]*>`,
    'i'
  )
  const re2 = new RegExp(
    `<meta[^>]*content=["']([^"']+)["'][^>]*${attrName}=["']${attrValue}["'][^>]*>`,
    'i'
  )
  const m = html.match(re1) || html.match(re2)
  return m ? decodeHtmlEntities(m[1]).trim() : null
}

function countWords(text: string): number {
  const cjk = (text.match(/[\u4e00-\u9fff]/g) || []).length
  const latin = (text.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length
  return cjk + latin
}

function extractArticleLite(html: string, url: string) {
  const title =
    matchMeta(html, 'property', 'og:title') ||
    matchMeta(html, 'name', 'twitter:title') ||
    stripTags((html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || [])[1] || '') ||
    stripTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '') ||
    null

  const excerpt =
    matchMeta(html, 'property', 'og:description') ||
    matchMeta(html, 'name', 'description') ||
    matchMeta(html, 'name', 'twitter:description') ||
    null

  const byline =
    matchMeta(html, 'name', 'author') ||
    matchMeta(html, 'property', 'article:author') ||
    null

  let leadImage =
    matchMeta(html, 'property', 'og:image') ||
    matchMeta(html, 'name', 'twitter:image') ||
    null
  if (leadImage && !leadImage.startsWith('http')) {
    try {
      leadImage = new URL(leadImage, url).toString()
    } catch {
      leadImage = null
    }
  }

  // Strip noisy tags
  let cleaned = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|iframe|svg|canvas|nav|footer|aside|form)[^>]*>[\s\S]*?<\/\1>/gi, ' ')

  // Prefer main/article/wechat content block if present
  const containerMatch =
    cleaned.match(/<div[^>]*id=["']js_content["'][^>]*>([\s\S]*?)<\/div>/i) ||
    cleaned.match(/<article[^>]*>([\s\S]*?)<\/article>/i) ||
    cleaned.match(/<main[^>]*>([\s\S]*?)<\/main>/i)
  if (containerMatch && stripTags(containerMatch[1]).length >= 120) {
    cleaned = containerMatch[1]
  }

  const paragraphs: string[] = []
  const seen = new Set<string>()
  let totalChars = 0

  const blockRegex = /<(h[1-4]|p|blockquote|li)[^>]*>([\s\S]*?)<\/\1>/gi
  let match: RegExpExecArray | null
  while ((match = blockRegex.exec(cleaned)) !== null) {
    if (paragraphs.length >= 80 || totalChars >= 12000) break
    const tag = match[1].toLowerCase()
    const text = stripTags(match[2])
    if (!text) continue

    let formatted = text
    if (tag === 'h1' || tag === 'h2') {
      if (text.length < 2 || text.length > 160) continue
      formatted = `## ${text}`
    } else if (tag === 'h3' || tag === 'h4') {
      if (text.length < 2 || text.length > 160) continue
      formatted = `### ${text}`
    } else if (tag === 'blockquote') {
      if (text.length < 8) continue
      formatted = `> ${text}`
    } else if (tag === 'li') {
      if (text.length < 10) continue
      formatted = `• ${text}`
    } else if (text.length < 12 && !/[\u4e00-\u9fff]{6,}/.test(text)) {
      continue
    }

    if (seen.has(formatted)) continue
    seen.add(formatted)
    paragraphs.push(formatted)
    totalChars += formatted.length
  }

  let status: 'ok' | 'partial' | 'failed' = 'failed'
  if ((totalChars >= 120 && paragraphs.length >= 2) || totalChars >= 220) {
    status = 'ok'
  } else if (excerpt && excerpt.length >= 20) {
    status = 'partial'
    if (paragraphs.length === 0) paragraphs.push(excerpt)
  }

  const wordCount = countWords(paragraphs.join(' ') || excerpt || '')

  return {
    url,
    title,
    byline,
    excerpt,
    lead_image: leadImage,
    paragraphs,
    word_count: wordCount,
    fetched_at: new Date().toISOString(),
    status,
    error: status === 'failed' ? '未能从该页面提取完整正文，可能受反爬或动态渲染限制' : null,
  }
}

function articleExtractPlugin(): Plugin {
  const dataDir = path.resolve(__dirname, '../data')

  return {
    name: 'local-article-extract-api',
    configureServer(server) {
      // Serve ../data/*.json at /data/* without exposing the whole parent repo as publicDir
      // (Setting publicDir to '..' causes root node_modules/vite/.../env.mjs to be served raw without __DEFINES__ replacement!)
      server.middlewares.use('/data', (req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          next()
          return
        }
        try {
          const reqUrl = new URL(req.url || '/', 'http://localhost')
          const relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '')
          if (!relPath || relPath.includes('..')) {
            next()
            return
          }
          const fullPath = path.resolve(dataDir, relPath)
          if (!fullPath.startsWith(dataDir + path.sep) || !fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) {
            next()
            return
          }
          res.setHeader('Content-Type', fullPath.endsWith('.json') ? 'application/json; charset=utf-8' : 'application/octet-stream')
          fs.createReadStream(fullPath).pipe(res)
        } catch {
          next()
        }
      })

      server.middlewares.use('/api/ai-proxy', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end(JSON.stringify({ error: 'Method not allowed' }))
          return
        }

        try {
          const chunks: Buffer[] = []
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
          }
          const body = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
            endpoint?: string
            apiKey?: string
            payload?: unknown
          }

          const endpoint = (body.endpoint || '').trim()
          const apiKey = (body.apiKey || '').trim()
          if (!endpoint || !apiKey || !body.payload) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Missing endpoint, apiKey, or payload' }))
            return
          }

          let parsed: URL
          try {
            parsed = new URL(endpoint)
          } catch {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Invalid API endpoint URL' }))
            return
          }

          if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
            res.statusCode = 403
            res.end(JSON.stringify({ error: 'API endpoint host not allowed' }))
            return
          }

          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 45000)

          const upstream = await fetch(parsed.toString(), {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${apiKey}`,
            },
            body: JSON.stringify(body.payload),
          })
          clearTimeout(timer)

          const text = await upstream.text()
          res.statusCode = upstream.status
          res.end(text)
        } catch (err) {
          res.statusCode = 502
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : 'AI 代理请求失败',
            })
          )
        }
      })

      server.middlewares.use('/api/extract', async (req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        try {
          const reqUrl = new URL(req.url || '', 'http://localhost')
          const target = reqUrl.searchParams.get('url')?.trim() || ''
          if (!target) {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Missing url parameter' }))
            return
          }

          let parsed: URL
          try {
            parsed = new URL(target)
          } catch {
            res.statusCode = 400
            res.end(JSON.stringify({ error: 'Invalid url parameter' }))
            return
          }

          if (!['http:', 'https:'].includes(parsed.protocol) || isBlockedHost(parsed.hostname)) {
            res.statusCode = 403
            res.end(JSON.stringify({ error: 'URL not allowed' }))
            return
          }

          const controller = new AbortController()
          const timer = setTimeout(() => controller.abort(), 12000)

          const upstream = await fetch(parsed.toString(), {
            signal: controller.signal,
            headers: {
              'User-Agent':
                'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
              Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
              'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
            },
          })
          clearTimeout(timer)

          if (!upstream.ok) {
            res.statusCode = 502
            res.end(JSON.stringify({ error: `目标网站返回 HTTP ${upstream.status}` }))
            return
          }

          const html = (await upstream.text()).slice(0, 2 * 1024 * 1024)
          const article = extractArticleLite(html, parsed.toString())
          res.statusCode = 200
          res.end(JSON.stringify(article))
        } catch (err) {
          res.statusCode = 502
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : '抓取失败',
            })
          )
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), articleExtractPlugin()],
  base: process.env.GITHUB_PAGES ? pagesBase : '/',
  server: {
    port: 3000,
    open: true,
    fs: {
      allow: ['..']
    }
  },
  publicDir: false,
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    copyPublicDir: false,
  },
})
