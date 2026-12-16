import { useState, useEffect } from 'react'
import {
  X,
  Sparkles,
  Eye,
  EyeOff,
  CheckCircle2,
  XCircle,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Zap,
} from 'lucide-react'
import {
  AI_PROVIDER_PRESETS,
  type AiSettings,
  type AiProviderPreset,
} from '../hooks/useAiSettings'
import { testAiConnection } from '../utils/aiTranslate'

interface AiSettingsModalProps {
  isOpen: boolean
  onClose: () => void
  settings: AiSettings
  onSave: (next: Partial<AiSettings>) => void
  onReset: () => void
}

export function AiSettingsModal({
  isOpen,
  onClose,
  settings,
  onSave,
  onReset,
}: AiSettingsModalProps) {
  const [draft, setDraft] = useState<AiSettings>(settings)
  const [showKey, setShowKey] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)
  const [savedNotice, setSavedNotice] = useState(false)

  useEffect(() => {
    if (isOpen) {
      setDraft(settings)
      setTestResult(null)
      setSavedNotice(false)
    }
  }, [isOpen, settings])

  useEffect(() => {
    if (!isOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isOpen, onClose])

  if (!isOpen) return null

  const activePreset: AiProviderPreset =
    AI_PROVIDER_PRESETS.find((p) => p.id === draft.providerId) || AI_PROVIDER_PRESETS[0]

  const handleSelectPreset = (preset: AiProviderPreset) => {
    setTestResult(null)
    setDraft((prev) => ({
      ...prev,
      providerId: preset.id,
      baseUrl: preset.id === 'custom' ? prev.baseUrl : preset.baseUrl,
      model: preset.id === 'custom' ? prev.model : preset.defaultModel,
    }))
  }

  const handleTest = async () => {
    if (!draft.apiKey.trim() || !draft.baseUrl.trim() || !draft.model.trim()) {
      setTestResult({ ok: false, message: '请先完整填写接口地址、API Key 和模型名称' })
      return
    }
    setTesting(true)
    setTestResult(null)
    const res = await testAiConnection(draft)
    setTestResult({ ok: res.ok, message: res.message })
    setTesting(false)
  }

  const handleSave = () => {
    onSave({
      ...draft,
      baseUrl: draft.baseUrl.trim(),
      apiKey: draft.apiKey.trim(),
      model: draft.model.trim(),
    })
    setSavedNotice(true)
    setTimeout(() => {
      setSavedNotice(false)
      onClose()
    }, 500)
  }

  const handleReset = () => {
    onReset()
    setTestResult(null)
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI 翻译接口设置"
    >
      <div
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm animate-fade-in"
        onClick={onClose}
      />

      <div className="relative z-10 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-700">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-primary-500 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-primary-500/20">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                AI 翻译接口设置
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                支持 DeepSeek、OpenAI 及任意 OpenAI 兼容 API
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors"
            title="关闭"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Provider Presets */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
              选择服务商预设
            </label>
            <div className="flex flex-wrap gap-2">
              {AI_PROVIDER_PRESETS.map((preset) => {
                const active = draft.providerId === preset.id
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                      active
                        ? 'bg-primary-500 text-white border-primary-500 shadow-sm'
                        : 'bg-slate-50 dark:bg-slate-900/50 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-primary-300 dark:hover:border-primary-600'
                    }`}
                  >
                    {preset.name}
                  </button>
                )
              })}
            </div>
            {activePreset.hint && (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                {activePreset.hint}
              </p>
            )}
          </div>

          {/* Base URL */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              接口地址（Base URL）
            </label>
            <input
              type="url"
              value={draft.baseUrl}
              onChange={(e) => setDraft((prev) => ({ ...prev, baseUrl: e.target.value }))}
              placeholder="https://api.deepseek.com/v1"
              className="input text-sm"
            />
            <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
              自动补全 <code>/chat/completions</code>（也可直接填完整路径）
            </p>
          </div>

          {/* API Key */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              API Key
            </label>
            <div className="relative">
              <input
                type={showKey ? 'text' : 'password'}
                value={draft.apiKey}
                onChange={(e) => setDraft((prev) => ({ ...prev, apiKey: e.target.value }))}
                placeholder="sk-..."
                autoComplete="off"
                className="input text-sm pr-10"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                title={showKey ? '隐藏 Key' : '显示 Key'}
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Model */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              模型名称（Model）
            </label>
            <input
              type="text"
              value={draft.model}
              onChange={(e) => setDraft((prev) => ({ ...prev, model: e.target.value }))}
              placeholder="deepseek-chat"
              className="input text-sm"
            />
            {activePreset.models.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                <span className="text-[11px] text-slate-400">快捷选择：</span>
                {activePreset.models.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setDraft((prev) => ({ ...prev, model: m }))}
                    className={`px-2 py-0.5 text-[11px] rounded border transition-colors ${
                      draft.model === m
                        ? 'bg-primary-50 dark:bg-primary-900/30 border-primary-300 dark:border-primary-600 text-primary-700 dark:text-primary-300'
                        : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Auto translate switch */}
          <label className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.autoTranslateEnglish}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, autoTranslateEnglish: e.target.checked }))
              }
              className="mt-0.5 rounded border-slate-300 text-primary-600 focus:ring-primary-500"
            />
            <div className="text-xs">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                打开英文文章时自动调用 AI 翻译
              </div>
              <p className="text-slate-500 dark:text-slate-400 mt-0.5">
                开启后，检测到正文以英文为主时将自动触发翻译；关闭时可在阅读抽屉中手动点击「AI 翻译」。
              </p>
            </div>
          </label>

          {/* Optional Custom Prompt */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              自定义翻译风格提示词（可选）
            </label>
            <textarea
              rows={2}
              value={draft.customPrompt}
              onChange={(e) => setDraft((prev) => ({ ...prev, customPrompt: e.target.value }))}
              placeholder="例如：译文尽量简洁口语化，保留所有代码片段和专业英文术语"
              className="input text-xs resize-none"
            />
          </div>

          {/* Test Result Banner */}
          {testResult && (
            <div
              className={`flex items-start gap-2.5 p-3 rounded-xl text-xs border ${
                testResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              )}
              <span className="break-all leading-relaxed">{testResult.message}</span>
            </div>
          )}

          {/* Privacy note */}
          <div className="flex items-start gap-2 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/40 px-3 py-2.5 rounded-lg">
            <ShieldCheck className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
            <span>
              你的 API Key 仅存储在当前浏览器的 <code className="font-mono">localStorage</code> 中，不会写入代码仓库或上传至任何第三方收集服务器。
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-6 py-3.5 border-t border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>重置</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleTest}
              disabled={testing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors disabled:opacity-50"
            >
              {testing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5 text-amber-500" />
              )}
              <span>{testing ? '测试中...' : '测试连接'}</span>
            </button>

            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-primary-500 hover:bg-primary-600 text-white shadow-sm transition-colors"
            >
              {savedNotice ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>已保存</span>
                </>
              ) : (
                <span>保存设置</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
