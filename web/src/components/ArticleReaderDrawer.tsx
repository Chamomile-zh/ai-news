import { useEffect, useMemo, useRef, useState } from 'react'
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
  Languages,
  Settings,
  StopCircle,
} from 'lucide-react'
import type { ArticleContent, NewsItem } from '../types'
import type { AiSettings } from '../hooks/useAiSettings'
import { isMostlyEnglishText, translateParagraphsWithAi } from '../utils/aiTranslate'
import { SourceBadge } from './SourceBadge'
import { formatDateTime } from '../utils/formatDate'

type FontSize = 'sm' | 'md' | 'lg'
type ViewMode = 'original' | 'zh' | 'bilingual'

const FONT_SIZE_KEY = 'ai-news-reader-font-size'

const FONT_SIZE_CLASSES: Record<FontSize, string> = {
  sm: 'text-[14px] leading-7',
  md: 'text-[16px] leading-8',
  lg: 'text-[18px] leading-9',
}

// Keep AI translations cached in memory during the current browser session
const translationSessionCache = new Map<string, string[]>()

interface ArticleReaderDrawerProps {
  item: NewsItem | null
  article: ArticleContent | null
  loading: boolean
  error: string | null
  isFavorite: boolean
  onToggleFavorite: (url: string, title: string) => void
  onRetry: () => void
  onClose: () => void
  aiSettings: AiSettings
  aiConfigured: boolean
  onOpenAiSettings: () => void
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

function renderFormattedBlock(para: string, key: string | number, muted = false) {
  if (para.startsWith('## ')) {
    return (
      <h2
        key={key}
        className={`text-lg sm:text-xl font-bold pt-3 pb-1 ${
          muted ? 'text-slate-500 dark:text-slate-400 text-base sm:text-lg' : 'text-slate-900 dark:text-white'
        }`}
      >
        {para.slice(3)}
      </h2>
    )
  }
  if (para.startsWith('### ')) {
    return (
      <h3
        key={key}
        className={`text-base sm:text-lg font-semibold pt-2 ${
          muted ? 'text-slate-500 dark:text-slate-400 text-sm sm:text-base' : 'text-slate-800 dark:text-slate-100'
        }`}
      >
        {para.slice(4)}
      </h3>
    )
  }
  if (para.startsWith('> ')) {
    return (
      <blockquote
        key={key}
        className={`border-l-4 pl-4 py-1 my-2 rounded-r-lg ${
          muted
            ? 'border-slate-300 dark:border-slate-600 text-slate-400 dark:text-slate-500 bg-slate-50/50 dark:bg-slate-800/30 text-sm'
            : 'border-primary-400 dark:border-primary-500 text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60'
        }`}
      >
        {para.slice(2)}
      </blockquote>
    )
  }
  if (para.startsWith('• ')) {
    return (
      <div key={key} className={`flex items-start gap-2.5 pl-1 ${muted ? 'text-slate-400 dark:text-slate-500 text-sm' : ''}`}>
        <span className={`${muted ? 'text-slate-400' : 'text-primary-500'} font-bold select-none`}>•</span>
        <span className="flex-1">{para.slice(2)}</span>
      </div>
    )
  }
  return (
    <p
      key={key}
      className={`break-words ${muted ? 'text-slate-400 dark:text-slate-500 text-[0.88em] leading-relaxed' : ''}`}
    >
      {para}
    </p>
  )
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
  aiSettings,
  aiConfigured,
  onOpenAiSettings,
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

  // AI Translation state
  const [viewMode, setViewMode] = useState<ViewMode>('original')
  const [translatedParagraphs, setTranslatedParagraphs] = useState<string[] | null>(null)
  const [translating, setTranslating] = useState(false)
  const [translateProgress, setTranslateProgress] = useState<{ done: number; total: number } | null>(null)
  const [translateError, setTranslateError] = useState<string | null>(null)

  const translateAbortRef = useRef<AbortController | null>(null)
  const autoTriggeredKeyRef = useRef<string | null>(null)

  const displayTitle = item
    ? item.title_zh || item.title_en || item.title_bilingual || item.title
    : ''

  const bodyParagraphs = useMemo(() => {
    if (!item || !article || article.paragraphs.length === 0) return []
    return article.paragraphs.filter((para, idx) => {
      if (idx !== 0 || !para.startsWith('## ')) return true
      const heading = para.slice(3).trim().toLowerCase()
      const titles = [displayTitle, item.title, item.title_en, article.title]
        .filter(Boolean)
        .map((t) => String(t).trim().toLowerCase())
      return !titles.includes(heading)
    })
  }, [item, article, displayTitle])

  const isEnglishArticle = useMemo(() => isMostlyEnglishText(bodyParagraphs), [bodyParagraphs])

  const cacheKey = item ? `${item.id}::${aiSettings.model}::${bodyParagraphs.length}` : ''

  useEffect(() => {
    setImageHidden(false)
  }, [item?.id, article?.lead_image])

  // Reset or restore cached AI translation when switching articles
  useEffect(() => {
    if (translateAbortRef.current) {
      translateAbortRef.current.abort()
      translateAbortRef.current = null
    }
    setTranslating(false)
    setTranslateProgress(null)
    setTranslateError(null)

    if (!item || !cacheKey) {
      setTranslatedParagraphs(null)
      setViewMode('original')
      return
    }

    const cached = translationSessionCache.get(cacheKey)
    if (cached && cached.length > 0) {
      setTranslatedParagraphs(cached)
      setViewMode('zh')
    } else {
      setTranslatedParagraphs(null)
      setViewMode('original')
    }
  }, [item?.id, cacheKey])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      translateAbortRef.current?.abort()
    }
  }, [])

  // Escape & body scroll lock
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

  const startAiTranslation = async (forceRefresh = false) => {
    if (!item || bodyParagraphs.length === 0) return

    if (!aiConfigured) {
      onOpenAiSettings()
      return
    }

    if (!forceRefresh) {
      const cached = translationSessionCache.get(cacheKey)
      if (cached && cached.length > 0) {
        setTranslatedParagraphs(cached)
        setViewMode('zh')
        return
      }
    }

    if (translateAbortRef.current) {
      translateAbortRef.current.abort()
    }
    const controller = new AbortController()
    translateAbortRef.current = controller

    setTranslating(true)
    setTranslateError(null)
    setTranslateProgress({ done: 0, total: Math.max(1, Math.ceil(bodyParagraphs.length / 10)) })
    setViewMode('zh')

    try {
      const result = await translateParagraphsWithAi(
        bodyParagraphs,
        aiSettings,
        (prog) => {
          if (controller.signal.aborted) return
          setTranslateProgress({ done: prog.completedBatches, total: prog.totalBatches })
          setTranslatedParagraphs(prog.translatedParagraphs)
        },
        controller.signal
      )
      if (controller.signal.aborted) return
      translationSessionCache.set(cacheKey, result)
      setTranslatedParagraphs(result)
      setTranslateProgress(null)
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return
      setTranslateError(err instanceof Error ? err.message : 'AI 翻译失败，请检查接口配置')
      if (!translatedParagraphs || translatedParagraphs.length === 0) {
        setViewMode('original')
      }
    } finally {
      if (!controller.signal.aborted) {
        setTranslating(false)
      }
    }
  }

  const stopAiTranslation = () => {
    translateAbortRef.current?.abort()
    setTranslating(false)
    setTranslateProgress(null)
  }

  // Optional auto-translate for English articles
  useEffect(() => {
    if (
      !item ||
      loading ||
      !aiConfigured ||
      !aiSettings.autoTranslateEnglish ||
      !isEnglishArticle ||
      bodyParagraphs.length === 0 ||
      translating
    ) {
      return
    }
    if (translationSessionCache.has(cacheKey)) return
    if (autoTriggeredKeyRef.current === cacheKey) return

    autoTriggeredKeyRef.current = cacheKey
    void startAiTranslation(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id, loading, aiConfigured, aiSettings.autoTranslateEnglish, isEnglishArticle, cacheKey])

  const handleFontSizeChange = (size: FontSize) => {
    setFontSize(size)
    try {
      localStorage.setItem(FONT_SIZE_KEY, size)
    } catch {
      // ignore
    }
  }

  if (!item) return null

  const showOriginalSubTitle =
    item.title_en && item.title_zh && item.title_en.trim() !== item.title_zh.trim()
  const originBadge = getOriginBadge(article?.origin)
  const readMinutes = article?.word_count ? Math.max(1, Math.round(article.word_count / 320)) : null
  const hasTranslation = Boolean(translatedParagraphs && translatedParagraphs.length > 0)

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
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate max-w-[120px] sm:max-w-[180px]">
              {item.source}
            </span>
            {originBadge && (
              <span
                className={`hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium flex-shrink-0 ${originBadge.className}`}
              >
                <Sparkles className="w-3 h-3" />
                {originBadge.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
            {/* Font size selector */}
            <div className="hidden sm:flex items-center bg-slate-100 dark:bg-slate-800 rounded-lg p-0.5 mr-0.5">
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

            {/* AI Translate Action Button */}
            {bodyParagraphs.length > 0 && (
              translating ? (
                <button
                  onClick={stopAiTranslation}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-700/60 hover:bg-amber-100 transition-colors"
                  title="点击停止 AI 翻译"
                >
                  <StopCircle className="w-3.5 h-3.5" />
                  <span>
                    {translateProgress
                      ? `翻译 ${translateProgress.done}/${translateProgress.total}`
                      : '停止'}
                  </span>
                </button>
              ) : (
                <button
                  onClick={() => void startAiTranslation(hasTranslation)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                    isEnglishArticle && !hasTranslation
                      ? 'bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-700 hover:bg-indigo-100 dark:hover:bg-indigo-900/50'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-primary-300 dark:hover:border-primary-600'
                  }`}
                  title={
                    aiConfigured
                      ? hasTranslation
                        ? '使用 AI 重新翻译全文'
                        : `使用 ${aiSettings.model} 翻译正文`
                      : '先配置 DeepSeek / AI 翻译接口'
                  }
                >
                  <Languages className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                  <span>{hasTranslation ? '重译' : 'AI 翻译'}</span>
                </button>
              )
            )}

            {/* Quick AI Settings button */}
            <button
              onClick={onOpenAiSettings}
              className="relative p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              title={aiConfigured ? `AI 接口已配置 (${aiSettings.model})` : '配置 AI 翻译接口'}
            >
              <Settings className="w-4 h-4" />
              {aiConfigured && (
                <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-emerald-500" />
              )}
            </button>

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

          {/* AI Translation Prompt / View Switcher Bar */}
          {bodyParagraphs.length > 0 && (isEnglishArticle || hasTranslation || translating || translateError) && (
            <div className="mb-5 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <Languages className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                {translating ? (
                  <span className="inline-flex items-center gap-1.5 text-indigo-600 dark:text-indigo-400 font-medium">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    正在使用 {aiSettings.model} 分段翻译
                    {translateProgress
                      ? `（已完成 ${translateProgress.done}/${translateProgress.total} 批）`
                      : '...'}
                  </span>
                ) : hasTranslation ? (
                  <span>
                    已由 <strong className="font-semibold text-slate-800 dark:text-slate-100">{aiSettings.model}</strong> 翻译为中文
                  </span>
                ) : aiConfigured ? (
                  <span>检测到英文正文，可使用 <strong>{aiSettings.model}</strong> 一键翻译</span>
                ) : (
                  <span>检测到英文正文，配置 DeepSeek / AI API 后可一键全文翻译</span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {hasTranslation ? (
                  <div className="inline-flex items-center bg-white dark:bg-slate-900 rounded-lg p-0.5 border border-slate-200 dark:border-slate-700">
                    {(
                      [
                        ['zh', '中文译文'],
                        ['bilingual', '中英对照'],
                        ['original', '原文'],
                      ] as [ViewMode, string][]
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        onClick={() => setViewMode(mode)}
                        className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                          viewMode === mode
                            ? 'bg-primary-500 text-white font-medium shadow-sm'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                ) : (
                  !translating && (
                    <button
                      onClick={() => void startAiTranslation(false)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{aiConfigured ? '一键 AI 翻译' : '去配置 AI 接口'}</span>
                    </button>
                  )
                )}
              </div>
            </div>
          )}

          {/* AI Translate Error Banner */}
          {translateError && (
            <div className="mb-5 flex items-start justify-between gap-3 p-3.5 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/60 text-xs text-red-700 dark:text-red-300">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                <span className="leading-relaxed">{translateError}</span>
              </div>
              <button
                onClick={onOpenAiSettings}
                className="px-2.5 py-1 rounded-md bg-white dark:bg-slate-800 border border-red-200 dark:border-red-700 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40 flex-shrink-0 font-medium"
              >
                检查配置
              </button>
            </div>
          )}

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
          {loading && bodyParagraphs.length === 0 && (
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
          {loading && bodyParagraphs.length > 0 && (
            <div className="mb-4 flex items-center gap-2 px-3 py-2 rounded-lg bg-primary-50 dark:bg-primary-900/20 text-xs text-primary-700 dark:text-primary-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin flex-shrink-0" />
              <span>已展示缓存摘要，正在尝试实时加载完整正文...</span>
            </div>
          )}

          {/* Rendered Article Body */}
          {bodyParagraphs.length > 0 && (
            <article className={`space-y-4 text-slate-700 dark:text-slate-200 ${FONT_SIZE_CLASSES[fontSize]}`}>
              {bodyParagraphs.map((origPara, idx) => {
                const zhPara = translatedParagraphs?.[idx]

                if (viewMode === 'bilingual' && zhPara) {
                  return (
                    <div
                      key={idx}
                      className="space-y-1.5 pb-3 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                    >
                      {renderFormattedBlock(origPara, `en-${idx}`, true)}
                      {renderFormattedBlock(zhPara, `zh-${idx}`, false)}
                    </div>
                  )
                }

                if (viewMode === 'zh') {
                  if (zhPara) {
                    return renderFormattedBlock(zhPara, `zh-${idx}`, false)
                  }
                  // Still translating remaining paragraphs — show original slightly dimmed
                  return renderFormattedBlock(origPara, `pending-${idx}`, translating)
                }

                return renderFormattedBlock(origPara, `orig-${idx}`, false)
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
                      {bodyParagraphs.length > 0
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
