import type { PicturePreferences } from '$lib/bigpicture/preferences'
import { defaultCounter } from '$lib/counter/exercises/settings'
import { browser } from '$app/env'
import { writable } from 'svelte/store'
import { defaultInsightsPrompt } from '$lib/ai/prompts'
import { defaultNotesTemplates, type NotesTemplate } from '$lib/notes/templates'

export type ThemeOption = 'dark' | 'light' | 'vibrant' | 'neon' | 'midnight' | 'sand'

interface SettingsState {
  theme: ThemeOption
  openAiKey: string
  aiInsightsPrompt: string
  editor: {
    vimMode: boolean
    notesTemplates: NotesTemplate[]
  }
  timer: PicturePreferences & {
    ttsEnabled: boolean
    enableMetronome: boolean
    notificationsEnabled: boolean
    audioEnabled: boolean
    openAiVoice: string
    autoOpenSummaryOnComplete: boolean
    skipDelaySeconds: number
    enableOverlayBigPictureFullscreen: boolean
  }
  counter: typeof defaultCounter
}

const themeKey = 'gs_ai_timer_theme'
const apiKeyKey = 'gs_ai_timer_openai_key'
const aiInsightsKey = 'gs_ai_timer_ai_insights_prompt'
const editorKey = 'gs_ai_timer_settings_editor'
const timerKey = 'gs_ai_timer_settings_timer'
const counterKey = 'gs_ai_timer_settings_counter'

const defaultTheme = (): ThemeOption => {
  if (!browser) return 'dark'
  try {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      return 'light'
    }
  } catch {
    // ignore
  }
  return 'dark'
}

const defaultState = (): SettingsState => ({
  theme: 'dark',
  openAiKey: '',
  aiInsightsPrompt: defaultInsightsPrompt,
  editor: { vimMode: false, notesTemplates: defaultNotesTemplates() },
  timer: { ttsEnabled: false, enableMetronome: false, notificationsEnabled: false, audioEnabled: true, openAiVoice: 'alloy', autoOpenSummaryOnComplete: true, skipDelaySeconds: 0, enableOverlayBigPictureFullscreen: false },
  counter: { ...defaultCounter }
})

const loadSettings = (): SettingsState => {
  if (!browser) return defaultState()
  try {
    const storedTheme = window.localStorage.getItem(themeKey)
    const theme =
      storedTheme === 'light' ||
      storedTheme === 'dark' ||
      storedTheme === 'vibrant' ||
      storedTheme === 'neon' ||
      storedTheme === 'midnight' ||
      storedTheme === 'sand'
        ? storedTheme
        : defaultTheme()
    const openAiKey = window.localStorage.getItem(apiKeyKey) ?? ''
    const aiInsightsPrompt =
      window.localStorage.getItem(aiInsightsKey) ??
      // backward compat with prior key, if present
      window.localStorage.getItem('gs_ai_timer_ai_prompt') ??
      defaultInsightsPrompt
    const editorRaw = window.localStorage.getItem(editorKey)
    const timerRaw = window.localStorage.getItem(timerKey)
    const counterRaw = window.localStorage.getItem(counterKey)
    const editor = editorRaw
      ? { ...defaultState().editor, ...JSON.parse(editorRaw) }
      : { ...defaultState().editor }
    // Migration from older per-modal vim toggle (History notes)
    if (!editorRaw) {
      const legacyVim = window.localStorage.getItem('kb_notes_vim')
      if (legacyVim === '1') editor.vimMode = true
      if (legacyVim === '0') editor.vimMode = false
    }
    if (!Array.isArray(editor.notesTemplates) || !editor.notesTemplates.length) {
      editor.notesTemplates = defaultNotesTemplates()
    } else {
      editor.notesTemplates = editor.notesTemplates
        .filter((t: any) => t && typeof t === 'object')
        .map((t: any) => ({
          id: String(t.id ?? '').trim(),
          label: String(t.label ?? '').trim(),
          body: String(t.body ?? '')
        }))
        .filter((t: NotesTemplate) => t.id && t.label)
      if (!editor.notesTemplates.length) editor.notesTemplates = defaultNotesTemplates()
    }
    const timer = timerRaw
      ? { ...defaultState().timer, ...JSON.parse(timerRaw) }
      : { ...defaultState().timer }
    if (!timerRaw) {
      const voice = window.localStorage.getItem('gs_ai_timer_openai_voice')
      const metronome = window.localStorage.getItem('gs_ai_timer_metronome_enabled')
      if (voice) timer.openAiVoice = voice
      if (metronome !== null) timer.enableMetronome = metronome === 'true'
    }
    const counter = counterRaw
      ? { ...defaultState().counter, ...JSON.parse(counterRaw) }
      : { ...defaultState().counter }
    return { theme, openAiKey, aiInsightsPrompt, editor, timer, counter }
  } catch {
    return defaultState()
  }
}

export const settings = writable<SettingsState>(loadSettings())

// Client-only pages load the root layout's session in parallel with JS imports.
// Wait for the layout to mount before any request that can issue a guest cookie.
export function startSettingsSync() {
  let initialized = false
  let saving = false
  let pending: SettingsState | undefined
  const controller = new AbortController()

  const persistLocal = (value: SettingsState) => {
    document.documentElement.dataset.theme = value.theme
    try {
      window.localStorage.setItem(themeKey, value.theme)
      if (value.openAiKey) {
        window.localStorage.setItem(apiKeyKey, value.openAiKey)
      } else {
        window.localStorage.removeItem(apiKeyKey)
      }
      if (value.aiInsightsPrompt) {
        window.localStorage.setItem(aiInsightsKey, value.aiInsightsPrompt)
      } else {
        window.localStorage.removeItem(aiInsightsKey)
      }
      window.localStorage.setItem(editorKey, JSON.stringify(value.editor))
      window.localStorage.setItem(timerKey, JSON.stringify(value.timer))
      window.localStorage.setItem(counterKey, JSON.stringify(value.counter))
    } catch (err) {
      console.warn('Failed to persist settings', err)
    }
  }

  // Keep the latest choice when layouts are saved in quick succession.
  const flush = async () => {
    if (saving || !pending || controller.signal.aborted) return
    saving = true
    try {
      while (pending && !controller.signal.aborted) {
        const payload = { ...pending, openAiKey: undefined }
        pending = undefined
        await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ settings: payload })
        }).catch((err) => console.warn('Failed to persist settings to API', err))
      }
    } finally {
      saving = false
    }
  }

  const unsubscribe = settings.subscribe((value) => {
    persistLocal(value)
    if (!initialized) return
    pending = value
    void flush()
  })

  // Load server settings and merge (keeping local API key)
  fetch('/api/settings', { signal: controller.signal })
    .then((res) => res.ok ? res.json() : null)
    .then((data) => {
      if (data?.settings) {
        settings.update((current) => {
          const server = data.settings ?? {}
          return {
            ...server,
            ...current,
            editor: { ...(server.editor ?? {}), ...(current.editor ?? {}) },
            timer: { ...(server.timer ?? {}), ...(current.timer ?? {}) },
            counter: { ...(server.counter ?? {}), ...(current.counter ?? {}) },
            openAiKey: current.openAiKey // keep local only
          }
        })
      }
    })
    .catch(() => {})
    .finally(() => {
      initialized = true
    })

  return () => {
    controller.abort()
    unsubscribe()
  }
}

export const setSettings = (patch: Partial<SettingsState>) =>
  settings.update((current) => ({ ...current, ...patch }))

export const setTimerSettings = (patch: Partial<SettingsState['timer']>) =>
  settings.update((current) => ({ ...current, timer: { ...current.timer, ...patch } }))

export const setCounterSettings = (patch: Partial<SettingsState['counter']>) =>
  settings.update((current) => ({ ...current, counter: { ...current.counter, ...patch } }))

export const setEditorSettings = (patch: Partial<SettingsState['editor']>) =>
  settings.update((current) => ({ ...current, editor: { ...current.editor, ...patch } }))

export const settingsModalOpen = writable(false)
export const requestedSettingsSection = writable<string | null>(null)
export const openSettingsModal = () => {
  requestedSettingsSection.set(null)
  settingsModalOpen.set(true)
}
export const openPictureSettings = () => {
  requestedSettingsSection.set('picture')
  settingsModalOpen.set(true)
}
export const closeSettingsModal = () => settingsModalOpen.set(false)

export const restoreDefaultSettings = () => settings.set(defaultState())
