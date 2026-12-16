import { useState, useEffect, useCallback } from 'react'

export interface AiProviderPreset {
  id: string
  name: string
  baseUrl: string
  defaultModel: string
  models: string[]
  hint: string
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    hint: '性价比极高，中文技术翻译流畅自然',
  },
  {
    id: 'openai',
    name: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    models: ['gpt-4o-mini', 'gpt-4.1-mini', 'gpt-4o'],
    hint: '官方 OpenAI 接口',
  },
  {
    id: 'siliconflow',
    name: '硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    models: ['Qwen/Qwen2.5-7B-Instruct', 'deepseek-ai/DeepSeek-V3', 'THUDM/glm-4-9b-chat'],
    hint: '国内直连稳定，支持多种免费/低价开源模型',
  },
  {
    id: 'zhipu',
    name: '智谱 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4-flash',
    models: ['glm-4-flash', 'glm-4-air', 'glm-4-plus'],
    hint: '国内直连，glm-4-flash 响应快成本低',
  },
  {
    id: 'qwen',
    name: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    models: ['qwen-turbo', 'qwen-plus', 'qwen-max'],
    hint: '阿里云百炼 OpenAI 兼容模式',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    models: ['openai/gpt-4o-mini', 'deepseek/deepseek-chat', 'google/gemini-2.0-flash-001'],
    hint: '聚合海外主流模型，支持浏览器直连',
  },
  {
    id: 'custom',
    name: '自定义兼容接口',
    baseUrl: '',
    defaultModel: '',
    models: [],
    hint: '任意兼容 OpenAI /chat/completions 协议的中转或自建服务',
  },
]

export interface AiSettings {
  providerId: string
  baseUrl: string
  apiKey: string
  model: string
  autoTranslateEnglish: boolean
  customPrompt: string
}

const STORAGE_KEY = 'ai-news-ai-settings'

export const DEFAULT_AI_SETTINGS: AiSettings = {
  providerId: 'deepseek',
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  autoTranslateEnglish: false,
  customPrompt: '',
}

function loadSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_AI_SETTINGS
    const parsed = JSON.parse(raw)
    return {
      ...DEFAULT_AI_SETTINGS,
      ...parsed,
    }
  } catch {
    return DEFAULT_AI_SETTINGS
  }
}

export function useAiSettings() {
  const [settings, setSettings] = useState<AiSettings>(() => loadSettings())

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    } catch {
      console.warn('Failed to persist AI settings')
    }
  }, [settings])

  const updateSettings = useCallback((next: Partial<AiSettings>) => {
    setSettings((prev) => ({ ...prev, ...next }))
  }, [])

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_AI_SETTINGS)
  }, [])

  const isConfigured = Boolean(
    settings.apiKey.trim() && settings.baseUrl.trim() && settings.model.trim()
  )

  return {
    settings,
    updateSettings,
    resetSettings,
    isConfigured,
  }
}
