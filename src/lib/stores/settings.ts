import type { PicturePreferences } from '$lib/bigpicture/preferences'
import { preferenceDefaults, themes } from './preferenceDefaults'
import { browser } from '$app/env'
import { get, writable } from 'svelte/store'
import { defaultInsightsPrompt } from '$lib/ai/prompts'
import { defaultNotesTemplates, type NotesTemplate } from '$lib/notes/templates'

export type ThemeOption = (typeof themes)[number]
type Synced = ReturnType<typeof preferenceDefaults> & { timer: PicturePreferences }
type SettingsState = Synced & { openAiKey: string }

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

const defaultState = (): SettingsState => ({ ...preferenceDefaults(), openAiKey: '' })

const loadSettings = (): SettingsState => {
  if (!browser) return defaultState()
  try {
    const storedTheme = window.localStorage.getItem(themeKey)
    const theme = themes.find((value) => value === storedTheme) ?? defaultTheme()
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

const shared = ({ openAiKey, ...rest }: SettingsState): Synced => rest
export const preferenceConflict = writable<{ fields: string[]; choose: (device: boolean) => void } | null>(
  null
)

function reconcile(base: Synced, device: Synced, account: Synced, keepDevice = true) {
  const fields: string[] = []
  const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  function merge(old: any, local: any, remote: any, path: string): any {
    if (equal(local, old)) return remote
    if (equal(remote, old) || equal(local, remote)) return local
    if (old && typeof old === 'object' && !Array.isArray(old)) {
      const keys = new Set([...Object.keys(old), ...Object.keys(local), ...Object.keys(remote)])
      return Object.fromEntries(
        [...keys].map((k) => [k, merge(old[k], local[k], remote[k], path ? path + '.' + k : k)])
      )
    }
    fields.push(path)
    return keepDevice ? local : remote
  }
  return { merged: merge(base, device, account, '') as Synced, fields }
}

// Client-only pages load the root layout's session in parallel with JS imports.
// Wait for the layout to mount before any request that can issue a guest cookie.
export function startSettingsSync(userId: string) {
  const key = 'kb-preferences/' + userId
  let base = shared(defaultState())
  let etag: string | null = null
  let applying = false,
    reading = false,
    conflict = false
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    const previous = localStorage.getItem('kb-preferences-owner')
    if (saved?.base) base = saved.base
    if (previous && previous !== userId)
      settings.update((s) => ({ ...defaultState(), ...saved?.device, openAiKey: s.openAiKey }))
    localStorage.setItem('kb-preferences-owner', userId)
  } catch {
    /* local-only storage may be disabled */
  }
  function remember() {
    try {
      localStorage.setItem(key, JSON.stringify({ base, device: shared(get(settings)) }))
    } catch {
      /* optional cache */
    }
  }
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

  function apply(remote: Synced) {
    applying = true
    settings.update((s) => ({ ...remote, openAiKey: s.openAiKey }))
    applying = false
    remember()
  }

  async function refresh() {
    if (saving || reading || conflict || controller.signal.aborted) return
    if (initialized && (document.querySelector('.timer-panel.in-session') || get(settingsModalOpen))) return
    reading = true
    try {
      const response = await fetch('/api/settings', { signal: controller.signal, cache: 'no-store' })
      const data = response.ok ? await response.json() : null
      if (!data || (data.userId && data.userId !== userId) || controller.signal.aborted) return
      // Older servers can return an empty object for a new account. A successful
      // empty read still allows the first save. A failed read must stay pending.
      if (!data.settings) {
        initialized = true
        return
      }
      const remote = shared({ ...defaultState(), ...data.settings })
      const prior = base
      const local = shared(get(settings))
      const { merged, fields } = reconcile(prior, local, remote)
      initialized = true
      etag = response.headers.get('etag')
      if (fields.length && data.saved !== false) {
        conflict = true
        preferenceConflict.set({
          fields,
          choose(device) {
            const choice = reconcile(prior, shared(get(settings)), remote, device).merged
            conflict = false
            preferenceConflict.set(null)
            base = remote
            apply(choice)
            pending = get(settings)
            void flush()
          }
        })
        return
      }
      base = remote
      apply(merged)
      if (pending) pending = get(settings)
    } catch {
      /* keep local changes for the next focus */
    } finally {
      reading = false
      if (!conflict && pending) void flush()
    }
  }

  // Serialize saves and reconcile with the newest account version after a competing write.
  async function flush() {
    if (!initialized || saving || reading || conflict || !pending || controller.signal.aborted) return
    saving = true
    let stale = false
    try {
      while (pending && !controller.signal.aborted) {
        const payload = shared(pending)
        pending = undefined
        const res = await fetch('/api/settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...(etag ? { 'If-Match': etag } : {}) },
          body: JSON.stringify({ settings: payload, userId }),
          signal: controller.signal
        })
        if (!res.ok) {
          pending = get(settings)
          stale = res.status === 412
          break
        }
        base = payload
        etag = res.headers.get('etag')
        remember()
      }
    } catch {
      pending = get(settings)
    } finally {
      saving = false
      if (stale) {
        initialized = false
        void refresh()
      }
    }
  }
  let first = true
  const unsubscribe = settings.subscribe((value) => {
    persistLocal(value)
    if (first) {
      first = false
      return
    }
    if (applying) return
    pending = value
    remember()
    if (initialized) void flush()
    else void refresh()
  })
  window.addEventListener('focus', refresh)
  void refresh()
  return () => {
    controller.abort()
    unsubscribe()
    window.removeEventListener('focus', refresh)
    preferenceConflict.set(null)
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
