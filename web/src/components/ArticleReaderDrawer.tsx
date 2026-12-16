import { useEffect, useState } from 'react'
import {
  X,
  ExternalLink,
  Star,
  Clock,
  RefreshCw,
  User,
  BookOpen,
  Sparkles,
  AlertCircle,
  Loader2,
} from 'lucide-react'
import type { ArticleContent, NewsItem } from '../types'
import { SourceBadge } from './SourceBadge'
import { formatDateTime } from '../utils/formatDate'

type FontSize = 'sm' | 'md' | 'lg'

const FONT_SIZE_KEY = 'ai-news-reader-font-size'

const FONT_SIZE_CLASSES: Record<FontSize, string> = {
  sm: 'text-[14px] leading-7',
  md: 'text-[16px] leading-8',
  lg: 'text-[18px] leading-9',
}

interface ArticleReaderDrawerProps {
  item: NewsItem | null
  article: ArticleContent | null
  loading: boolean
  error: string | null
  isFavorite: boolean
  onToggleFavorite: (url: string, title: string) => void
  onRetry: () => void
  onClose: () => void
}

function getOriginBadge(origin?: ArticleContent['origin']) {
  switch (origin) {
    case 'static':
      return {
        label: '静态缓存 · 秒开',
        className: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
      }
    case 'local-api':
      return {
        label: '本地实时解析',
        className: 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
      }
    case 'jina-reader':
      return {
        label: '在线 Reader 解析',
        className: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300',
      }
    case 'summary':
      return {
        label: '摘要预览',
        className: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
      }
    default:
      return null
  }
}

export function ArticleReaderDrawer({
  item,
  article,
  loading,
  error,
  isFavorite,
  onToggleFavorite,
  onRetry,
  onClose,
}: ArticleReaderDrawerProps) {
  const [imageHidden, setImageHidden] = useState(false)
  const [fontSize, setFontSize] = useState<FontSize>(() => {
    try {
      const saved = localStorage.getItem(FONT_SIZE_KEY)
      if (saved === 'sm' || saved === 'md' || saved === 'lg') return saved
    } catch {
      // ignore
    }
    return 'md'
  })

  useEffect(() => {
    setImageHidden(false)
  }, [item?.id, article?.lead_image])

  useEffect(() => {
    if (!item) return
    const prevOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = prevOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [item, onClose])

  const handleFontSizeChange = (size: FontSize) => {
    setFontSize(size)
    try {
      localStorage.setItem(FONT_SIZE_KEY, size)
    } catch {
      // ignore
    }
  }

  if (!item) return null

  const displayTitle = item.title_zh || item.title_en || item.title_bilingual || item.title
  const showOriginalSubTitle =
    item.title_en && item.title_zh && item.title_en.trim() !== item.title_zh.trim()
  const originBadge = getOriginBadge(article?.origin)
  const readMinutes = article?.word_count ? Math.max(1, Math.round(article.word_count / 320)) : null

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={displayTitle}
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />

      {/* Slide-over panel */}
      <div className="relative z-10 w-full max-w-3xl bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col animate-slide-in-right border-l border-slate-200 dark:border-slate-700">
        {/* Sticky Toolbar */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <SourceBadge siteId={item.site_id} siteName={item.site_name} />
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[140px] sm:max-w-[200px]">
              {item.source}
            </span>
            {originBadge && (
              <span
                className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium flex-shrink-0 ${originBadge.className}`}
              >
                <Sparkles className="w-3 h-3" />
                {originBadge.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
            {/* Font size selector */}
            <div className="hidden sm:flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 mr-1">
              {(['sm', 'md', 'lg'] as FontSize[]).map((sz) => (
                <button
                  key={sz}
                  onClick={() => handleFontSizeChange(sz)}
                  className={`px-2 py-1 text-xs rounded-md transition-colors ${
                    fontSize === sz
                      ? 'bg-white dark:bg-slate-700 text-primary-600 dark:text-primary-400 font-semibold shadow-sm'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                  title={`字号：${sz === 'sm' ? '小' : sz === 'md' ? '中' : '大'}`}
                >
                  {sz === 'sm' ? '小' : sz === 'md' ? '中' : '大'}
                </button>
              ))}
            </div>

            <button
              onClick={() => onToggleFavorite(item.url, displayTitle)}
              className={`p-2 rounded-lg transition-colors ${
                isFavorite
                  ? 'text-amber-500 bg-amber-50 dark:bg-amber-900/20'
                  : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
              title={isFavorite ? '取消收藏' : '收藏'}
            >
              <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
            </button>

            <button
              onClick={onRetry}
              disabled={loading}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors disabled:opacity-50"
              title="重新实时抓取正文"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-primary-500 hover:bg-primary-600 text-white transition-colors"
            >
              <span>原文</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>

            <button
              onClick={onClose}
              className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title="关闭 (Esc)"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Reading Content */}
        <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6">
          {/* Article Header */}
          <header className="pb-5 mb-6 border-b border-slate-200 dark:border-slate-700/80">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white leading-snug">
              {displayTitle}
            </h1>

            {showOriginalSubTitle && (
              <p className="mt-2 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                {item.title_en}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-4 text-xs text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {formatDateTime(item.published_at || item.first_seen_at)}
              </span>
              {article?.byline && (
                <span className="inline-flex items-center gap-1">
                  <User className="w-3.5 h-3.5" />
                  {article.byline}
                </span>
              )}
              {readMinutes && (
                <span className="inline-flex items-center gap-1">
                  <BookOpen className="w-3.5 h-3.5" />
                  约 {article?.word_count} 字 · 阅读 {readMinutes} 分钟
                </span>
              )}
            </div>
          </header>

          {/* Lead Image */}
          {article?.lead_image && !imageHidden && (
            <div className="mb-6 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800">
              <img
                src={article.lead_image}
                alt={displayTitle}
                referrerPolicy="no-referrer"
                onError={() => setImageHidden(true)}
                className="w-full max-h-80 object-cover"
              />
            </div>
          )}

          {/* Loading state (when no paragraphs yet) */}
          {loading && (!article || article.paragraphs.length === 0) && (
            <div className="py-10 space-y-4">
              <div className="flex items-center gap-2 text-sm text-primary-600 dark:text-primary-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>正在站内解析原文正文，请稍候...</span>
              </div>
              <div className="space-y-3 animate-pulse">
                <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-11/12" />
                <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-full" />
                <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-5/6" />
                <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-4/5" />
              </div>
            </div>
          )}

          {/* Inline subtle refreshing hint when partial content already shown */}
          {loading && article && article.paragraphs.length > 0 && (
            <div className="mb-4 flex items-center gap-2 px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 text-xs text-primary-700 dark:text-primary-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
              <span>已展示缓存摘要，正在尝试实时加载完整正文...</span>
            </div>
          )}

          {/* Rendered Article Body */}
          {article && article.paragraphs.length > 0 && (
            <article className={`space-y-4 text-slate-700 dark:text-slate-200 ${FONT_SIZE_CLASSES[fontSize]}`}>
              {article.paragraphs
                .filter((para, idx) => {
                  if (idx !== 0 || !para.startsWith('## ')) return true
                  const heading = para.slice(3).trim().toLowerCase()
                  const titles = [displayTitle, item.title, item.title_en, article.title]
                    .filter(Boolean)
                    .map((t) => String(t).trim().toLowerCase())
                  return !titles.includes(heading)
                })
                .map((para, idx) => {
                if (para.startsWith('## ')) {
                  return (
                    <h2
                      key={idx}
                      className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white pt-3 pb-1"
                    >
                      {para.slice(3)}
                    </h2>
                  )
                }
                if (para.startsWith('### ')) {
                  return (
                    <h3
                      key={idx}
                      className="text-base sm:text-lg font-semibold text-slate-800 dark:text-slate-100 pt-2"
                    >
                      {para.slice(4)}
                    </h3>
                  )
                }
                if (para.startsWith('> ')) {
                  return (
                    <blockquote
                      key={idx}
                      className="border-l-4 border-primary-400 dark:border-primary-500 pl-4 py-1 my-2 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 rounded-r-lg"
                    >
                      {para.slice(2)}
                    </blockquote>
                  )
                }
                if (para.startsWith('• ')) {
                  return (
                    <div key={idx} className="flex items-start gap-2.5 pl-1">
                      <span className="text-primary-500 font-bold select-none">•</span>
                      <span className="flex-1">{para.slice(2)}</span>
                    </div>
                  )
                }
                return (
                  <p key={idx} className="break-words">
                    {para}
                  </p>
                )
              })}
            </article>
          )}

          {/* Partial or Error Fallback Notice */}
          {!loading && (error || !article || article.status !== 'ok') && (
            <div className="mt-6 p-5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60">
              <div className="flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-500 flex-shrink-0 mt-0.5" />
                <div className="space-y-3 flex-1">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                      {article && article.paragraphs.length > 0
                        ? '当前仅提取到部分摘要内容'
                        : '暂时无法在站内直接提取完整正文'}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                      {error ||
                        article?.error ||
                        '部分网站（如微信公众号、视频页或动态渲染站点）限制了跨站正文抓取，你可以直接打开原文阅读完整排版。'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-primary-500 hover:bg-primary-600 text-white transition-colors"
                    >
                      <span>在新标签页阅读原文</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      onClick={onRetry}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>重新尝试解析</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Bottom footer inside drawer */}
          <div className="mt-8 pt-4 border-t border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs text-slate-400 dark:text-slate-500">
            <span className="truncate max-w-[65%]" title={item.url}>
              原文链接：{item.url}
            </span>
            <a
              href={item.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary-600 dark:text-primary-400 hover:underline flex-shrink-0"
            >
              <span>访问原网页</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
