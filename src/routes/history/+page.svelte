<script lang="ts">
  import SessionBlocks from '$lib/stats/SessionBlocks.svelte'
  import { sampleHeartRate } from '$lib/hr/samples'
  import { fromAction } from 'svelte/attachments'
  import { workoutTotals } from '$lib/stats/totals'
  import { prepareShareCard, paintShareCard, downloadCard } from '$lib/stats/shareCard'
  import { kgLabel } from '$lib/timer/lib/workoutLoads'
  import ActionMenu from '$lib/components/ActionMenu.svelte'
  import LiftFeedback from '$lib/stats/LiftFeedback.svelte'
  import { reviewedEntry } from '$lib/stats/liftFeedback'
  import HistorySetEditor, { type CompletedSet } from '$lib/stats/HistorySetEditor.svelte'
  import { formatDateTime } from '$lib/format/date'
  import { onDestroy, onMount, tick } from 'svelte'
  import YAML from 'yaml'
  import { createDetailCache } from '$lib/hr/detailCache'
  import { buildTimeline } from '$lib/timer/lib/timeline'
  import { browser } from '$app/env'
  import { buildWorkoutSummary } from '$lib/stats/workoutSummary'
  import { rankSimilarWorkouts } from '$lib/stats/workoutSimilarity'
  import { buildAiPayloadBatch } from '$lib/stats/aiPayload'
  import { settings, openSettingsModal } from '$lib/stores/settings'
  import { pushToast } from '$lib/stores/toasts'
	  import { getInsightsPrompt, defaultInsightsPrompt } from '$lib/ai/prompts'
	  import { modal } from '$lib/actions/modal'
	  import { normalizeHrSamples } from '$lib/hr/manualIntervals'
	  import { renderMarkdownToHtml } from '$lib/markdown/render'

  type CompletedWorkout = {
    id: string
    etag?: string
    workout_id?: string | null
    has_wod?: boolean
    title?: string
    started_at?: number | null
    finished_at?: number | null
    duration_s?: number | null
    created_at?: number
    notes?: string | null
    rpe?: number | null
    tags?: string[]
    sets: CompletedSet[]
    hr?: { attached: boolean; summary: { avgHr: number | null; maxHr: number | null } | null }
  }

  type CompareTotals = {
    totalReps: number
    totalWorkSeconds: number
    totalSets: number
    tonnage: number
    avgWeight: number | null
  }

  type CompareSuggestion = {
    workout: CompletedWorkout
    score: number
    reasons: string[]
    totals: CompareTotals
  }
  type ExerciseRollup = {
    label: string
    key: string
    totalReps: number
    totalWorkSeconds: number
    tonnage: number
  }
  type ExerciseDiff = {
    label: string
    source: ExerciseRollup
    target: ExerciseRollup
    deltaReps: number
    deltaWorkSeconds: number
    deltaTonnage: number
  }

  let items: CompletedWorkout[] = $state.raw([])
  let loading = $state(false)
  let error = $state('')
  let editingId: string | null = $state(null)
  let editSaving = $state(false)
  let editSaveError = $state('')
  let editSets: CompletedSet[] = $state([])
  let editTitle = $state('')
  let editStartedAt = $state('')
  let editFinishedAt = $state('')
  let editDurationMinutes: number | null = $state(null)
  let editNotes = $state('')
	  let editRpe: number | null = $state(null)
	  let editTags: string[] = $state([])
	  let newTagInput = $state('')
		  let notesModalOpen = $state(false)
		  let notesModalTitle = $state('')
		  let notesModalSubtitle = $state('')
		  let notesModalStatsMarkdown = $state('')
		  let notesModalWorkoutId: string | null = $state(null)
		  let notesModalValue = $state('')
		  let notesModalLastSavedValue = $state('')
		  let notesModalSaving = $state(false)
		  let notesModalSaveStatus = $state('')
		  let notesModalSaveError = $state('')
		  let confirmDeleteSetIdx: number | null = $state(null)
		  let searchTerm = $state('')
		  let dateFilter: 'all' | '7' | '30' = $state('all')
  let visibleItems: CompletedWorkout[] = $derived.by(() => {
      const tokens = normalize(searchTerm).split(/\s+/).filter(Boolean)
      const tags = selectedTags.map(normalize)
      const cutoff = dateFilter === 'all' ? 0 : Date.now() - Number(dateFilter) * 86400000
      const list = items.filter((item) => {
        if (item.id === editingId) return true
        const ts = item.started_at ?? item.created_at
        if (cutoff && ts && ts < cutoff) return false
        if (filterHasHr && !hrAttached[item.id] && !hrSummary[item.id]) return false
        const entry = indexed(item)
        return tags.every(tag => entry.tags.has(tag)) && tokens.every(token => entry.search.includes(token))
      })
      const keyTs = (it: CompletedWorkout) => it.started_at ?? it.created_at ?? 0
      const keyDuration = (it: CompletedWorkout) => Number(it.duration_s) || 0
      const keyHr = (it: CompletedWorkout) => hrSummary[it.id]?.avgHr ?? -Infinity
      const keyRpe = (it: CompletedWorkout) => Number(it.rpe) || -Infinity
      list.sort((a, b) => {
        if (sortBy === 'durationDesc') return keyDuration(b) - keyDuration(a)
        if (sortBy === 'durationAsc') return keyDuration(a) - keyDuration(b)
        if (sortBy === 'hrDesc') return keyHr(b) - keyHr(a)
        if (sortBy === 'rpeDesc') return keyRpe(b) - keyRpe(a)
        if (sortBy === 'dateAsc') return keyTs(a) - keyTs(b)
        return keyTs(b) - keyTs(a)
      })
      return list
    })
  let selectedTags: string[] = $state([])
  let filtersOpen = $state(false)
  const clearFilters = () => { searchTerm = ''; dateFilter = 'all'; filterHasHr = false; selectedTags = [] }
  let availableTags: string[] = $derived(Array.from(
      new Set(
        items
          .flatMap((i) => i.tags ?? [])
          .filter((t) => typeof t === 'string')
          .map((t) => t.trim())
          .filter(Boolean)
      )
    ).slice(0, 30))
  let templates: { id: string; name: string; description?: string; yaml_source?: string; plan_json?: any }[] = $state([])
  let templateModalOpen = $state(false)
  let confirmDeleteId: string | null = $state(null)
  let viewMode: 'list' | 'calendar' = $state('list')
  let calendarMonth = $state(new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime())
  let selectedDateKey = $state('')
  let mobileWeekStart = $state(new Date().getTime())
  let dayDetailEl: HTMLElement | null = $state(null)
  let lastScrolledDay: string | null = $state(null)
  let hoverWorkout: CompletedWorkout | null = $state(null)
  let hoverSummary: ReturnType<typeof buildWorkoutSummary>['blocks'] = $state([])
  let hoverTotals: CompareTotals | null = $state(null)
  let hoverAlignX: 'left' | 'right' = $state('right')
  let hoverAlignY: 'above' | 'below' = $state('below')
  let hoverLeft = $state(8)
  let hoverTop = $state(8)
  let calendarShellEl: HTMLElement | null = $state(null)
  let shareItem: CompletedWorkout | null = $state(null)
  let shareCanvas = $state<HTMLCanvasElement>()!
  let shareCard = $state.raw<ReturnType<typeof prepareShareCard>>()!
  let shareRendering = $state(false)
  let shareSaving = $state(false)
  let shareError = $state('')
  let shareShowReps = $state(true)
  let shareShowWork = $state(true)
  let shareShowSets = $state(true)
  let shareShowDividers = $state(true)
  let shareShowTagPills = $state(true)
  let shareShowNoise = $state(true)
  let shareColorCodeRests = $state(true)
  let shareShowBadge = $state(true)
  let shareShowHrBlock = $state(true)
  let shareHighlightEnabled = $state(false)
  let shareHighlights: Set<number> = $state(new Set())
  let shareRenderMode: 'detailed' | 'summary' = $state('detailed')
  let compareModalOpen = $state(false)
  let compareSource: CompletedWorkout | null = $state(null)
  let compareTarget: CompletedWorkout | null = $state(null)
  let compareSourceTotals: CompareTotals | null = $state(null)
  let compareTargetTotals: CompareTotals | null = $state(null)
  let compareSuggestions: CompareSuggestion[] = $state([])
  let compareLoading = $state(false)
  let compareError = $state('')
  let compareSearch = $state('')
  let compareManualOptions: CompletedWorkout[] = $derived.by(() => {
      if (!compareSource) return []
      const srcId = compareSource.id
      return items
        .filter((it) => it.id !== srcId)
        .filter((it) => indexed(it).compare.includes(normalize(compareSearch)))
        .slice(0, 20)
    })
  let compareExerciseDiffs: { matched: ExerciseDiff[]; onlySource: ExerciseRollup[]; onlyTarget: ExerciseRollup[] } = $derived.by(() => {
      if (!compareSource || !compareTarget) return { matched: [], onlySource: [], onlyTarget: [] }
      return computeExerciseDiffs(compareSource.sets ?? [], compareTarget.sets ?? [])
    })
  let compareHrSharedScale = $state(false)
  let compareResultsEl: HTMLDivElement | null = $state(null)
  let hrAttached: Record<string, boolean> = $state({})
  let hrRemoveTarget: string | null = $state(null)
  let hrRemoveSession: CompletedWorkout | null = $derived(hrRemoveTarget ? items.find((i) => i.id === hrRemoveTarget) ?? null : null)

  let confirmDeleteSession: CompletedWorkout | null = $derived(confirmDeleteId ? items.find((i) => i.id === confirmDeleteId) ?? null : null)
  let hrRemoveError = $state('')
  let hrRemoveStatus = $state('')
  let uploadTargetId: string | null = $state(null)
  let uploadStatus: Record<string, string> = $state({})
  let fileInputEl: HTMLInputElement | null = $state(null)
  let hrDetails: Record<
    string,
    {
      avgHr: number | null
      maxHr: number | null
      startTime?: number | null
      durationSeconds?: number | null
      samples?: { t: number; hr: number }[]
    }
  > = $state({})
  let hrSummary: Record<string, { avgHr: number | null; maxHr: number | null }> = $state({})
  let filterHasHr = $state(false)
  let sortBy: 'dateDesc' | 'dateAsc' | 'durationDesc' | 'durationAsc' | 'hrDesc' | 'rpeDesc' = $state('dateDesc')
  let expanded: Record<string, boolean> = $state({})
  let notesExpanded: Record<string, boolean> = $state({})
  type HrSparkColors = { bg: string; border: string; line: string; avg: string; max: string }
  const defaultSparkColors: HrSparkColors = {
    bg: 'rgba(255,255,255,0.04)',
    border: 'rgba(255,255,255,0.08)',
    line: 'rgba(255,255,255,0.9)',
    avg: 'rgba(255,255,255,0.35)',
    max: 'rgba(255,170,120,0.9)'
  }
  let hrSparkColors: HrSparkColors = $state({ ...defaultSparkColors })
  // Insights use a richer model; workout generation elsewhere stays on its own model.
  const OPENAI_CHAT_MODEL = 'gpt-5.1'
  let openAiKey = $derived($settings.openAiKey ?? '')
  let insightsPrompt = $derived(getInsightsPrompt($settings.aiInsightsPrompt))
  let insightsQuestion = $state('')
  let insightsStatus = $state('')
  let insightsError = $state('')
  let insightsAnswer = $state('')
  let insightsHtml = $state('')
  let insightsLoading = $state(false)
  let insightsModalOpen = $state(false)

  let intervalsModalOpen = $state(false)
  let intervalsItem: CompletedWorkout | null = $state(null)
  let intervalsSamples: { t: number; hr: number }[] = $state([])
  let intervalsStatus = $state('')
  let intervalsError = $state('')

  const toRgba = (color: string, alpha = 1) => {
    const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
    if (color.startsWith('#')) {
      const hex = color.slice(1)
      const full =
        hex.length === 3
          ? hex
              .split('')
              .map((c) => c + c)
              .join('')
          : hex
      const num = parseInt(full, 16)
      const r = (num >> 16) & 255
      const g = (num >> 8) & 255
      const b = num & 255
      return `rgba(${r}, ${g}, ${b}, ${alpha})`
    }
    const m = color.match(/rgba?\(([^)]+)\)/)
    if (m) {
      const parts = m[1].split(',').map((p) => parseFloat(p.trim()))
      const [r, g, b, a = 1] = parts
      return `rgba(${clamp(r)}, ${clamp(g)}, ${clamp(b)}, ${Math.max(0, Math.min(1, a * alpha))})`
    }
    return color
  }

  const parseRgb = (color: string): { r: number; g: number; b: number } | null => {
    if (color.startsWith('#')) {
      const hex = color.slice(1)
      const full = hex.length === 3 ? hex.split('').map((c) => c + c).join('') : hex
      const num = parseInt(full, 16)
      return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 }
    }
    const m = color.match(/rgba?\(([^)]+)\)/)
    if (m) {
      const parts = m[1].split(',').map((p) => parseFloat(p.trim()))
      const [r, g, b] = parts
      return { r, g, b }
    }
    return null
  }

  const luminance = (rgb: { r: number; g: number; b: number } | null) => {
    if (!rgb) return 0
    const toLin = (c: number) => {
      const v = c / 255
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * toLin(rgb.r) + 0.7152 * toLin(rgb.g) + 0.0722 * toLin(rgb.b)
  }

  const getCssColor = (name: string, fallback: string) => {
    if (typeof window === 'undefined') return fallback
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim()
    return v || fallback
  }

  const removeHrFile = async (id: string) => {
    hrRemoveStatus = 'Removing…'
    hrRemoveError = ''
    uploadStatus = { ...uploadStatus, [id]: 'Removing…' }
    try {
      const res = await fetch(`/api/completed-workouts/${id}/hr`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.ok) throw new Error(data?.error ?? 'Failed to remove')
      detailCache.invalidate(id)
      const { [id]: _summary, ...restSummary } = hrSummary
      const { [id]: _details, ...restDetails } = hrDetails
      hrSummary = restSummary
      hrDetails = restDetails
      hrAttached = { ...hrAttached, [id]: false }
      uploadStatus = { ...uploadStatus, [id]: 'Removed' }
      hrRemoveStatus = 'Removed'
      hrRemoveTarget = null
      pushToast('HR file removed.', 'success')
    } catch (err) {
      uploadStatus = { ...uploadStatus, [id]: (err as any)?.message ?? 'Remove failed' }
      hrRemoveStatus = ''
      hrRemoveError = (err as any)?.message ?? 'Remove failed'
      pushToast(hrRemoveError, 'error')
    } finally {
      setTimeout(() => {
        uploadStatus = { ...uploadStatus, [id]: '' }
      }, 2000)
      setTimeout(() => {
        if (hrRemoveStatus === 'Removed') hrRemoveStatus = ''
      }, 2000)
    }
  }

  const requestRemoveHrFile = (id: string) => {
    hrRemoveTarget = id
    hrRemoveError = ''
    hrRemoveStatus = ''
  }

  const toggleExpanded = (id: string, state?: boolean) => {
    const next = { ...expanded, [id]: state ?? !expanded[id] }
    expanded = next
    if (next[id] && (hrAttached[id] || hrSummary[id])) void loadHrDetails(id)
  }

  const toggleNotesExpanded = (id: string, fallbackOpen = false) => {
    const open = notesExpanded[id] ?? fallbackOpen
    notesExpanded = { ...notesExpanded, [id]: !open }
  }

  const monthLabel = (ts: number) => {
    const d = new Date(ts)
    return d.toLocaleString(undefined, { month: 'long', year: 'numeric' })
  }

  const dayKey = (ts: number) => {
    const d = new Date(ts)
    const year = d.getFullYear()
    const month = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }

  const daysInMonth = (ts: number) => {
    const d = new Date(ts)
    const year = d.getFullYear()
    const month = d.getMonth()
    return new Date(year, month + 1, 0).getDate()
  }

  const startOfMonthWeekday = (ts: number) => {
    const d = new Date(ts)
    d.setDate(1)
    const dow = d.getDay() // 0 = Sunday
    return (dow + 6) % 7 // shift so Monday = 0
  }

  const moveMonth = (delta: number) => {
    const d = new Date(calendarMonth)
    d.setMonth(d.getMonth() + delta)
    calendarMonth = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
    selectedDateKey = ''
  }

  const dateMatchesMonth = (ts: number, monthTs: number) => {
    const d = new Date(ts)
    const m = new Date(monthTs)
    return d.getFullYear() === m.getFullYear() && d.getMonth() === m.getMonth()
  }

  const selectDate = (key: string) => {
    selectedDateKey = key
  }

  const setHoverWorkout = (
    workout: CompletedWorkout | null,
    alignX: 'left' | 'right' = 'right',
    anchorEl?: HTMLElement | null
  ) => {
    if (!workout) {
      hoverWorkout = null
      hoverSummary = []
      hoverTotals = null
      return
    }
    if (hrAttached[workout.id] || hrSummary[workout.id]) void loadHrDetails(workout.id)
    hoverAlignX = alignX
    if (anchorEl && calendarShellEl) {
      const shellRect = calendarShellEl.getBoundingClientRect()
      const rect = anchorEl.getBoundingClientRect()
      const scrollLeft = calendarShellEl.scrollLeft || 0
      const scrollTop = calendarShellEl.scrollTop || 0
      const innerWidth = calendarShellEl.clientWidth
      const innerHeight = calendarShellEl.clientHeight
      const cardWidth = Math.min(360, innerWidth * 0.45)
      const cardHeight = Math.min(
        Math.max(innerHeight * 0.6, 320),
        Math.max(innerHeight * 0.85, 420)
      )
      const gutter = 12
      const maxLeft = Math.max(gutter, innerWidth - cardWidth - gutter)
      const spaceRight = shellRect.right - rect.right
      const spaceLeft = rect.left - shellRect.left
      hoverAlignX = spaceRight >= spaceLeft ? 'right' : 'left'
      const desiredLeft =
        hoverAlignX === 'right'
          ? rect.width + (rect.left - shellRect.left) + scrollLeft + gutter
          : (rect.left - shellRect.left) + scrollLeft - cardWidth - gutter
      hoverLeft = Math.min(Math.max(desiredLeft, gutter), maxLeft)

      const spaceBelow = shellRect.bottom - rect.bottom
      const spaceAbove = rect.top - shellRect.top
      hoverAlignY = spaceBelow >= spaceAbove ? 'below' : 'above'
      const desiredTop =
        hoverAlignY === 'below'
          ? (rect.top - shellRect.top) + scrollTop + rect.height + gutter
          : (rect.top - shellRect.top) + scrollTop - cardHeight - gutter
      const maxTop = Math.max(gutter, innerHeight - cardHeight - gutter)
      hoverTop = Math.min(Math.max(desiredTop, gutter), maxTop)
    }
    hoverWorkout = workout
    hoverTotals = computeTotals(workout)
    hoverSummary = indexed(workout).summary().blocks
  }

  const startOfWeek = (ts: number) => {
    const d = new Date(ts)
    const dow = (d.getDay() + 6) % 7 // Monday first
    d.setDate(d.getDate() - dow)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }

  const weekLabel = (startTs: number) => {
    const start = new Date(startTs)
    const end = new Date(startTs)
    end.setDate(end.getDate() + 6)
    return `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
  }

  const shiftWeek = (delta: number) => {
    const next = new Date(mobileWeekStart)
    next.setDate(next.getDate() + delta * 7)
    mobileWeekStart = startOfWeek(next.getTime())
    const key = dayKey(mobileWeekStart)
    selectedDateKey = key
    calendarMonth = new Date(next.getFullYear(), next.getMonth(), 1).getTime()
  }

  const computeHrSparkColors = () => {
    const surface1 = getCssColor('--color-surface-1', '#0c1220')
    const textPrimary = getCssColor('--color-text-primary', '#f8fbff')
    const textMuted = getCssColor('--color-text-muted', 'rgba(255,255,255,0.7)')
    const accent = getCssColor('--color-accent', '#4dabf7')
    const isLightTheme = luminance(parseRgb(surface1)) > 0.5
    hrSparkColors = {
      bg: isLightTheme ? 'rgba(0,0,0,0.02)' : toRgba(textPrimary, 0.02),
      border: isLightTheme ? 'rgba(0,0,0,0.1)' : toRgba(textPrimary, 0.08),
      line: isLightTheme ? 'rgba(0,0,0,0.75)' : toRgba(textPrimary, 0.9),
      avg: isLightTheme ? 'rgba(0,0,0,0.35)' : toRgba(textMuted, 0.35),
      max: toRgba(accent, 0.9)
    }
  }
  computeHrSparkColors()

  const escapeHtml = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;')

  const renderMarkdown = (md: string) => {
    const lines = md.split(/\r?\n+/)
    let html = ''
    let inList = false
    for (const line of lines) {
      const bullet = line.match(/^\s*[-*]\s+(.*)/)
      if (bullet) {
        if (!inList) {
          html += '<ul>'
          inList = true
        }
        html += `<li>${escapeHtml(bullet[1])}</li>`
        continue
      }
      if (inList) {
        html += '</ul>'
        inList = false
      }
      if (line.trim()) {
        html += `<p>${escapeHtml(line.trim())}</p>`
      }
    }
    if (inList) html += '</ul>'
    return html
  }

  const generateInsights = async () => {
    const key = openAiKey.trim()
    if (!key) {
      insightsError = 'Add your OpenAI API key in Settings to generate insights.'
      insightsStatus = ''
      return
    }
    if (!visibleItems.length) {
      insightsError = 'No workouts to analyze. Adjust filters first.'
      insightsStatus = ''
      return
    }
    const payload = buildAiPayloadBatch(visibleItems, hrSummary, 25)
    const question =
      insightsQuestion.trim() ||
      'Find notable trends in volume, HR vs RPE, and suggest next-step focus areas.'

    insightsLoading = true
    insightsError = ''
    insightsStatus = 'Contacting OpenAI…'

    try {
      console.log('insights payload', {
        prompt: insightsPrompt,
        question,
        model: OPENAI_CHAT_MODEL,
        payload
      })
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify({
          model: OPENAI_CHAT_MODEL,
          temperature: 0.4,
          messages: [
            { role: 'system', content: insightsPrompt },
            {
              role: 'user',
              content: [
                'Analyze these completed workouts (array of objects).',
                'Highlight trends in volume/intensity, HR vs RPE, and recovery needs.',
                'Return 3-6 concise bullet points in Markdown (unordered list). Prefer specific suggestions over generic advice.',
                `User question: ${question}`,
                'Data:',
                JSON.stringify(payload)
              ].join('\n')
            }
          ]
        })
      })

      if (!res.ok) {
        const text = await res.text()
        throw new Error(`OpenAI request failed: ${res.status} ${text.slice(0, 180)}`)
      }
      const data = await res.json()
      const content = data?.choices?.[0]?.message?.content ?? ''
      insightsAnswer = typeof content === 'string' ? content.trim() : ''
      insightsHtml = renderMarkdown(insightsAnswer)
      insightsStatus = `Analyzed ${payload.length} session${payload.length === 1 ? '' : 's'}.`
    } catch (err) {
      insightsError = (err as any)?.message ?? 'Failed to generate insights.'
      insightsStatus = ''
    } finally {
      insightsLoading = false
    }
  }

  const loadHistory = async () => {
    loading = true
    error = ''
    try {
      const res = await fetch('/api/completed-workouts')
      if (!res.ok) throw new Error('Failed to load history')
      const data = await res.json()
      items =
        data?.items?.map((it: CompletedWorkout) => ({
          ...it,
          tags: Array.isArray(it.tags) ? it.tags : [],
          // Keep work rows that have duration/weight/reps and all non-work rows.
          sets: (it.sets ?? []).filter((s) => {
            if (s.type && s.type !== 'work') return true
            const hasReps = s.reps !== null && s.reps !== undefined
            const hasDuration = s.duration_s !== null && s.duration_s !== undefined
            const hasWeight = s.weight !== null && s.weight !== undefined
            return hasReps || hasDuration || hasWeight
          })
        })) ?? []
      availableTags = Array.from(
        new Set(
          items
            .flatMap((i) => i.tags ?? [])
            .filter((t) => typeof t === 'string')
            .map((t) => t.trim())
            .filter(Boolean)
        )
      ).slice(0, 30)
      hrAttached = Object.fromEntries(items.map(item => [item.id, !!item.hr?.attached]))
      hrSummary = Object.fromEntries(items.filter(item => item.hr?.summary).map(item => [item.id, item.hr!.summary!]))
    } catch (err) {
      const message = (err as any)?.message ?? 'Failed to load history'
      error = message
    } finally {
      loading = false
    }
  }

  const scrollToWorkoutCard = async (id: string) => {
    if (!browser || !id) return
    await tick()
    const el = document.getElementById(`cw-${id}`)
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
    }
  }

  const detailCache = createDetailCache(async (id, signal) => {
    const response = await fetch(`/api/completed-workouts/${encodeURIComponent(id)}/hr?details=1`, { signal })
    if (!response.ok) throw new Error('Could not load heart rate')
    return response.json()
  }, (id, data) => {
    hrAttached = { ...hrAttached, [id]: !!data.attached }
    if (data.summary) {
      hrSummary = { ...hrSummary, [id]: { avgHr: data.summary.avgHr ?? null, maxHr: data.summary.maxHr ?? null } }
      hrDetails = { ...hrDetails, [id]: { ...data.summary, samples: data.summary.samples ?? [] } }
    }
  })
  const loadHrDetails = async (id: string) => (await detailCache.get(id))?.summary ?? null
  let cardObserver: IntersectionObserver | null = null
  const observedCards = new Map<Element, string>()
  const observeHr = (node: HTMLElement, id: string) => {
    if (!cardObserver) cardObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const currentId = observedCards.get(entry.target)
        if (currentId && (hrAttached[currentId] || hrSummary[currentId])) void loadHrDetails(currentId)
        cardObserver?.unobserve(entry.target)
      }
    }, { rootMargin: '100px' })
    const observe = (currentId: string) => {
      observedCards.set(node, currentId)
      cardObserver!.unobserve(node)
      cardObserver!.observe(node)
    }
    observe(id)
    return { update: observe, destroy() { cardObserver?.unobserve(node); observedCards.delete(node) } }
  }
  onDestroy(() => { cardObserver?.disconnect(); detailCache.destroy() })

  let intervalRequest = 0
  const closeIntervalsModal = () => {
    intervalRequest++
    intervalsModalOpen = false
    intervalsItem = null
    intervalsSamples = []
    intervalsStatus = ''
    intervalsError = ''
  }

  const openIntervalsModal = async (item: CompletedWorkout) => {
    if (!browser || !item?.id) return
    const request = ++intervalRequest
    intervalsModalOpen = true
    intervalsItem = item
    intervalsSamples = []
    intervalsStatus = 'Loading HR…'
    intervalsError = ''
    try {
      const res = await fetch(`/api/completed-workouts/${item.id}/hr?details=1&full=1`)
      const data = await res.json().catch(() => ({}))
      if (request !== intervalRequest) return
      if (!res.ok) throw new Error('Failed to load HR samples')
      hrAttached = { ...hrAttached, [item.id]: !!data?.attached }
      if (data?.summary) {
        hrSummary = {
          ...hrSummary,
          [item.id]: {
            avgHr: data.summary.avgHr ?? null,
            maxHr: data.summary.maxHr ?? null
          }
        }
      }
      const raw = data?.summary?.samples ?? []
      if (!raw.length) {
        intervalsError = 'No HR samples available for this session.'
        intervalsStatus = ''
        return
      }
      const dur =
        data?.summary?.durationSeconds !== undefined && data?.summary?.durationSeconds !== null
          ? Number(data.summary.durationSeconds)
          : null
      const normalized = normalizeHrSamples(raw, Number.isFinite(dur ?? NaN) ? dur : null)
      intervalsSamples = normalized
      hrDetails = {
        ...hrDetails,
        [item.id]: {
          avgHr: data.summary.avgHr ?? null,
          maxHr: data.summary.maxHr ?? null,
          startTime: data.summary.startTime ?? null,
          durationSeconds: data.summary.durationSeconds ?? null,
          samples: sampleHeartRate(normalized)
        }
      }
      intervalsStatus = ''
    } catch (err) {
      if (request !== intervalRequest) return
      console.warn('Failed to load HR interval samples', err)
      intervalsError = 'Failed to load HR samples.'
      intervalsStatus = ''
    }
  }

  const normalize = (value?: string | null) => value?.toLowerCase().trim() ?? ''

  // Saved edits replace the workout object. A new object gets a new search index
  // and a fresh summary, while discarded sessions can be garbage-collected.
  const indexWorkout = (item: CompletedWorkout) => {
    const tags = new Set((item.tags ?? []).map(normalize))
    const labels = new Set<string>()
    for (const set of item.sets ?? []) {
      if (set.round_label) labels.add(normalize(set.round_label))
      if (set.set_label) labels.add(normalize(set.set_label))
    }
    const compare = [normalize(item.title), ...tags, ...labels].join('\n')
    let summary: ReturnType<typeof buildWorkoutSummary> | undefined
    return {
      tags, compare,
      search: [compare, normalize(item.notes), normalize(item.workout_id)].join('\n'),
      totals: workoutTotals(item.sets),
      summary: () => summary ??= buildWorkoutSummary(item.sets)
    }
  }
  const index = new WeakMap<CompletedWorkout, ReturnType<typeof indexWorkout>>()
  const indexed = (item: CompletedWorkout) => {
    let entry = index.get(item)
    if (!entry) {
      entry = indexWorkout(item)
      index.set(item, entry)
    }
    return entry
  }

  const loadTemplates = async () => {
    try {
      const res = await fetch('/api/workouts')
      const data = await res.json().catch(() => ({}))
      const list = (data?.workouts ?? []).filter((w: any) => w.is_template)
      templates = list.map((w: any) => ({
        id: w.id,
        name: w.name,
        description: w.description,
        yaml_source: w.yaml_source,
        plan_json: w.plan_json
      }))
    } catch {
      templates = []
    }
  }

  const ensureCompareTotals = (item: CompletedWorkout, provided?: CompareTotals | null) => {
    if (provided) return provided
    const t = computeTotals(item)
    return {
      totalReps: t.totalReps,
      totalWorkSeconds: t.totalWorkSeconds,
      totalSets: t.totalSets,
      tonnage: t.tonnage,
      avgWeight: t.avgWeight ?? null
    }
  }

  const loadCompareSuggestions = async (item: CompletedWorkout) => {
    compareLoading = true
    compareError = ''
    compareSuggestions = []
    try {
      const res = await fetch(`/api/completed-workouts/${item.id}/similar?pool=320&limit=5`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to load comparisons')
      compareSuggestions =
        data?.suggestions?.map((s: any) => {
          const workout: CompletedWorkout = {
            ...(s.workout ?? {}),
            tags: Array.isArray(s?.workout?.tags) ? s.workout.tags : [],
            sets: Array.isArray(s?.workout?.sets) ? s.workout.sets : []
          }
          return {
            workout,
            score: Number(s.score ?? 0),
            reasons: Array.isArray(s?.reasons) ? s.reasons : [],
            totals: ensureCompareTotals(workout)
          }
        }) ?? []
    } catch (err) {
      compareError = (err as any)?.message ?? 'Failed to load comparisons'
      try {
        const ranked = rankSimilarWorkouts(item, items, { limit: 5 })
        if (ranked.length) {
          compareSuggestions = ranked.map((r) => ({
            workout: r.workout as CompletedWorkout,
            score: r.score,
            reasons: r.reasons,
            totals: r.fingerprint.totals
          }))
          compareError = `${compareError} (using visible sessions)`
        }
      } catch {
        // ignore fallback errors
      }
    } finally {
      compareLoading = false
    }
  }

  const openCompareModal = (item: CompletedWorkout) => {
    compareModalOpen = true
    compareSource = item
    compareTarget = null
    compareSourceTotals = ensureCompareTotals(item)
    compareTargetTotals = null
    compareSuggestions = []
    compareSearch = ''
    if (!hrDetails[item.id]?.samples?.length) void loadHrDetails(item.id)
    loadCompareSuggestions(item)
  }

  const closeCompareModal = () => {
    compareModalOpen = false
    compareSource = null
    compareTarget = null
    compareSourceTotals = null
    compareTargetTotals = null
    compareSuggestions = []
    compareError = ''
    compareSearch = ''
  }

  const chooseCompareTarget = (workout: CompletedWorkout, totals?: CompareTotals | null) => {
    compareTarget = workout
    compareTargetTotals = ensureCompareTotals(workout, totals)
    if (!hrDetails[workout.id]?.samples?.length) void loadHrDetails(workout.id)
  }

  const swapCompareSides = () => {
    if (!compareSource || !compareTarget) return
    const newSource = compareTarget
    const newTarget = compareSource
    const newSourceTotals = ensureCompareTotals(newSource, compareTargetTotals)
    const newTargetTotals = ensureCompareTotals(newTarget, compareSourceTotals)
    compareSource = newSource
    compareTarget = newTarget
    compareSourceTotals = newSourceTotals
    compareTargetTotals = newTargetTotals
  }

  const formatTonnage = (value?: number | null) => {
    if (!Number.isFinite(value as number) || !value) return '-'
    const rounded = Math.round(value as number)
    return rounded.toLocaleString()
  }

  const formatDelta = (a?: number | null, b?: number | null) => {
    if (!Number.isFinite(a as number) || !Number.isFinite(b as number)) return ''
    const diff = (a as number) - (b as number)
    if (diff === 0) return ''
    const rounded = Math.round(diff)
    return diff > 0 ? `+${rounded}` : String(rounded)
  }

  const normalizeLabelKey = (value?: string | null) =>
    (value ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()

  const rollupExercises = (sets: CompletedSet[] = []): Map<string, ExerciseRollup> => {
    const map = new Map<string, ExerciseRollup>()
    sets.forEach((s) => {
      const type = (s.type ?? 'work').toLowerCase()
      if (type !== 'work') return
      const rawLabel = (s.set_label ?? s.round_label ?? '').trim()
      const key = normalizeLabelKey(rawLabel)
      if (!key) return
      const reps = Number(s.reps) || 0
      const work = Number(s.duration_s) || 0
      const weight = Number(s.weight) || 0
      const tonnage = reps && weight ? reps * weight : 0
      const prev = map.get(key)
      if (prev) {
        prev.totalReps += reps
        prev.totalWorkSeconds += work
        prev.tonnage += tonnage
      } else {
        map.set(key, {
          label: rawLabel || 'Set',
          key,
          totalReps: reps,
          totalWorkSeconds: work,
          tonnage
        })
      }
    })
    return map
  }

  const computeExerciseDiffs = (sourceSets: CompletedSet[] = [], targetSets: CompletedSet[] = []) => {
    const source = rollupExercises(sourceSets)
    const target = rollupExercises(targetSets)
    const matched: ExerciseDiff[] = []
    const onlySource: ExerciseRollup[] = []
    const onlyTarget: ExerciseRollup[] = []

    source.forEach((val, key) => {
      const other = target.get(key)
      if (other) {
        const deltaReps = val.totalReps - other.totalReps
        const deltaWorkSeconds = val.totalWorkSeconds - other.totalWorkSeconds
        const deltaTonnage = val.tonnage - other.tonnage
        if (deltaReps || deltaWorkSeconds || deltaTonnage) {
          matched.push({
            label: val.label || other.label,
            source: val,
            target: other,
            deltaReps,
            deltaWorkSeconds,
            deltaTonnage
          })
        }
      } else {
        onlySource.push(val)
      }
    })

    target.forEach((val, key) => {
      if (!source.has(key)) {
        onlyTarget.push(val)
      }
    })

    matched.sort((a, b) => a.label.localeCompare(b.label))
    onlySource.sort((a, b) => a.label.localeCompare(b.label))
    onlyTarget.sort((a, b) => a.label.localeCompare(b.label))

    return { matched, onlySource, onlyTarget }
  }

  const exerciseDeltaParts = (diff: ExerciseDiff) => {
    const parts: string[] = []
    if (diff.deltaReps) parts.push(`Reps ${formatDelta(diff.source.totalReps, diff.target.totalReps)}`)
    if (diff.deltaWorkSeconds) parts.push(`Work ${formatSignedSeconds(diff.deltaWorkSeconds)}`)
    if (diff.deltaTonnage) parts.push(`Load ${formatSignedTonnage(diff.deltaTonnage)}`)
    return parts
  }

  const formatSummary = (item: CompletedWorkout) => {
    const rounds: Record<string, { sets: CompletedSet[] }> = {}
    const order: string[] = []
    item.sets?.forEach((s) => {
      const roundLabel = s.round_label ?? 'Round'
      if (!rounds[roundLabel]) {
        rounds[roundLabel] = { sets: [] }
        order.push(roundLabel)
      }
      rounds[roundLabel].sets.push(s)
    })
    const lines: string[] = []
    order.forEach((round) => {
      const bucket = rounds[round]
      const hasWork = bucket.sets.some((s) => !s.type || s.type === 'work')
      if (!hasWork && bucket.sets.length) {
        const restDur = bucket.sets.find((s) => s.duration_s)?.duration_s
        const durLabel = restDur ? ` (${formatDuration(restDur)})` : ''
        lines.push(`- Rest${durLabel}`)
        return
      }
      lines.push(`- ${round}:`)
      bucket.sets.forEach((s) => {
        const weight = s.weight ? ' @ ' + (s.prescription ? kgLabel(s.weight,s.prescription.bells) : s.weight) : ''
        const dur = s.duration_s ? ` (${formatDuration(s.duration_s)})` : ''
        if (s.type && s.type !== 'work') {
          lines.push(`  - Rest${dur}`)
        } else {
          lines.push(`  - ${s.set_label ?? 'Set'}: ${s.reps ?? (s.prescription?.performed ? 'done' : '-')}${weight}${dur}`)
        }
      })
    })
    return lines.join('\n')
  }

  const copySummary = async (item: CompletedWorkout) => {
    try {
      await navigator.clipboard.writeText(formatSummary(item))
      pushToast('Copied summary', 'success')
    } catch (err) {
      pushToast('Copy failed', 'error')
    }
  }

  const copyCompactSummary = async (item: CompletedWorkout) => {
    try {
      const { text } = indexed(item).summary()
      await navigator.clipboard.writeText(text || '')
      pushToast('Copied compact summary', 'success')
    } catch (err) {
      pushToast('Copy failed', 'error')
    }
  }

  const deleteItem = async (id: string) => {
    await fetch(`/api/completed-workouts/${id}`, { method: 'DELETE' })
    items = items.filter((i) => i.id !== id)
  }

  const duplicateLog = async (item: CompletedWorkout) => {
    try {
      const entries = (item.sets ?? []).map((s, idx) => ({
        phaseIndex:
          s.phase_index ?? (Number.isInteger((s as any).position) ? (s as any).position : idx),
        roundLabel: s.round_label ?? 'Round',
        setLabel: s.set_label ?? 'Set',
        reps: s.reps ?? null,
        weight: s.weight ?? null,
        durationSeconds: s.duration_s ?? null,
        prescription: s.prescription,
        auto_filled: s.auto_filled,
        type: s.type ?? 'work',
        rpe: s.rpe ?? null
      }))
      const res = await fetch('/api/completed-workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: item.title ? `${item.title} (log)` : 'Workout log',
          workoutId: item.workout_id ?? null,
          startedAt: Date.now(),
          finishedAt: Date.now(),
          durationSeconds: item.duration_s ?? null,
          notes: item.notes ?? '',
          rpe: item.rpe ?? null,
          tags: item.tags ?? [],
          entries
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to duplicate')
      if (data?.item) {
        items = [data.item, ...items]
      }
      pushToast('Log duplicated.', 'success')
    } catch (err) {
      pushToast((err as any)?.message ?? 'Duplicate failed', 'error')
    }
  }

  const createEmptyCompletedWorkout = async () => {
    try {
      const res = await fetch('/api/completed-workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: 'Manual log',
          startedAt: Date.now(),
          finishedAt: Date.now(),
          durationSeconds: null,
          notes: '',
          tags: [],
          entries: []
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to create log')
      // prepend
      if (data?.item) {
        const created = data.item as CompletedWorkout
        items = [created, ...items]
        startEdit(created)
        await scrollToWorkoutCard(created.id)
      }
      pushToast('Created empty session log.', 'success')
    } catch (err) {
      pushToast((err as any)?.message ?? 'Create failed', 'error')
    }
  }

  const createLogFromTemplate = async (workoutId: string, name?: string) => {
    try {
      const res = await fetch(`/api/workouts/${workoutId}`)
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.workout) throw new Error(data?.error ?? 'Template not found')
      const workout = data.workout
      let plan = workout.plan_json
      if (!plan && workout.yaml_source) {
        plan = YAML.parse(workout.yaml_source)
      }
      let entries: CompletedSet[] = []
      try {
        if (plan) {
          const timeline = buildTimeline(plan)
          const roundLabelById = new Map<string, string>()
          const roundLabelByIndex = new Map<number, string>()
          const setLabelByKey = new Map<string, string>()
          const setLabelByIndex = new Map<string, string>() // key: `${roundIndex}::${setIndex}`
          const setLabelById = new Map<string, string>()

          ;(plan.rounds ?? []).forEach((round: any, ri: number) => {
            const rId = round.id ?? `round-${ri}`
            const rLabel = round.label ?? `Round ${ri + 1}`
            roundLabelById.set(rId, rLabel)
            roundLabelByIndex.set(ri, rLabel)
            ;(round.sets ?? []).forEach((set: any, si: number) => {
              const sId = set.id ?? `set-${si}`
              const sLabel = set.label ?? `Set ${si + 1}`
              setLabelByKey.set(`${rId}::${sId}`, sLabel)
              setLabelByIndex.set(`${ri}::${si}`, sLabel)
              setLabelById.set(sId, sLabel)
            })
          })

          const getRoundLabel = (phase: any) => {
            if (phase?.metadata?.roundLabel) return phase.metadata.roundLabel
            if (phase?.roundId && roundLabelById.has(phase.roundId)) return roundLabelById.get(phase.roundId)
            if (Number.isInteger(phase?.roundIndex) && roundLabelByIndex.has(Number(phase.roundIndex))) {
              return roundLabelByIndex.get(Number(phase.roundIndex))
            }
            return plan?.title ?? 'Round'
          }

          const getSetLabel = (phase: any) => {
            if (phase?.metadata?.setLabel) return phase.metadata.setLabel
            const rId = phase?.roundId ?? null
            const sId = phase?.setId ?? null
            if (rId && sId) {
              const key = `${rId}::${sId}`
              if (setLabelByKey.has(key)) return setLabelByKey.get(key)
            }
            if (sId && setLabelById.has(sId)) return setLabelById.get(sId)
            if (Number.isInteger(phase?.roundIndex) && Number.isInteger(phase?.setIndex)) {
              const key = `${Number(phase.roundIndex)}::${Number(phase.setIndex)}`
              if (setLabelByIndex.has(key)) return setLabelByIndex.get(key)
            }
            if (phase?.label) return phase.label
            if (phase?.type === 'rest' || phase?.type === 'transition') return 'Rest'
            return 'Set'
          }

          entries = timeline
            .filter((phase: any) => phase.durationSeconds || phase.duration)
            .map((phase: any, idx: number) => ({
              phase_index: idx,
              round_label: getRoundLabel(phase),
              set_label: getSetLabel(phase),
              reps: null,
              weight: null,
              duration_s: phase.durationSeconds ?? phase.duration ?? null,
              type: phase.type ?? 'work',
              rpe: null
            }))
        }
      } catch (err) {
        console.warn('Failed to build timeline for template', err)
      }

      const resCreate = await fetch('/api/completed-workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: name ?? workout.name ?? 'Workout log',
          workoutId,
          startedAt: Date.now(),
          finishedAt: Date.now(),
          durationSeconds: null,
          notes: '',
          tags: [],
          entries
        })
      })
      const result = await resCreate.json().catch(() => ({}))
      if (!resCreate.ok) throw new Error(result?.error ?? 'Failed to create log')
      if (result?.item) {
        const created = result.item as CompletedWorkout
        items = [created, ...items]
        startEdit(created)
        await scrollToWorkoutCard(created.id)
      }
      pushToast('Logged from template.', 'success')
    } catch (err) {
      pushToast((err as any)?.message ?? 'Copy failed', 'error')
    }
  }

  const startEdit = async (item: CompletedWorkout) => {
    if (editSaving) return
    editSaveError = ''
    editingId = item.id
    expanded = { ...expanded, [item.id]: true }
    const ts = item.started_at ?? item.created_at
    if (ts) {
      selectedDateKey = dayKey(ts)
      calendarMonth = new Date(new Date(ts).getFullYear(), new Date(ts).getMonth(), 1).getTime()
    }
    editSets = item.sets?.map((s) => ({ ...s })) ?? []
    editTitle = item.title ?? ''
    editStartedAt = item.started_at ? toLocalDatetimeInput(item.started_at) : ''
    editFinishedAt = item.finished_at ? toLocalDatetimeInput(item.finished_at) : ''
    editDurationMinutes =
      item.duration_s && Number.isFinite(item.duration_s) ? Math.round(item.duration_s / 60) : null
    editNotes = item.notes ?? ''
    editRpe = item.rpe ?? null
    editTags = (item.tags ?? []).map((t) => t.trim()).filter(Boolean)
    newTagInput = ''
    await tick()
    if (browser && window.matchMedia('(max-width: 1099px)').matches) {
      document.getElementById(`cw-${item.id}`)?.querySelector('.set-editor')?.scrollIntoView({ block: 'center' })
    }
  }

	  const cancelEdit = () => {
        if (editSaving) return
        editSaveError = ''
	    editingId = null
	    editSets = []
	    editTitle = ''
	    editTags = []
	    newTagInput = ''
	  }

  const addTag = () => {
    const tag = newTagInput.trim()
    if (!tag) return
    if (tag.length > 24) {
      newTagInput = tag.slice(0, 24)
    }
    const normalized = (newTagInput || tag).trim()
    if (!normalized) return
    if (editTags.includes(normalized)) {
      newTagInput = ''
      return
    }
    editTags = [...editTags, normalized].slice(0, 8)
    newTagInput = ''
  }

  const removeTag = (tag: string) => {
    editTags = editTags.filter((t) => t !== tag)
  }

  const toggleFilterTag = (tag: string) => {
    if (selectedTags.includes(tag)) {
      selectedTags = selectedTags.filter((t) => t !== tag)
    } else {
      selectedTags = [...selectedTags, tag]
    }
  }

  const updateSetField = (index: number, patch: Partial<CompletedSet>) => {
    editSets = editSets.map((s, i) => (i === index ? { ...s, ...patch } : s))
  }

  const addSet = (type: 'work' | 'rest' | 'transition' = 'work') => {
    editSets = [
      ...editSets,
      {
        type,
        round_label: '',
        set_label: type === 'work' ? 'New set' : 'Rest',
        reps: type === 'work' ? 0 : null,
        weight: null,
        duration_s: type === 'work' ? null : 30
      }
    ]
  }

  const computeTotals = (item: CompletedWorkout) => indexed(item).totals

  const formatShort = (seconds?: number | null) => {
    if (!seconds || seconds <= 0) return ''
    const mins = Math.floor(seconds / 60)
    const secs = Math.round(seconds % 60)
    return `${mins}m ${secs}s`
  }

  const formatSignedSeconds = (value: number) => {
    if (!value) return ''
    const sign = value > 0 ? '+' : '-'
    const abs = Math.abs(value)
    return `${sign}${formatShort(abs)}`
  }

	  const formatSignedTonnage = (value: number) => {
	    if (!value) return ''
	    const sign = value > 0 ? '+' : '-'
	    const abs = Math.round(Math.abs(value))
	    return `${sign}${abs.toLocaleString()}`
	  }

	  const buildNotesSnapshot = (item: CompletedWorkout) => {
	    const totals = computeTotals(item)
	    const startedTs = Number(item.started_at ?? item.created_at ?? 0)
	    const started = Number.isFinite(startedTs) && startedTs > 0 ? new Date(startedTs).toLocaleString() : 'Unknown'
	    const hr = hrSummary[item.id]
	    const avgWeight =
	      totals.avgWeight !== null && totals.avgWeight !== undefined && Number.isFinite(totals.avgWeight)
	        ? Math.round(totals.avgWeight * 10) / 10
	        : null
	    return [
	      '## Session snapshot',
	      `- Date: ${started}`,
	      item.duration_s ? `- Duration: ${formatDuration(item.duration_s)}` : null,
	      totals.totalWorkSeconds ? `- Work time: ${formatShort(totals.totalWorkSeconds)}` : null,
	      `- Total reps: ${totals.totalReps}`,
	      `- Sets: ${totals.totalSets}`,
	      totals.tonnage ? `- Tonnage: ${Math.round(totals.tonnage).toLocaleString()}` : null,
	      avgWeight ? `- Avg weight: ${avgWeight}` : null,
	      item.rpe ? `- Session RPE: ${item.rpe}` : null,
	      hr ? `- HR: avg ${hr.avgHr ?? '–'} / max ${hr.maxHr ?? '–'} bpm` : null,
	      item.tags?.length ? `- Tags: ${item.tags.join(', ')}` : null
	    ]
	      .filter(Boolean)
	      .join('\n')
	  }

	  const openNotesEditor = (item: CompletedWorkout) => {
	    const isEditingThis = editingId === item.id
	    notesModalWorkoutId = item.id
	    notesModalTitle = (isEditingThis ? editTitle : item.title) || item.title || 'Workout'
	    notesModalSubtitle = formatDate(item.started_at || item.created_at)
	    notesModalStatsMarkdown = buildNotesSnapshot(
	      isEditingThis ? { ...item, sets: editSets, rpe: editRpe, tags: editTags } : item
	    )
	    notesModalValue = isEditingThis ? editNotes : (item.notes ?? '')
	    notesModalLastSavedValue = item.notes ?? ''
	    notesModalSaveStatus = ''
	    notesModalSaveError = ''
	    notesModalSaving = false
	    notesModalOpen = true
	  }

	  const closeNotesModal = () => {
	    notesModalOpen = false
	    notesModalWorkoutId = null
	    notesModalSaveStatus = ''
	    notesModalSaveError = ''
	    notesModalSaving = false
	  }

	  const handleNotesValueChange = (next: string) => {
	    notesModalValue = next
	    notesModalSaveStatus = ''
	    notesModalSaveError = ''
	    if (notesModalWorkoutId && notesModalWorkoutId === editingId) {
	      editNotes = next
	    }
	  }

	  const saveNotes = async (nextValue?: string) => {
	    const id = notesModalWorkoutId
	    if (!id || notesModalSaving) return
	    notesModalSaving = true
	    notesModalSaveStatus = ''
	    notesModalSaveError = ''
	    const value = nextValue ?? notesModalValue ?? ''

	    try {
	      const res = await fetch(`/api/completed-workouts/${id}`, {
	        method: 'PUT',
	        headers: { 'Content-Type': 'application/json' },
	        body: JSON.stringify({ notes: value, expectedVersion:items.find(it=>it.id===id)?.etag })
	      })
	      const data = await res.json().catch(() => ({}))
	      if (!res.ok) throw new Error(data?.error ?? 'Failed to save notes')

	      items = items.map((it) => (it.id === id ? { ...it, notes: value, etag:data.item?.etag } : it))
	      if (editingId === id) editNotes = value
	      if (notesModalWorkoutId === id) {
	        notesModalValue = value
	        notesModalLastSavedValue = value
	        notesModalSaveStatus = 'Saved'
	      }
	    } catch (err) {
	      const message = (err as any)?.message ?? 'Save failed'
	      if (notesModalWorkoutId === id) notesModalSaveError = message
	    } finally {
	      if (notesModalWorkoutId === id) notesModalSaving = false
	    }
	  }

	  const computeHrSharedRange = (
	    srcSamples: { hr: number }[] = [],
	    tgtSamples: { hr: number }[] = []
	  ) => {
    if (!srcSamples.length || !tgtSamples.length) return null
    const vals = [...srcSamples, ...tgtSamples].map((p) => Number(p.hr)).filter((n) => Number.isFinite(n))
    if (!vals.length) return null
    const min = Math.min(...vals)
    const max = Math.max(...vals)
    const padding = Math.max(8, Math.round((max - min) * 0.15))
    return { min: min - padding, max: max + padding }
  }

  const copyCsv = async (item: CompletedWorkout) => {
    const rows = [
      ['Round', 'Set', 'Type', 'Duration(s)', 'Reps', 'Weight', 'RPE']
    ]
    ;(item.sets ?? []).forEach((s) => {
      rows.push([
        String(s.round_label ?? ''),
        String(s.set_label ?? ''),
        String(s.type ?? 'work'),
        s.duration_s !== null && s.duration_s !== undefined ? String(s.duration_s) : '',
        s.reps !== null && s.reps !== undefined ? String(s.reps) : '',
        s.weight !== null && s.weight !== undefined ? String(s.weight) : '',
        s.rpe !== null && s.rpe !== undefined ? String(s.rpe) : ''
      ])
    })
    const csv = rows
      .map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\n')
    try {
      await navigator.clipboard.writeText(csv)
      pushToast('Copied CSV', 'success')
    } catch {
      pushToast('Copy failed', 'error')
    }
  }

  const loadInTimer = (item: CompletedWorkout) => {
    if (!item.workout_id || !browser) return
    window.location.href = `/timer?workout=${encodeURIComponent(item.workout_id)}`
  }

  const loadInBigPicture = (item: CompletedWorkout) => {
    if (!item.workout_id || !browser) return
    window.location.href = `/big-picture?workout=${encodeURIComponent(item.workout_id)}`
  }

  const deleteSet = (idx: number) => {
    editSets = editSets.filter((_, i) => i !== idx)
  }

  const requestDeleteSet = (idx: number) => {
    confirmDeleteSetIdx = idx
  }

  const moveSet = (idx: number, delta: number) => {
    const target = idx + delta
    if (target < 0 || target >= editSets.length) return
    const next = [...editSets]
    const [item] = next.splice(idx, 1)
    next.splice(target, 0, item)
    editSets = next
  }

  const copySet = (idx: number) => {
    const source = editSets[idx]
    if (!source) return
    const clone = { ...source }
    editSets = [...editSets.slice(0, idx + 1), clone, ...editSets.slice(idx + 1)]
  }

  const saveEdit = async (id: string) => {
    if (editSaving) return
    editSaving = true
    editSaveError = ''
    try {
      const res = await fetch(`/api/completed-workouts/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: editTitle,
          entries: editSets,
          expectedVersion:items.find(it=>it.id===id)?.etag,
          startedAt: editStartedAt ? Date.parse(editStartedAt) : null,
          finishedAt: editFinishedAt ? Date.parse(editFinishedAt) : null,
          durationSeconds:
            editDurationMinutes !== null && editDurationMinutes !== undefined
              ? editDurationMinutes * 60
              : null,
          notes: editNotes,
          rpe: editRpe,
          tags: editTags
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to save')
      items = items.map((it) =>
        it.id === id
          ? {
              ...it,
              title: editTitle,
              sets: editSets,
              etag:data.item?.etag,
              started_at: editStartedAt ? Date.parse(editStartedAt) : it.started_at,
              finished_at: editFinishedAt ? Date.parse(editFinishedAt) : it.finished_at,
              duration_s:
                editDurationMinutes !== null && editDurationMinutes !== undefined
                  ? editDurationMinutes * 60
                  : it.duration_s,
              notes: editNotes,
              rpe: editRpe,
              tags: [...editTags]
            }
          : it
      )
      pushToast('Session updated.', 'success')
      editSaving = false
      cancelEdit()
    } catch (err) {
      editSaveError = err instanceof Error ? err.message : 'Save failed'
    } finally {
      editSaving = false
    }
  }

  const formatDate = (value?: number | null) => {
    if (!value) return 'Unknown'
    try {
      return formatDateTime(value)
    } catch {
      return 'Unknown'
    }
  }

  const formatDuration = (seconds?: number | null) => {
    if (!seconds || seconds <= 0) return ''
    const mins = Math.floor(seconds / 60)
    const secs = Math.round(seconds % 60)
    return `${mins}m ${secs}s`
  }

  const toLocalDatetimeInput = (ts: number) => {
    try {
      const d = new Date(ts)
      const offset = d.getTimezoneOffset()
      const local = new Date(d.getTime() - offset * 60 * 1000)
      return local.toISOString().slice(0, 16)
    } catch {
      return ''
    }
  }

  onMount(loadHistory)
  onMount(async () => {
    await loadTemplates()
  })
  onMount(() => {
    computeHrSparkColors()
    if (!browser) return
    const observer = new MutationObserver(() => computeHrSparkColors())
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    return () => observer.disconnect()
  })

  const closeHrRemoveConfirm = () => {
    hrRemoveTarget = null
    hrRemoveError = ''
    hrRemoveStatus = ''
  }

  const closeDeleteSetConfirm = () => {
    confirmDeleteSetIdx = null
  }

  const closeDeleteSessionConfirm = () => {
    confirmDeleteId = null
  }

  let sharePreviewRequest = 0
  const closeShareModal = () => {
    sharePreviewRequest++
    shareItem = null
  }

  const saveShareCard = async () => {
    if (shareSaving || shareRendering || !shareItem) return
    shareSaving = true
    try {
      await downloadCard(shareCanvas, shareCard.title)
    } catch {
      pushToast('Failed to save the PNG. Please retry.', 'error')
    } finally {
      shareSaving = false
    }
  }

  const closeInsightsModal = () => {
    insightsModalOpen = false
  }

  const closeTemplateModal = () => {
    templateModalOpen = false
  }

  const refreshSharePreview = async (item: CompletedWorkout, canvas: HTMLCanvasElement,
    options: Parameters<typeof paintShareCard>[2], showHr: boolean) => {
    const request = ++sharePreviewRequest
    shareRendering = true
    shareError = ''
    try {
      const needsHr = showHr && (hrAttached[item.id] || hrSummary[item.id]) && !hrDetails[item.id]
      if (needsHr) await loadHrDetails(item.id)
      await document.fonts.ready
      if (request !== sharePreviewRequest || !canvas.isConnected) return
      if (showHr) options.hr = hrDetails[item.id] ?? hrSummary[item.id]
      paintShareCard(canvas, shareCard, options)
    } catch {
      if (request === sharePreviewRequest) shareError = 'Unable to draw this card.'
    } finally {
      if (request === sharePreviewRequest) shareRendering = false
    }
  }

  let activeFilterCount = $derived((dateFilter !== 'all' ? 1 : 0) + (filterHasHr ? 1 : 0) + selectedTags.length)
  $effect(() => {
    if (browser && selectedDateKey && dayDetailEl && selectedDateKey !== lastScrolledDay) {
      lastScrolledDay = selectedDateKey
      requestAnimationFrame(() =>
        dayDetailEl?.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
      )
    }
  })
  $effect(() => {
    if (browser && compareModalOpen && compareTarget && compareResultsEl) {
      compareResultsEl.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  })
  let monthItems = $derived(visibleItems.filter((item) => {
    const ts = item.started_at ?? item.created_at
    if (!ts) return false
    return dateMatchesMonth(ts, calendarMonth)
  }))
  let dailyBuckets = $derived((() => {
    const buckets: Record<string, CompletedWorkout[]> = {}
    visibleItems.forEach((item) => {
      const ts = item.started_at ?? item.created_at
      if (!ts) return
      const key = dayKey(ts)
      ;(buckets[key] ??= []).push(item)
    })
    return buckets
  })())
  let selectedDayItems =
    $derived(selectedDateKey && dailyBuckets[selectedDateKey] ? dailyBuckets[selectedDateKey] : [])
  $effect(() => {
    mobileWeekStart = selectedDateKey ? startOfWeek(Date.parse(selectedDateKey)) : mobileWeekStart
  })
  let mobileWeekDays = $derived(Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mobileWeekStart)
    d.setDate(d.getDate() + i)
    const ts = d.getTime()
    return { key: dayKey(ts), label: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }) }
  }))
  $effect(() => {
    if (shareItem && shareCanvas && $settings.theme) {
      refreshSharePreview(shareItem, shareCanvas, {
        renderMode: shareRenderMode,
        showReps: shareShowReps,
        showWork: shareShowWork,
        showSets: shareShowSets,
        showDividers: shareShowDividers,
        showTagPills: shareShowTagPills,
        showNoise: shareShowNoise,
        colorCodeRests: shareColorCodeRests,
        showBadge: shareShowBadge,
        highlights: shareHighlightEnabled ? shareHighlights : undefined
      }, shareShowHrBlock)
    }
  })
</script>

{#snippet sessionCard(item: CompletedWorkout)}
    {const totals = $derived(computeTotals(item))}
    {const isExpanded = $derived(editingId === item.id || expanded[item.id])}
    {const summary = $derived(indexed(item).summary())}
    <article class="card" {@attach fromAction(observeHr, () => item.id)} id={`cw-${item.id}`} inert={editingId === item.id && editSaving} aria-busy={editingId === item.id && editSaving}>
      <div class="card-header two-col">
        <div class="header-left">
          {#if editingId === item.id}
            <input
              class="title-input"
              bind:value={editTitle}
              placeholder="Workout title"
            />
          {:else}
            <h3>{item.title || 'Workout'}</h3>
          {/if}
          <div class="meta-row">
            <span class="muted small">{formatDate(item.started_at || item.created_at)}</span>
            {#if item.duration_s}
              <span class="badge subtle">{formatDuration(item.duration_s)}</span>
            {/if}
            {#if item.tags?.length}
              <div class="tag-row inline">
                {#each item.tags as tag}
                  <span class="tag-chip selected">{tag}</span>
                {/each}
              </div>
            {/if}
          </div>
        </div>
        <div class="header-right">
          <div class="summary-chips">
            <span class="chip">{totals.totalSets || '-'} set{totals.totalSets === 1 ? '' : 's'}</span>
            <span class="chip">{totals.totalReps || '-'} rep{totals.totalReps === 1 ? '' : 's'}</span>
            <span class="chip">{formatShort(totals.totalWorkSeconds) || '-'} work</span>
            {#if item.rpe}<span class="chip">RPE {item.rpe}</span>{/if}
          </div>
            {#if hrSummary[item.id]}
              <div class="hr-card">
                <div class="hr-card-top">
                  <span class="hr-label">HR</span>
                  <div class="hr-stats">
                    {#if hrSummary[item.id].avgHr}<span>Avg {hrSummary[item.id].avgHr} bpm</span>{/if}
                    {#if hrSummary[item.id].maxHr}<span>Max {hrSummary[item.id].maxHr} bpm</span>{/if}
                  </div>
                </div>
              {#if hrDetails[item.id]?.samples && hrDetails[item.id]?.samples?.length}
                {#key hrDetails[item.id]?.samples}
                  {const s = $derived(hrDetails[item.id]?.samples ?? [])}
                  {const maxT = $derived(Math.max(...s.map((p) => p.t), 1))}
                  {const minHrRaw = $derived(Math.min(...s.map((p) => p.hr)))}
                  {const maxHrRaw = $derived(Math.max(...s.map((p) => p.hr)))}
                  {const padding = $derived(Math.max(8, Math.round((maxHrRaw - minHrRaw) * 0.15)))}
                  {const minHr = $derived(minHrRaw - padding)}
                  {const maxHr = $derived(maxHrRaw + padding)}
                  {const avgLine = $derived(hrSummary[item.id].avgHr ?? null)}
                  {const maxPoint = $derived(s.reduce((acc, p) => (p.hr > acc.hr ? p : acc), s[0] ?? { t: 0, hr: 0 }))}
                  <svg
                    class="hr-spark"
                    viewBox="0 0 320 120"
                    preserveAspectRatio="none"
                    style:--hr-spark-bg={hrSparkColors.bg}
                    style:--hr-spark-border={hrSparkColors.border}
                    style:--hr-spark-line={hrSparkColors.line}
                    style:--hr-spark-avg={hrSparkColors.avg}
                    style:--hr-spark-max={hrSparkColors.max}
                  >
                    {#if avgLine}
                      <line
                        class="avg-line"
                        x1="0"
                        x2="320"
                        y1={120 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        y2={120 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        stroke-dasharray="4 4"
                        stroke-width="1.25"
                      />
                    {/if}
                    <polyline
                      class="hr-line"
                      fill="none"
                      stroke-width="2"
                      points={s
                        .map((p) => {
                          const x = (p.t / maxT) * 320
                          const y = 120 - ((p.hr - minHr) / Math.max(1, maxHr - minHr)) * 120
                          return `${x},${y}`
                        })
                        .join(' ')}
                    />
                    {#if s.length}
                      <circle
                        class="hr-max"
                        cx={(maxPoint.t / maxT) * 320}
                        cy={120 - ((maxPoint.hr - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        r="5"
                      />
                    {/if}
                  </svg>
              {/key}
              {/if}
            </div>
          {/if}
        </div>
      </div>
      {#if editingId !== item.id}
        {@render sessionActions(item, !!isExpanded)}
      {/if}
      {#if !isExpanded}
        {#if summary.blocks.length}
          <SessionBlocks blocks={summary.blocks} />
        {:else if summary.text}
          <div class="compact-summary">
            {#each summary.text.split('\n') as line}
              <div class="summary-line">{line}</div>
            {/each}
          </div>
        {/if}
      {/if}
      {#if editingId === item.id}
        <details class="session-edit-details">
          <summary>Session details <span class="muted small">Date, duration, notes and tags</span></summary>
          <div class="meta-edit">
          <label>
            <span class="muted small">Started at</span>
            <input type="datetime-local" bind:value={editStartedAt} />
          </label>
          <label>
            <span class="muted small">Finished at</span>
            <input type="datetime-local" bind:value={editFinishedAt} />
          </label>
          <label>
            <span class="muted small">Duration (minutes)</span>
            <input
              type="number"
              min="0"
              step="1"
              inputmode="numeric"
              enterkeyhint="next"
              bind:value={editDurationMinutes}
              placeholder="auto"
            />
          </label>
          <label>
            <span class="muted small">Session RPE</span>
            <input
              type="number"
              min="1"
              max="10"
              step="1"
              inputmode="numeric"
              enterkeyhint="next"
              bind:value={editRpe}
              placeholder="1-10"
            />
          </label>
            <label class="notes-field">
              <span class="muted small">Notes</span>
              <div class="notes-field__row">
                <button class="ghost small" type="button" onclick={() => openNotesEditor(item)}>Open editor</button>
              </div>
              {#if editNotes.trim()}
                <div class="notes-field__preview markdown collapsed">
                  {@html renderMarkdownToHtml(editNotes)}
                </div>
              {:else}
                <p class="muted tiny">No notes yet.</p>
              {/if}
            </label>
          <label class="tags-field">
            <span class="muted small">Tags</span>
            <div class="tag-editor">
              {#each editTags as tag}
                <span class="tag-chip selected">
                  {tag}
                  <button class="ghost icon-btn" aria-label="Remove tag" onclick={() => removeTag(tag)}>
                    ×
                  </button>
                </span>
              {/each}
              <div class="tag-input-wrap">
                <input
                  type="text"
                  placeholder="Add tag"
                  bind:value={newTagInput}
                  onkeydown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      addTag()
                    }
                  }}
                />
                <button class="ghost small" type="button" onclick={addTag}>Add</button>
              </div>
            </div>
          </label>
        </div>
        </details>
        {:else}
          {#if item.notes}
            {const noteOpen = $derived(notesExpanded[item.id] ?? isExpanded)}
            <div class="notes-block">
              <div class="notes-block__head">
                <span class="muted small">Notes</span>
                <div class="notes-block__actions">
                  <button
                    class="ghost small icon-btn"
                    type="button"
                    aria-label={noteOpen ? 'Collapse notes' : 'Expand notes'}
                    onclick={() => toggleNotesExpanded(item.id, isExpanded)}
                  >
                    {#if noteOpen}▲{:else}▼{/if}
                  </button>
                  <button class="ghost small" type="button" onclick={() => openNotesEditor(item)}>
                    Edit notes
                  </button>
                </div>
              </div>
              <div class={['notes-markdown markdown', { collapsed: !noteOpen }]}>
                {@html renderMarkdownToHtml(item.notes ?? '')}
              </div>
            </div>
          {/if}
        {/if}
      {#if editingId === item.id}
        <div class="sets">
          <LiftFeedback entries={editSets}
            onChange={(id,quality)=>editSets=editSets.map(row=>reviewedEntry(row,id,quality))} />
          {#each editSets as set, idx}
            <HistorySetEditor {set} index={idx} last={idx === editSets.length - 1}
              onChange={(changes) => updateSetField(idx, changes)}
              onCopy={() => copySet(idx)} onMove={(delta) => moveSet(idx, delta)}
              onRemove={() => requestDeleteSet(idx)} />
          {/each}
          <div class="add-row">
            <button class="ghost" onclick={() => addSet('work')}>Add work set</button>
            <button class="ghost" onclick={() => addSet('rest')}>Add rest</button>
            <button class="ghost" onclick={() => addSet('transition')}>Add transition</button>
          </div>
        </div>
        <div class="actions">
          <button
            class="ghost"
            onclick={() => {
              uploadTargetId = item.id
              if (fileInputEl) fileInputEl.click()
            }}
          >
            {hrAttached[item.id] ? 'Replace HR file' : 'Attach HR file'}
            {#if hrAttached[item.id]}<span class="hr-badge">Attached</span>{/if}
          </button>
          {#if hrAttached[item.id] || hrSummary[item.id]}
            <button class="ghost danger" onclick={() => requestRemoveHrFile(item.id)}>Remove HR file</button>
          {/if}
          <button
            class="danger destructive"
            aria-label="Delete session"
            onclick={() => (confirmDeleteId = item.id)}
          >
            <i class="ri-delete-bin-6-line"></i>
          </button>
        </div>
      {:else}
  {#if isExpanded}
    {#if item.notes}
      <p class="muted small">Notes: {item.notes}</p>
    {/if}
          <div class="sets">
            {#each item.sets as set, idx}
              {const isRest = $derived(set.type && set.type !== 'work')}
              <div class={['set-row view-row', { 'rest-row': isRest }]}>
                {#if isRest}
                  <span class="muted small rest-label">
                    Rest {set.duration_s ? `(${formatDuration(set.duration_s)})` : ''}
                  </span>
                {:else}
                  <span class="muted small">{set.round_label ?? 'Round'}</span>
                  <strong>{set.set_label ?? `Set ${idx + 1}`}</strong>
                  <span class="muted small">
                    {set.duration_s ? formatDuration(set.duration_s) : ''}
                  </span>
                  <span>{set.reps ?? '-'}</span>
                  {#if set.weight}
                    <span class="muted small">@ {set.weight}</span>
                  {:else}
                    <span></span>
                  {/if}
                  {#if set.rpe}
                    <span class="muted small">RPE {set.rpe}</span>
                  {:else}
                    <span></span>
                  {/if}
                {/if}
              </div>
            {/each}
          </div>

          {#if uploadStatus[item.id]}
            <p class="muted small">{uploadStatus[item.id]}</p>
          {:else if hrAttached[item.id]}
            <p class="muted small">HR file attached</p>
          {/if}
        {/if}
      {/if}
    </article>
{/snippet}

{#snippet sessionActions(item: CompletedWorkout, isExpanded: boolean)}
  <div class="card-actions-row">
    <button class="ghost details-toggle" aria-expanded={isExpanded} onclick={() => toggleExpanded(item.id, !isExpanded)}>
      <i aria-hidden="true" class={isExpanded ? "ri-arrow-up-s-line" : "ri-arrow-down-s-line"}></i>
      {isExpanded ? 'Hide details' : 'Details'}
    </button>
    <button class="ghost" onclick={() => startEdit(item)}><i aria-hidden="true" class="ri-pencil-line"></i> Edit</button>
    <button class="ghost" type="button" onclick={() => openNotesEditor(item)}><i aria-hidden="true" class="ri-file-text-line"></i> Notes</button>
    <ActionMenu context={item.title || 'Workout'}>
      <button type="button" onclick={() => {
        shareCard = prepareShareCard(item, formatDate(item.started_at || item.created_at))
        shareHighlights = new Set()
        shareItem = item
        shareShowReps = true
        shareShowWork = true
        shareShowSets = true
      }}>Share</button>
      <button type="button" onclick={() => openCompareModal(item)}>Compare</button>
      <button type="button" onclick={() => duplicateLog(item)}>Log again</button>
      <button type="button" onclick={() => copySummary(item)}>Copy full log</button>
      <button type="button" onclick={() => copyCompactSummary(item)}>Copy summary</button>
      <button type="button" onclick={() => copyCsv(item)}>Copy CSV</button>
      {#if item.has_wod}
        <a href={'/wod?completed=' + encodeURIComponent(item.id)}>Open as WOD</a>
      {/if}
      {#if item.workout_id}
        <button type="button" onclick={() => loadInTimer(item)}>Start workout</button>
        <button type="button" onclick={() => loadInBigPicture(item)}>Big Picture</button>
      {/if}
      {#if hrSummary[item.id]}
        <button type="button" onclick={() => openIntervalsModal(item)}>Intervals</button>
      {/if}
      <button type="button" onclick={() => {
        uploadTargetId = item.id
        fileInputEl?.click()
      }}>{hrAttached[item.id] ? 'Replace HR file' : 'Attach HR file'}</button>
      {#if hrAttached[item.id] || hrSummary[item.id]}
        <button class="danger" type="button" onclick={() => requestRemoveHrFile(item.id)}>Remove HR file</button>
      {/if}
      <button class="danger" type="button" onclick={() => (confirmDeleteId = item.id)}>Delete session</button>
    </ActionMenu>
  </div>
{/snippet}

<div class={['history-page', { editing: editingId !== null }]}>
  <header class="history-heading route-heading">
    <h1>History</h1>
    <div class="history-tools">
      <button class="primary" onclick={createEmptyCompletedWorkout} disabled={loading}><i class="ri-add-line" aria-hidden="true"></i> Log workout</button>
      <ActionMenu label="Tools" context="History">
        <a href="/wod">Build next WOD</a>
        <button type="button" onclick={() => (templateModalOpen = true)}>Log from template</button>
        {#if items.length}
          <button type="button" onclick={() => (insightsModalOpen = true)}>Insights</button>
        {/if}
        <button type="button" onclick={() => (window.location.href = '/interval-analysis')}>Interval analysis</button>
      </ActionMenu>
    </div>
  </header>

  {#if loading}
    <p>Loading…</p>
  {:else if error}
    <p class="error">{error}</p>
  {:else if items.length === 0}
    <div class="empty-state"><i class="ri-history-line" aria-hidden="true"></i><h2>Your history starts here</h2><p>Finish a workout or log a session you have already completed.</p><button class="primary" onclick={() => templateModalOpen = true}>Log from template</button></div>
  {:else}
    <div class="history-filter-bar">
      <div class="filter-search-row">
        <label class="search-field"><i class="ri-search-line" aria-hidden="true"></i>
          <input type="search" placeholder="Search your sessions" aria-label="Search history" bind:value={searchTerm} />
        </label>
        <button class="ghost filter-toggle" type="button" aria-expanded={filtersOpen} aria-controls="history-filters" onclick={() => filtersOpen = !filtersOpen}>
          <i class="ri-equalizer-line" aria-hidden="true"></i> Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
        </button>
        <div class="view-toggle" aria-label="History view">
          <button class={{ active: viewMode === 'list' }} aria-pressed={viewMode === 'list'} onclick={() => (viewMode = 'list')}>List</button>
          <button class={{ active: viewMode === 'calendar' }} aria-pressed={viewMode === 'calendar'} onclick={() => (viewMode = 'calendar')}>Calendar</button>
        </div>
      </div>
      <div id="history-filters" class={['filter-options', { open: filtersOpen }]}>
        <label>Date range
          <select bind:value={dateFilter} aria-label="Date range"><option value="all">All time</option><option value="7">Past 7 days</option><option value="30">Past 30 days</option></select>
        </label>
        <label>Sort by
          <select bind:value={sortBy} aria-label="Sort sessions">
            <option value="dateDesc">Newest first</option><option value="dateAsc">Oldest first</option>
            <option value="durationDesc">Longest duration</option><option value="durationAsc">Shortest duration</option>
            <option value="hrDesc">Highest avg HR</option><option value="rpeDesc">Highest RPE</option>
          </select>
        </label>
        <label class="inline-filter"><input type="checkbox" bind:checked={filterHasHr} /> Has heart rate</label>
        {#if availableTags.length}
          <div class="tag-filter" aria-label="Filter by tag">
            {#each availableTags as tag}<button class={['tag-chip', { selected: selectedTags.includes(tag) }]} type="button" aria-pressed={selectedTags.includes(tag)} onclick={() => toggleFilterTag(tag)}>{tag}</button>{/each}
          </div>
        {/if}
      </div>
      <div class="filter-result">
        <span>{visibleItems.length} of {items.length} session{items.length === 1 ? '' : 's'}</span>
        {#if activeFilterCount || searchTerm}<button class="ghost small" type="button" onclick={clearFilters}>Clear filters</button>{/if}
      </div>
    </div>

    {#if viewMode === 'calendar'}
      <section class="calendar-shell" bind:this={calendarShellEl} role="presentation" onmouseleave={() => setHoverWorkout(null)}>
        <div class="week-head mobile-only">
          <div class="month-nav">
            <button class="ghost" onclick={() => shiftWeek(-1)}>←</button>
            <strong>{weekLabel(mobileWeekStart)}</strong>
            <button class="ghost" onclick={() => shiftWeek(1)}>→</button>
          </div>
          <p class="muted small">
            Showing {mobileWeekDays.reduce((total, day) => total + (dailyBuckets[day.key]?.length ?? 0), 0)} sessions this week (filters applied).
          </p>
        </div>
        <div class="week-list mobile-only">
          {#each mobileWeekDays as dayInfo}
            {const itemsForDay = $derived(dailyBuckets[dayInfo.key] ?? [])}
            <button
              type="button"
              class={['week-row', { active: selectedDateKey === dayInfo.key }]}
              onclick={() => selectDate(dayInfo.key)}
            >
              <div class="week-row__label">
                <span class="week-row__day">{dayInfo.label}</span>
                {#if itemsForDay.length}
                  <span class="week-row__count">{itemsForDay.length}</span>
                {/if}
              </div>
              {#if itemsForDay.length}
                <div class="week-row__items">
                  {#each itemsForDay as it}
                    {const dur = $derived(it.duration_s || 0)}
                    {const hrTag = $derived(hrAttached[it.id] || hrSummary[it.id])}
                    <div class="week-row__item">
                      <span class="dot" style={`opacity:${Math.min(1, dur / 3600 + 0.3)}`}></span>
                      <span class="week-row__title">{it.title || 'Workout'}</span>
                      <div class="week-row__meta">
                        <span class="day-row-badge">{dur ? formatShort(dur) : '-'}</span>
                        {#if hrTag}<span class="day-row-hr">HR</span>{/if}
                      </div>
                    </div>
                  {/each}
                </div>
              {:else}
                <p class="muted tiny">No workouts</p>
              {/if}
            </button>
          {/each}
        </div>

        <div class="calendar-head">
          <div class="month-nav">
            <button class="ghost" onclick={() => moveMonth(-1)}>←</button>
            <strong>{monthLabel(calendarMonth)}</strong>
            <button class="ghost" onclick={() => moveMonth(1)}>→</button>
          </div>
          <p class="muted small">
            Showing {monthItems.length} session{monthItems.length === 1 ? '' : 's'} in this month (filters applied).
          </p>
        </div>
        <div class="calendar-grid">
          <div class="dow">Mon</div>
          <div class="dow">Tue</div>
          <div class="dow">Wed</div>
          <div class="dow">Thu</div>
          <div class="dow">Fri</div>
          <div class="dow">Sat</div>
          <div class="dow">Sun</div>
          {#each Array(startOfMonthWeekday(calendarMonth)).fill(0) as _}
            <div class="day empty"></div>
          {/each}
          {#each Array(daysInMonth(calendarMonth)).fill(0).map((_, i) => i + 1) as day}
            {const key = $derived(dayKey(new Date(new Date(calendarMonth).getFullYear(), new Date(calendarMonth).getMonth(), day).getTime()))}
            {const itemsForDay = $derived(dailyBuckets[key] ?? [])}
            {const colIndex = $derived((startOfMonthWeekday(calendarMonth) + day - 1) % 7)}
            <button
              type="button"
              class={['day', { active: selectedDateKey === key }]}
              onclick={() => selectDate(key)}
              onmouseenter={(event) =>
                setHoverWorkout(
                  itemsForDay[0] ?? null,
                  colIndex >= 4 ? 'right' : 'left',
                  event.currentTarget as HTMLElement
                )
              }
              aria-pressed={selectedDateKey === key}
            >
              <div class="day-top">
                <span class="day-num">{day}</span>
                {#if itemsForDay.length}
                  <span class="day-count">{itemsForDay.length}</span>
                {/if}
              </div>
              {#if itemsForDay.length}
                <div class="day-list">
                {#each itemsForDay as it}
                  {const dur = $derived(it.duration_s || 0)}
                  {const hrTag = $derived(hrAttached[it.id] || hrSummary[it.id])}
                  <div
                    class="day-row"
                    title={`${it.title || 'Workout'}${dur ? ` · ${formatShort(dur)}` : ''}${hrTag ? ' · HR attached' : ''}`}
                    onmouseenter={(event) =>
                      setHoverWorkout(it, colIndex >= 4 ? 'right' : 'left', event.currentTarget as HTMLElement)
                    }
                    role="presentation"
                  >
                    <span class="dot" style={`opacity:${Math.min(1, dur / 3600 + 0.3)}`}></span>
                    <div class="day-row-body">
                      <span class="day-row-title">{it.title || 'Workout'}</span>
                      <div class="day-row-meta">
                        <span class="day-row-badge">{dur ? formatShort(dur) : '-'}</span>
                        {#if hrTag}<span class="day-row-hr">HR</span>{/if}
                      </div>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          </button>
        {/each}
      </div>
      {#if hoverWorkout}
        <div
          class={['hover-card', { visible: !!hoverWorkout, left: hoverAlignX === 'left', right: hoverAlignX === 'right', above: hoverAlignY === 'above', below: hoverAlignY === 'below' }]}
          style={`left:${hoverLeft}px; top:${hoverTop}px;`}
        >
          <div class="hover-head">
            <div>
              <p class="eyebrow">Preview</p>
              <h4>{hoverWorkout.title || 'Workout'}</h4>
              <p class="muted tiny">
                {formatDate(hoverWorkout.started_at || hoverWorkout.created_at)}
                {#if hoverTotals}
                  · {formatShort(hoverTotals.totalWorkSeconds)}
                {/if}
              </p>
              {#if hoverWorkout.tags?.length}
                <div class="tag-row">
                  {#each hoverWorkout.tags.slice(0, 3) as tag}
                    <span class="tag-chip">{tag}</span>
                  {/each}
                  {#if hoverWorkout.tags.length > 3}
                    <span class="tag-chip muted">+{hoverWorkout.tags.length - 3}</span>
                  {/if}
                </div>
              {/if}
              {#if hrSummary[hoverWorkout.id]}
                <div class="hr-card hover-hr">
                  <div class="hr-card-top">
                    <span class="muted tiny">HR</span>
                    <div class="hr-stats">
                      <span>Avg {hrSummary[hoverWorkout.id].avgHr ?? '–'} bpm</span>
                      <span>Max {hrSummary[hoverWorkout.id].maxHr ?? '–'} bpm</span>
                    </div>
                  </div>
                  {#if hrDetails[hoverWorkout.id]?.samples?.length}
                    {#key hrDetails[hoverWorkout.id]?.samples}
                      {const s = $derived(hrDetails[hoverWorkout.id]?.samples ?? [])}
                      {const maxT = $derived(Math.max(...s.map((p) => p.t), 1))}
                      {const minHrRaw = $derived(Math.min(...s.map((p) => p.hr)))}
                      {const maxHrRaw = $derived(Math.max(...s.map((p) => p.hr)))}
                      {const padding = $derived(Math.max(8, Math.round((maxHrRaw - minHrRaw) * 0.15)))}
                      {const minHr = $derived(minHrRaw - padding)}
                      {const maxHr = $derived(maxHrRaw + padding)}
                      {const avgLine = $derived(hrSummary[hoverWorkout.id].avgHr ?? null)}
                      {const maxPoint = $derived(s.reduce((acc, p) => (p.hr > acc.hr ? p : acc), s[0] ?? { t: 0, hr: 0 }))}
                      <svg
                        class="hr-spark hover-spark"
                        viewBox="0 0 260 90"
                        preserveAspectRatio="none"
                        style:--hr-spark-bg={hrSparkColors.bg}
                        style:--hr-spark-border={hrSparkColors.border}
                        style:--hr-spark-line={hrSparkColors.line}
                        style:--hr-spark-avg={hrSparkColors.avg}
                        style:--hr-spark-max={hrSparkColors.max}
                      >
                        {#if avgLine}
                          <line
                            class="avg-line"
                            x1="0"
                            x2="260"
                            y1={90 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 90}
                            y2={90 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 90}
                            stroke-dasharray="4 4"
                            stroke-width="1.1"
                          />
                        {/if}
                        <polyline
                          class="hr-line"
                          fill="none"
                          stroke-width="2"
                          points={s
                            .map((p) => {
                              const x = (p.t / maxT) * 260
                              const y = 90 - ((p.hr - minHr) / Math.max(1, maxHr - minHr)) * 90
                              return `${x},${y}`
                            })
                            .join(' ')}
                        />
                        {#if s.length}
                          <circle
                            class="hr-max"
                            cx={(maxPoint.t / maxT) * 260}
                            cy={90 - ((maxPoint.hr - minHr) / Math.max(1, maxHr - minHr)) * 90}
                            r="4.5"
                          />
                        {/if}
                      </svg>
                    {/key}
                  {/if}
                </div>
              {/if}
            </div>
          </div>
          {#if hoverSummary.length}
            <SessionBlocks blocks={hoverSummary} compact />
          {/if}
        </div>
      {/if}
    </section>
      <div class="calendar-detail" bind:this={dayDetailEl}>
        {#if selectedDayItems.length === 0}
          <p class="muted small">Select a day to view sessions.</p>
        {:else}
          <h4>
            {selectedDateKey}
            <span class="muted small">({selectedDayItems.length} session{selectedDayItems.length === 1 ? '' : 's'})</span>
          </h4>
          <div class="list compact-list">
            {#each selectedDayItems as item (item.id)}
              {@render sessionCard(item)}
            {/each}
          </div>
        {/if}
      </div>
    {:else if visibleItems.length === 0}
      <div class="empty-state"><h2>No matching sessions</h2><p>Try a different search or clear your filters.</p><button class="ghost" onclick={clearFilters}>Clear filters</button></div>
    {:else}
      <div class="list">
        {#each visibleItems as item (item.id)}
        {@render sessionCard(item)}
      {/each}
      </div>
    {/if}
  {/if}

  {#if compareModalOpen && compareSource}
    {const srcTotals = $derived(compareSourceTotals ?? ensureCompareTotals(compareSource))}
    {const srcSummary = $derived(indexed(compareSource).summary())}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeCompareModal}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeCompareModal()}
    ></div>
    <div class="compare-modal" role="dialog" aria-modal="true" aria-label="Compare workouts" {@attach modal(() => ({ onClose: closeCompareModal }))}>
      <header class="compare-head">
        <div>
          <p class="eyebrow">Compare workouts</p>
          <h3>{compareSource.title || 'Workout'}</h3>
          <p class="muted tiny">
            {formatDate(compareSource.started_at || compareSource.created_at)}
            {#if compareSource.duration_s} · {formatShort(compareSource.duration_s)}{/if}
            {#if compareSource.rpe} · RPE {compareSource.rpe}{/if}
            {#if hrSummary[compareSource.id]}
              · HR {hrSummary[compareSource.id].avgHr ?? '-'} / {hrSummary[compareSource.id].maxHr ?? '-'}
            {/if}
          </p>
        </div>
        <div class="compare-head__actions">
          <button class="ghost small" onclick={swapCompareSides} disabled={!compareTarget}>
            Swap sides
          </button>
          <button class="ghost small" onclick={closeCompareModal} aria-label="Close">✕</button>
        </div>
      </header>
      <div class="compare-top">
        <div class="compare-card">
          <div class="summary-chips">
            <span class="chip">{srcTotals.totalSets || '-'} set{srcTotals.totalSets === 1 ? '' : 's'}</span>
            <span class="chip">{srcTotals.totalReps || '-'} rep{srcTotals.totalReps === 1 ? '' : 's'}</span>
            <span class="chip">{formatShort(srcTotals.totalWorkSeconds) || '-'} work</span>
            {#if srcTotals.tonnage}<span class="chip">{formatTonnage(srcTotals.tonnage)} load</span>{/if}
            {#if compareSource.rpe}<span class="chip">RPE {compareSource.rpe}</span>{/if}
          </div>
          {#if srcSummary.blocks.length}
            <SessionBlocks blocks={srcSummary.blocks} />
          {/if}
        </div>
        <div class="compare-suggestions">
          <div class="compare-suggestions__head">
            <div>
              <p class="eyebrow">Similar sessions</p>
              <p class="muted tiny">Ranked by labels, tags, load, and duration.</p>
            </div>
            {#if compareError}<span class="error tiny">{compareError}</span>{/if}
          </div>
          {#if compareLoading}
            <p class="muted">Loading suggestions…</p>
          {:else if compareSuggestions.length === 0}
            <p class="muted small">No suggestions yet.</p>
          {:else}
            <div class="suggestion-list">
              {#each compareSuggestions as suggestion}
                {const t = $derived(suggestion.totals ?? ensureCompareTotals(suggestion.workout))}
                <article class="suggestion-card">
                  <div class="suggestion-top">
                    <div>
                      <strong>{suggestion.workout.title || 'Workout'}</strong>
                      <p class="muted tiny">
                        {formatDate(suggestion.workout.started_at || suggestion.workout.created_at)}
                      </p>
                    </div>
                    <span
                      class="score-pill"
                      title={suggestion.reasons?.length ? suggestion.reasons.join(' · ') : 'Similarity score'}
                    >
                      {suggestion.score.toFixed(2)}
                    </span>
                  </div>
                  <div class="summary-chips">
                    <span class="chip">{t.totalSets || '-'} set{t.totalSets === 1 ? '' : 's'}</span>
                    <span class="chip">{t.totalReps || '-'} rep{t.totalReps === 1 ? '' : 's'}</span>
                    <span class="chip">{formatShort(t.totalWorkSeconds) || '-'} work</span>
                    {#if t.tonnage}<span class="chip">{formatTonnage(t.tonnage)} load</span>{/if}
                    {#if suggestion.workout.rpe}<span class="chip">RPE {suggestion.workout.rpe}</span>{/if}
                  </div>
                  <div class="mini-buttons">
                    <button class="primary small" onclick={() => chooseCompareTarget(suggestion.workout, suggestion.totals)}>
                      Compare this
                    </button>
                  </div>
                </article>
              {/each}
            </div>
          {/if}
        </div>
      </div>
      <div class="manual-compare">
        <div class="manual-head">
          <p class="eyebrow">Pick any session</p>
          <input
            type="text"
            placeholder="Search by title, tag, or label"
            bind:value={compareSearch}
          />
        </div>
        {#if compareManualOptions.length}
          <div class="manual-list">
            {#each compareManualOptions as it}
              {const t = $derived(ensureCompareTotals(it))}
              <button class="manual-row" onclick={() => chooseCompareTarget(it, t)}>
                <div class="manual-row__body">
                  <strong>{it.title || 'Workout'}</strong>
                  <p class="muted tiny">
                    {formatDate(it.started_at || it.created_at)}
                    {#if it.duration_s} · {formatShort(it.duration_s)}{/if}
                  </p>
                </div>
                <div class="summary-chips">
                  <span class="chip">{t.totalSets || '-'} set{t.totalSets === 1 ? '' : 's'}</span>
                  <span class="chip">{t.totalReps || '-'} rep{t.totalReps === 1 ? '' : 's'}</span>
                  {#if t.totalWorkSeconds}<span class="chip">{formatShort(t.totalWorkSeconds)}</span>{/if}
                </div>
              </button>
            {/each}
          </div>
        {:else}
          <p class="muted small">No matching sessions.</p>
        {/if}
      </div>
      {#if compareTarget}
        {const tgtSummary = $derived(indexed(compareTarget).summary())}
        {const tgtTotals = $derived(compareTargetTotals ?? ensureCompareTotals(compareTarget))}
        {const deltaSets = $derived(formatDelta(srcTotals.totalSets, tgtTotals.totalSets))}
        {const deltaReps = $derived(formatDelta(srcTotals.totalReps, tgtTotals.totalReps))}
        {const deltaWork = $derived(formatDelta(srcTotals.totalWorkSeconds, tgtTotals.totalWorkSeconds))}
        {const deltaLoad = $derived(formatDelta(srcTotals.tonnage, tgtTotals.tonnage))}
        {const deltaAvgWeight = $derived(formatDelta(srcTotals.avgWeight, tgtTotals.avgWeight))}
        {const deltaDuration = $derived(formatDelta(compareSource.duration_s, compareTarget.duration_s))}
        {const deltaRpe = $derived(formatDelta(compareSource.rpe, compareTarget.rpe))}
        {const srcHr = $derived(hrDetails[compareSource.id] ?? hrSummary[compareSource.id])}
        {const tgtHr = $derived(hrDetails[compareTarget.id] ?? hrSummary[compareTarget.id])}
        {const deltaAvgHr = $derived(formatDelta(srcHr?.avgHr, tgtHr?.avgHr))}
        {const deltaMaxHr = $derived(formatDelta(srcHr?.maxHr, tgtHr?.maxHr))}
        {const sharedHrRange = $derived(compareHrSharedScale
          ? computeHrSharedRange(hrDetails[compareSource.id]?.samples, hrDetails[compareTarget.id]?.samples)
          : null)}
        <div class="compare-results" bind:this={compareResultsEl}>
          <div class="compare-metrics">
            <div class="metric-row">
              <div class="metric-label">Sets</div>
              <div class="metric-values">
                <span class="metric-target">{tgtTotals.totalSets ?? '-'}</span>
                <span class={['metric-arrow', { up: Number(deltaSets) > 0, down: Number(deltaSets) < 0 }]}>→</span>
                <span class="metric-source">{srcTotals.totalSets ?? '-'}</span>
                {#if deltaSets}
                  <span class={['delta', { up: Number(deltaSets) > 0, down: Number(deltaSets) < 0 }]}>
                    {deltaSets}
                  </span>
                {/if}
              </div>
            </div>
            <div class="metric-row">
              <div class="metric-label">Reps</div>
              <div class="metric-values">
                <span class="metric-target">{tgtTotals.totalReps ?? '-'}</span>
                <span class={['metric-arrow', { up: Number(deltaReps) > 0, down: Number(deltaReps) < 0 }]}>→</span>
                <span class="metric-source">{srcTotals.totalReps ?? '-'}</span>
                {#if deltaReps}
                  <span class={['delta', { up: Number(deltaReps) > 0, down: Number(deltaReps) < 0 }]}>
                    {deltaReps}
                  </span>
                {/if}
              </div>
            </div>
            <div class="metric-row">
              <div class="metric-label">Work time</div>
              <div class="metric-values">
                <span class="metric-target">{formatShort(tgtTotals.totalWorkSeconds) || '-'}</span>
                <span class={['metric-arrow', { up: Number(deltaWork) > 0, down: Number(deltaWork) < 0 }]}>→</span>
                <span class="metric-source">{formatShort(srcTotals.totalWorkSeconds) || '-'}</span>
                {#if deltaWork}
                  <span class={['delta', { up: Number(deltaWork) > 0, down: Number(deltaWork) < 0 }]}>
                    {deltaWork}
                  </span>
                {/if}
              </div>
            </div>
            <div class="metric-row">
              <div class="metric-label">Load</div>
              <div class="metric-values">
                <span class="metric-target">{formatTonnage(tgtTotals.tonnage)}</span>
                <span class={['metric-arrow', { up: Number(deltaLoad) > 0, down: Number(deltaLoad) < 0 }]}>→</span>
                <span class="metric-source">{formatTonnage(srcTotals.tonnage)}</span>
                {#if deltaLoad}
                  <span class={['delta', { up: Number(deltaLoad) > 0, down: Number(deltaLoad) < 0 }]}>
                    {deltaLoad}
                  </span>
                {/if}
              </div>
            </div>
            <div class="metric-row">
              <div class="metric-label">Avg weight</div>
              <div class="metric-values">
                <span class="metric-target">{tgtTotals.avgWeight ? tgtTotals.avgWeight.toFixed(1) : '-'}</span>
                <span class={['metric-arrow', { up: Number(deltaAvgWeight) > 0, down: Number(deltaAvgWeight) < 0 }]}>→</span>
                <span class="metric-source">{srcTotals.avgWeight ? srcTotals.avgWeight.toFixed(1) : '-'}</span>
                {#if deltaAvgWeight}
                  <span class={['delta', { up: Number(deltaAvgWeight) > 0, down: Number(deltaAvgWeight) < 0 }]}>
                    {deltaAvgWeight}
                  </span>
                {/if}
              </div>
            </div>
            <div class="metric-row">
              <div class="metric-label">Duration</div>
              <div class="metric-values">
                <span class="metric-target">{compareTarget.duration_s ? formatDuration(compareTarget.duration_s) : '-'}</span>
                <span class={['metric-arrow', { up: Number(deltaDuration) > 0, down: Number(deltaDuration) < 0 }]}>→</span>
                <span class="metric-source">{compareSource.duration_s ? formatDuration(compareSource.duration_s) : '-'}</span>
                {#if deltaDuration}
                  <span class={['delta', { up: Number(deltaDuration) > 0, down: Number(deltaDuration) < 0 }]}>
                    {deltaDuration}
                  </span>
                {/if}
              </div>
            </div>
            <div class="metric-row">
              <div class="metric-label">RPE</div>
              <div class="metric-values">
                <span class="metric-target">{compareTarget.rpe ?? '-'}</span>
                <span class={['metric-arrow', { up: Number(deltaRpe) > 0, down: Number(deltaRpe) < 0 }]}>→</span>
                <span class="metric-source">{compareSource.rpe ?? '-'}</span>
                {#if deltaRpe}
                  <span class={['delta', { up: Number(deltaRpe) > 0, down: Number(deltaRpe) < 0 }]}>
                    {deltaRpe}
                  </span>
                {/if}
              </div>
            </div>
            {#if srcHr || tgtHr}
              <div class="metric-row">
                <div class="metric-label">Avg HR</div>
                <div class="metric-values">
                  <span class="metric-target">{tgtHr?.avgHr ?? '-'}</span>
                  <span class={['metric-arrow', { up: Number(deltaAvgHr) > 0, down: Number(deltaAvgHr) < 0 }]}>→</span>
                  <span class="metric-source">{srcHr?.avgHr ?? '-'}</span>
                  {#if deltaAvgHr}
                    <span class={['delta', { up: Number(deltaAvgHr) > 0, down: Number(deltaAvgHr) < 0 }]}>
                      {deltaAvgHr}
                    </span>
                  {/if}
                </div>
              </div>
              <div class="metric-row">
                <div class="metric-label">Max HR</div>
                <div class="metric-values">
                  <span class="metric-target">{tgtHr?.maxHr ?? '-'}</span>
                  <span class={['metric-arrow', { up: Number(deltaMaxHr) > 0, down: Number(deltaMaxHr) < 0 }]}>→</span>
                  <span class="metric-source">{srcHr?.maxHr ?? '-'}</span>
                  {#if deltaMaxHr}
                    <span class={['delta', { up: Number(deltaMaxHr) > 0, down: Number(deltaMaxHr) < 0 }]}>
                      {deltaMaxHr}
                    </span>
                  {/if}
                </div>
              </div>
            {/if}
          </div>
          <div class="exercise-diffs">
            <div class="diff-head">
              <p class="eyebrow">Per-exercise differences</p>
              <p class="muted tiny">Exact label matches only.</p>
            </div>
            {#if compareExerciseDiffs.matched.length === 0 && compareExerciseDiffs.onlySource.length === 0 && compareExerciseDiffs.onlyTarget.length === 0}
              <p class="muted small">No comparable exercises.</p>
            {/if}
            {#if compareExerciseDiffs.matched.length}
              <div class="diff-list">
                {#each compareExerciseDiffs.matched as diff}
                  <div class="diff-row">
                    <div class="diff-label">{diff.label}</div>
                    <div class="diff-deltas">
                      {#if exerciseDeltaParts(diff).length}
                        <span class={['delta pill', { up: diff.deltaReps > 0 || diff.deltaWorkSeconds > 0 || diff.deltaTonnage > 0, down: diff.deltaReps < 0 || diff.deltaWorkSeconds < 0 || diff.deltaTonnage < 0 }]}>
                          {exerciseDeltaParts(diff).join(' · ')}
                        </span>
                      {/if}
                    </div>
                    <div class="diff-baseline">
                      <span class="chip subtle baseline target">
                        {diff.target.totalReps || 0} reps · {formatShort(diff.target.totalWorkSeconds) || '0s'}
                      </span>
                      <span class="chip subtle baseline source">
                        {diff.source.totalReps || 0} reps · {formatShort(diff.source.totalWorkSeconds) || '0s'}
                      </span>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
            {#if compareExerciseDiffs.onlySource.length || compareExerciseDiffs.onlyTarget.length}
              <div class="diff-unmatched">
                {#if compareExerciseDiffs.onlySource.length}
                  <div>
                    <p class="eyebrow">Only in source</p>
                    <div class="pill-list">
                      {#each compareExerciseDiffs.onlySource as it}
                        <span class="chip subtle">{it.label}</span>
                      {/each}
                    </div>
                  </div>
                {/if}
                {#if compareExerciseDiffs.onlyTarget.length}
                  <div>
                    <p class="eyebrow">Only in target</p>
                    <div class="pill-list">
                      {#each compareExerciseDiffs.onlyTarget as it}
                        <span class="chip subtle">{it.label}</span>
                      {/each}
                    </div>
                  </div>
                {/if}
              </div>
            {/if}
          </div>
          {#if (hrDetails[compareSource.id]?.samples?.length || hrDetails[compareTarget.id]?.samples?.length)}
            <div class="hr-shared-toggle">
              <label>
                <input type="checkbox" bind:checked={compareHrSharedScale} />
                Shared HR scale {#if sharedHrRange}({Math.round(sharedHrRange.min)}–{Math.round(sharedHrRange.max)} bpm){/if}
              </label>
            </div>
            <div class="compare-hr">
              {#if hrDetails[compareSource.id]?.samples?.length}
                {const s = $derived(hrDetails[compareSource.id]?.samples ?? [])}
                {const maxT = $derived(Math.max(...s.map((p) => p.t), 1))}
                {const minHrRaw = $derived(Math.min(...s.map((p) => p.hr)))}
                {const maxHrRaw = $derived(Math.max(...s.map((p) => p.hr)))}
                {const padding = $derived(Math.max(8, Math.round((maxHrRaw - minHrRaw) * 0.15)))}
                {const minHr = $derived(sharedHrRange ? sharedHrRange.min : minHrRaw - padding)}
                {const maxHr = $derived(sharedHrRange ? sharedHrRange.max : maxHrRaw + padding)}
                {const avgLine = $derived(hrDetails[compareSource.id]?.avgHr ?? null)}
                {const maxPoint = $derived(s.reduce((acc, p) => (p.hr > acc.hr ? p : acc), s[0] ?? { t: 0, hr: 0 }))}
                <div class="hr-compare-card">
                  <p class="eyebrow">Source HR</p>
                  <svg
                    class="hr-spark"
                    viewBox="0 0 320 120"
                    preserveAspectRatio="none"
                    style:--hr-spark-bg={hrSparkColors.bg}
                    style:--hr-spark-border={hrSparkColors.border}
                    style:--hr-spark-line={hrSparkColors.line}
                    style:--hr-spark-avg={hrSparkColors.avg}
                    style:--hr-spark-max={hrSparkColors.max}
                  >
                    {#if avgLine}
                      <line
                        class="avg-line"
                        x1="0"
                        x2="320"
                        y1={120 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        y2={120 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        stroke-dasharray="4 4"
                        stroke-width="1.25"
                      />
                    {/if}
                    <polyline
                      class="hr-line"
                      fill="none"
                      stroke-width="2"
                      points={s
                        .map((p) => {
                          const x = (p.t / maxT) * 320
                          const y = 120 - ((p.hr - minHr) / Math.max(1, maxHr - minHr)) * 120
                          return `${x},${y}`
                        })
                        .join(' ')}
                    />
                    {#if s.length}
                      <circle
                        class="hr-max"
                        cx={(maxPoint.t / maxT) * 320}
                        cy={120 - ((maxPoint.hr - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        r="5"
                      />
                    {/if}
                  </svg>
                </div>
              {/if}
              {#if hrDetails[compareTarget.id]?.samples?.length}
                {const s = $derived(hrDetails[compareTarget.id]?.samples ?? [])}
                {const maxT = $derived(Math.max(...s.map((p) => p.t), 1))}
                {const minHrRaw = $derived(Math.min(...s.map((p) => p.hr)))}
                {const maxHrRaw = $derived(Math.max(...s.map((p) => p.hr)))}
                {const padding = $derived(Math.max(8, Math.round((maxHrRaw - minHrRaw) * 0.15)))}
                {const minHr = $derived(sharedHrRange ? sharedHrRange.min : minHrRaw - padding)}
                {const maxHr = $derived(sharedHrRange ? sharedHrRange.max : maxHrRaw + padding)}
                {const avgLine = $derived(hrDetails[compareTarget.id]?.avgHr ?? null)}
                {const maxPoint = $derived(s.reduce((acc, p) => (p.hr > acc.hr ? p : acc), s[0] ?? { t: 0, hr: 0 }))}
                <div class="hr-compare-card">
                  <p class="eyebrow">Target HR</p>
                  <svg
                    class="hr-spark"
                    viewBox="0 0 320 120"
                    preserveAspectRatio="none"
                    style:--hr-spark-bg={hrSparkColors.bg}
                    style:--hr-spark-border={hrSparkColors.border}
                    style:--hr-spark-line={hrSparkColors.line}
                    style:--hr-spark-avg={hrSparkColors.avg}
                    style:--hr-spark-max={hrSparkColors.max}
                  >
                    {#if avgLine}
                      <line
                        class="avg-line"
                        x1="0"
                        x2="320"
                        y1={120 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        y2={120 - ((avgLine - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        stroke-dasharray="4 4"
                        stroke-width="1.25"
                      />
                    {/if}
                    <polyline
                      class="hr-line"
                      fill="none"
                      stroke-width="2"
                      points={s
                        .map((p) => {
                          const x = (p.t / maxT) * 320
                          const y = 120 - ((p.hr - minHr) / Math.max(1, maxHr - minHr)) * 120
                          return `${x},${y}`
                        })
                        .join(' ')}
                    />
                    {#if s.length}
                      <circle
                        class="hr-max"
                        cx={(maxPoint.t / maxT) * 320}
                        cy={120 - ((maxPoint.hr - minHr) / Math.max(1, maxHr - minHr)) * 120}
                        r="5"
                      />
                    {/if}
                  </svg>
                </div>
              {/if}
            </div>
          {/if}
          <div class="compare-summaries">
            <div class="summary-col">
              <header>
                <p class="eyebrow">Source</p>
                <strong>{compareSource.title || 'Workout'}</strong>
              </header>
              {#if srcSummary.blocks.length}
                <SessionBlocks blocks={srcSummary.blocks} />
              {/if}
            </div>
            <div class="summary-col">
              <header>
                <p class="eyebrow">Target</p>
                <strong>{compareTarget.title || 'Workout'}</strong>
              </header>
              {#if tgtSummary.blocks.length}
                <SessionBlocks blocks={tgtSummary.blocks} />
              {/if}
            </div>
          </div>
        </div>
      {/if}
    </div>
  {/if}

  {#if hrRemoveTarget}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeHrRemoveConfirm}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeHrRemoveConfirm()}
    ></div>
    <div class="confirm-modal" role="dialog" aria-modal="true" aria-label="Remove heart rate file" {@attach modal(() => ({ onClose: closeHrRemoveConfirm }))}>
      <p>Remove HR file from this session?</p>
      {#if hrRemoveSession}
        <p class="muted small">
          {hrRemoveSession.title || 'Workout'} · {formatDate(hrRemoveSession.started_at || hrRemoveSession.created_at)}
        </p>
      {/if}
      {#if hrRemoveError}<p class="error small">{hrRemoveError}</p>{/if}
      <div class="actions">
        <button class="ghost" onclick={closeHrRemoveConfirm}>
          Cancel
        </button>
        <button
          class="danger"
          disabled={hrRemoveStatus === 'Removing…'}
          onclick={() => hrRemoveTarget && removeHrFile(hrRemoveTarget)}
        >
          {hrRemoveStatus || 'Remove'}
        </button>
      </div>
    </div>
  {/if}
  {#if confirmDeleteSetIdx !== null}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeDeleteSetConfirm}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeDeleteSetConfirm()}
    ></div>
    <div class="confirm-modal" role="dialog" aria-modal="true" aria-label="Delete row" {@attach modal(() => ({ onClose: closeDeleteSetConfirm }))}>
      <p>Delete this row?</p>
      <div class="actions">
        <button class="ghost" onclick={closeDeleteSetConfirm}>Cancel</button>
        <button
          class="danger"
          onclick={() => {
            if (confirmDeleteSetIdx !== null) deleteSet(confirmDeleteSetIdx)
            confirmDeleteSetIdx = null
          }}
        >
          Delete
        </button>
      </div>
    </div>
  {/if}
  {#if confirmDeleteId}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeDeleteSessionConfirm}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeDeleteSessionConfirm()}
    ></div>
    <div class="confirm-modal" role="dialog" aria-modal="true" aria-label="Delete session" {@attach modal(() => ({ onClose: closeDeleteSessionConfirm }))}>
      <p>Delete this session?</p>
      {#if confirmDeleteSession}
        <p class="muted small">
          {confirmDeleteSession.title || 'Workout'} · {formatDate(confirmDeleteSession.started_at || confirmDeleteSession.created_at)}
        </p>
      {/if}
      <div class="actions">
        <button class="ghost" onclick={closeDeleteSessionConfirm}>Cancel</button>
        <button
          class="danger destructive"
          onclick={() => {
            if (confirmDeleteId) deleteItem(confirmDeleteId)
            confirmDeleteId = null
          }}
        >
          Delete
        </button>
      </div>
    </div>
  {/if}

  {#if shareItem}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeShareModal}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeShareModal()}
    ></div>
    <div class="share-modal two-col" role="dialog" aria-modal="true" aria-label="Share card" {@attach modal(() => ({ onClose: closeShareModal }))}>
      <div class="share-config-panel">
        <header>
          <h3>Share card</h3>
        </header>
        <div class="share-config">
          <label>
            <input
              type="radio"
              name="share-mode"
              value="detailed"
              bind:group={shareRenderMode}
            />
            Detailed
          </label>
          <label>
            <input
              type="radio"
              name="share-mode"
              value="summary"
              bind:group={shareRenderMode}
            />
            Summary
          </label>
        </div>
        <div class="share-config">
          <label class={{ disabled: shareRenderMode === 'summary' }}>
            <input type="checkbox" bind:checked={shareShowReps} disabled={shareRenderMode === 'summary'} />
            Include total reps
          </label>
          <label class={{ disabled: shareRenderMode === 'summary' }}>
            <input type="checkbox" bind:checked={shareShowWork} disabled={shareRenderMode === 'summary'} />
            Include total work time
          </label>
          <label class={{ disabled: shareRenderMode === 'summary' }}>
            <input type="checkbox" bind:checked={shareShowSets} disabled={shareRenderMode === 'summary'} />
            Include total sets
          </label>
          <label class={{ disabled: shareRenderMode === 'summary' }}>
            <input type="checkbox" bind:checked={shareShowDividers} disabled={shareRenderMode === 'summary'} />
            Show round dividers
          </label>
          <label><input type="checkbox" bind:checked={shareShowTagPills} /> Tag pills</label>
          <label><input type="checkbox" bind:checked={shareShowNoise} /> Noise texture</label>
          <label class={{ disabled: shareRenderMode === 'summary' }}>
            <input type="checkbox" bind:checked={shareColorCodeRests} disabled={shareRenderMode === 'summary'} />
            Color-code rests
          </label>
          <label><input type="checkbox" bind:checked={shareShowBadge} /> Footer badge</label>
          <label><input type="checkbox" bind:checked={shareShowHrBlock} /> HR block</label>
          <label class={{ disabled: shareRenderMode === 'summary' }}>
            <input type="checkbox" bind:checked={shareHighlightEnabled} disabled={shareRenderMode === 'summary'} />
            Highlight rows
          </label>
        </div>
        {#if shareHighlightEnabled && shareItem && shareRenderMode === 'detailed'}
          <div class="share-config share-highlights">
            <p class="muted small">Select rows to highlight:</p>
            <div class="highlight-grid">
              {#each shareCard.selectable as row}
                <label>
                  <input
                    type="checkbox"
                    checked={shareHighlights.has(row.index)}
                    onchange={(e) => {
                      const next = new Set(shareHighlights)
                      if (e.currentTarget.checked) next.add(row.index)
                      else next.delete(row.index)
                      shareHighlights = next
                    }}
                  />
                  {row.label}
                </label>
              {/each}
            </div>
          </div>
        {/if}
        <div class="actions">
          <button class="primary" disabled={shareSaving || shareRendering || !!shareError} onclick={saveShareCard}>
            {shareSaving ? 'Saving…' : 'Save card (PNG)'}
          </button>
          <button class="ghost" onclick={closeShareModal}>Close</button>
        </div>
      </div>
      <div class="share-preview-panel">
        {#if shareError}<p class="error">{shareError}</p>{/if}
        <canvas bind:this={shareCanvas} aria-label="Share card preview">{shareCard.title}</canvas>
      </div>
    </div>
  {/if}

  {#if insightsModalOpen}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeInsightsModal}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeInsightsModal()}
    ></div>
    <div class="insights-modal" role="dialog" aria-modal="true" aria-label="AI insights" {@attach modal(() => ({ onClose: closeInsightsModal }))}>
      <header class="insights-head">
        <div>
          <p class="eyebrow">AI insights</p>
          <p class="muted tiny">Uses your OpenAI key. Sends up to 25 filtered sessions.</p>
        </div>
        <div class="insights-head__actions">
          <button class="ghost small" type="button" onclick={openSettingsModal}>Settings</button>
          <button class="ghost small" type="button" onclick={closeInsightsModal} aria-label="Close">✕</button>
        </div>
      </header>
      <textarea
        rows="4"
        placeholder="Ask for trends or feedback (e.g., 'Spot fatigue signs and suggest deloads')"
        bind:value={insightsQuestion}
      ></textarea>
      <div class="muted tiny">Visible sessions: {Math.min(visibleItems.length, 25)}</div>
      {#if !openAiKey.trim()}
        <p class="muted tiny">Add your API key in Settings to enable insights.</p>
      {/if}
      <div class="insights-actions">
        <button
          class="primary"
          type="button"
          disabled={insightsLoading || !visibleItems.length || !openAiKey.trim()}
          onclick={generateInsights}
        >
          {#if insightsLoading}Generating…{:else}Generate insights{/if}
        </button>
        <button class="ghost" type="button" onclick={closeInsightsModal}>Close</button>
        {#if insightsStatus}<span class="status small">{insightsStatus}</span>{/if}
        {#if insightsError}<span class="error small">{insightsError}</span>{/if}
      </div>
      {#if insightsAnswer}
        <div class="ai-output rich">
          {@html insightsHtml || insightsAnswer}
        </div>
      {/if}
    </div>
  {/if}

  {#if intervalsModalOpen && intervalsItem}
    {const hr = $derived(hrSummary[intervalsItem.id])}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeIntervalsModal}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeIntervalsModal()}
    ></div>
    <div class="intervals-modal" role="dialog" aria-modal="true" aria-label="HR intervals" {@attach modal(() => ({ onClose: closeIntervalsModal }))}>
      <header class="intervals-head">
        <div>
          <p class="eyebrow">HR intervals (manual)</p>
          <h3>{intervalsItem.title || 'Workout'}</h3>
          <p class="muted tiny">
            {formatDate(intervalsItem.started_at || intervalsItem.created_at)}
            {#if hr} · Avg {hr.avgHr ?? '–'} / Max {hr.maxHr ?? '–'} bpm{/if}
          </p>
        </div>
        <div class="intervals-head__actions">
          <button class="ghost small" type="button" onclick={closeIntervalsModal} aria-label="Close">✕</button>
        </div>
      </header>

      {#if intervalsStatus}
        <p class="muted small">{intervalsStatus}</p>
      {/if}
      {#if intervalsError}
        <p class="error small">{intervalsError}</p>
      {/if}

      {#if intervalsSamples.length}
        {#key intervalsItem.id}
          {#await import('$lib/hr/ManualHrIntervals.svelte') then { default: ManualHrIntervals }}
            <ManualHrIntervals samples={intervalsSamples} completedWorkoutId={intervalsItem.id} />
          {:catch}
            <p class="error small">The interval editor could not be loaded. Close and try again.</p>
          {/await}
        {/key}
      {/if}
    </div>
  {/if}

  {#if templateModalOpen}
    <div
      class="modal-backdrop"
      role="button"
      tabindex="0"
      aria-label="Close modal"
      onclick={closeTemplateModal}
      onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeTemplateModal()}
    ></div>
    <div class="template-modal" role="dialog" aria-modal="true" aria-label="Select template" {@attach modal(() => ({ onClose: closeTemplateModal }))}>
      <header>
        <h3>Select template</h3>
        <button class="ghost" onclick={closeTemplateModal} aria-label="Close">✕</button>
      </header>
      <div class="template-list">
        {#if templates.length === 0}
          <p class="muted small">No templates available.</p>
        {:else}
          {#each templates as tmpl}
            <button
              class="template-item"
              onclick={() => {
                createLogFromTemplate(tmpl.id, tmpl.name)
                templateModalOpen = false
              }}
            >
              <div>
                <strong>{tmpl.name}</strong>
                {#if tmpl.description}<p class="muted small">{tmpl.description}</p>{/if}
              </div>
            </button>
          {/each}
        {/if}
      </div>
    </div>
	  {/if}

	  {#if notesModalOpen}
	    {#await import('$lib/components/MarkdownNotesModal.svelte') then { default: MarkdownNotesModal }}
	      <MarkdownNotesModal
	        open={notesModalOpen}
	        title={notesModalTitle}
	        subtitle={notesModalSubtitle}
	        value={notesModalValue}
	        statsMarkdown={notesModalStatsMarkdown}
	        saving={notesModalSaving}
	        saveStatus={notesModalSaveStatus}
	        saveError={notesModalSaveError}
	        saveDisabled={!notesModalWorkoutId || notesModalValue === notesModalLastSavedValue}
	        onClose={closeNotesModal}
	        onValueChange={handleNotesValueChange}
	        onSave={saveNotes}
	      />
	    {:catch}
	      <div class="confirm-modal" role="dialog" aria-modal="true" aria-label="Notes error" {@attach modal(() => ({ onClose: closeNotesModal }))}><p role="alert">The notes editor could not be loaded.</p><button onclick={closeNotesModal}>Close</button></div>
	    {/await}
	  {/if}
	  <input
	    type="file"
	    accept=".fit,.tcx"
	    class="sr-only"
    bind:this={fileInputEl}
    onchange={(e) => {
      const file = e.currentTarget.files?.[0]
      if (!file || !uploadTargetId) {
        uploadTargetId = null
        return
      }
      const form = new FormData()
      const targetId = uploadTargetId
      uploadTargetId = null
      e.currentTarget.value = ''
      form.append('file', file)
      uploadStatus = { ...uploadStatus, [targetId]: 'Uploading…' }
      fetch(`/api/completed-workouts/${targetId}/hr`, {
        method: 'POST',
        body: form
      })
        .then((res) => res.json())
        .then((data) => {
          uploadStatus = { ...uploadStatus, [targetId]: data?.ok ? 'Uploaded' : 'Failed' }
          if (data?.ok) {
            hrAttached = { ...hrAttached, [targetId]: true }
            if (data.summary?.avgHr || data.summary?.maxHr) {
              hrSummary = {
                ...hrSummary,
                [targetId]: {
                  avgHr: data.summary.avgHr ?? null,
                  maxHr: data.summary.maxHr ?? null
                }
              }
            }
            if (data.summary?.samples) {
              hrDetails = {
                ...hrDetails,
                [targetId]: {
                  avgHr: data.summary.avgHr ?? null,
                  maxHr: data.summary.maxHr ?? null,
                  samples: data.summary.samples ?? []
                }
              }
            }
            if (data.summary?.durationSeconds) {
              items = items.map((it) =>
                it.id === targetId
                  ? {
                      ...it,
                      duration_s: data.summary.durationSeconds,
                      started_at: data.summary.startTime ?? it.started_at,
                      finished_at:
                        data.summary.startTime && data.summary.durationSeconds
                          ? data.summary.startTime + data.summary.durationSeconds * 1000
                          : it.finished_at
                    }
                  : it
              )
            }
            detailCache.invalidate(targetId)
            void loadHrDetails(targetId)
          }
          setTimeout(() => {
            uploadStatus = { ...uploadStatus, [targetId]: '' }
          }, 2000)
        })
        .catch(() => {
          uploadStatus = { ...uploadStatus, [targetId]: 'Upload failed. Please try again.' }
        })
    }}
  />
  {#if editingId}
    <div class="edit-save-bar" role="region" aria-label="Save session changes">
      {#if editSaveError}<p class="edit-save-error" role="alert">{editSaveError} Your changes are still here.</p>{/if}
      <div class="edit-save-actions">
        <span class="edit-save-label">Editing <strong>{editTitle || 'Workout'}</strong></span>
        <button class="ghost" type="button" disabled={editSaving} onclick={cancelEdit}>Cancel</button>
        <button class="primary" type="button" disabled={editSaving} onclick={() => editingId && saveEdit(editingId)}>
          {editSaving ? 'Saving…' : editSaveError ? 'Retry save' : 'Save changes'}
        </button>
      </div>
    </div>
  {/if}

</div>

<style>
  .history-filter-bar { display: grid; gap: .65rem; }
  @media (min-width: 920px) {
    .history-filter-bar { grid-template-columns: minmax(0, 1fr) auto; align-items: end; }
    .filter-search-row { grid-column: 1 / -1; }
  }
  .filter-search-row { display: flex; align-items: center; gap: 0.65rem; }
  .search-field { display: flex; align-items: center; flex: 1; gap: 0.65rem; border: 1px solid var(--color-border); background: var(--color-surface-1); border-radius: var(--radius-control); padding-left: 0.9rem; min-width: 0; }
  .search-field input { border: 0; background: transparent; width: 100%; min-width: 0; min-height: var(--control-height); font-size: .95rem; }
  .search-field i { color: var(--color-text-muted); }
  .filter-options { display: flex; flex-wrap: wrap; align-items: end; gap: 0.75rem; }
  .filter-options > label:not(.inline-filter) { display: grid; gap: 0.3rem; font-size: 0.8rem; color: var(--color-text-muted); }
  .filter-options select { min-height: var(--control-height); width: 100%; }
  .filter-options .inline-filter { min-height: var(--control-height); }
  .filter-result { display: flex; gap: 1rem; align-items: center; justify-content: space-between; font-size: 0.85rem; color: var(--color-text-muted); min-height: 36px; }
  .filter-toggle { display: none; min-height: 48px; white-space: nowrap; }
  .history-filter-bar .view-toggle button.active { color: var(--color-on-accent); background: var(--color-accent); }
  @media (max-width: 720px) {
    .history-filter-bar { grid-template-columns: minmax(0, 1fr) auto; align-items: center; }
    .filter-search-row { display: contents; }
    .filter-search-row .search-field { grid-column: 1; }
    .filter-search-row .view-toggle { grid-column: 2; grid-row: 2; }
    .filter-result { grid-column: 1; grid-row: 2; flex-wrap: wrap; gap: .25rem; }
    .filter-toggle { display: inline-flex; align-items: center; gap: 0.4rem; }
    .filter-options { display: none; grid-template-columns: repeat(2, minmax(0, 1fr)); padding: 0.85rem; background: var(--color-surface-1); border-radius: var(--radius-card); border: 1px solid var(--color-border); }
    .filter-options.open { display: grid; grid-column: 1 / -1; }
    .filter-options .tag-filter { grid-column: 1 / -1; }
    .filter-options > label { min-width: 0; }
    .filter-toggle { justify-content: center; }
  }

  .history-page.editing { padding-bottom: 8rem; }
  .edit-save-bar { position: fixed; z-index: 90; bottom: max(0.75rem, env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%); width: min(720px, calc(100% - 1.5rem)); padding: 0.75rem; background: var(--color-surface-2); border: 1px solid var(--color-border); border-radius: var(--radius-card); box-shadow: 0 4px 24px rgba(0,0,0,0.25); }
  .edit-save-actions { display: flex; gap: 0.5rem; align-items: center; }
  .edit-save-actions button { min-height: 48px; flex-shrink: 0; }
  .edit-save-label { flex: 1; min-width: 0; font-size: 0.85rem; color: var(--color-text-muted); }
  .edit-save-label strong { display: block; color: var(--color-text-primary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .edit-save-error { margin: 0 0 0.65rem; font-size: 0.9rem; color: var(--color-danger); }
  .session-edit-details > summary { cursor: pointer; min-height: var(--control-height); align-content: center; font-weight: 600; }
  .session-edit-details > summary span { display: block; font-weight: 400; }
  .session-edit-details .meta-edit { margin-top: 0.75rem; }
  @media (max-width: 720px) {
    .edit-save-bar { bottom: 0; width: 100%; border-radius: 0; padding: 0.65rem 0.85rem max(0.65rem, env(safe-area-inset-bottom)); }
    .edit-save-label { display: none; }
    .edit-save-actions .primary { flex: 1; }
  }

  .history-page {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    font-size: 1rem;
  }
  header h1 {
    margin: 0;
  }
  .ai-output {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--color-surface-1) 75%, transparent);
    padding: 0.75rem;
    font-size: 0.95rem;
    white-space: pre-wrap;
    line-height: 1.35;
    max-height: 240px;
    overflow: auto;
  }
  .insights-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(620px, 95vw);
    max-height: 90vh;
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    z-index: 505;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.32);
  }
  .insights-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .insights-head__actions {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .insights-modal textarea {
    width: 100%;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    padding: 0.6rem 0.7rem;
    resize: vertical;
    min-height: 120px;
  }
  .insights-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .intervals-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(980px, 96vw);
    max-height: 92vh;
    overflow-y: auto;
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    z-index: 505;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.35);
  }
  .intervals-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
  }
  .intervals-head__actions {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .compare-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(1100px, 96vw);
    max-height: 92vh;
    overflow-y: auto;
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    z-index: 130;
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.35);
  }
  .compare-head {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    align-items: flex-start;
  }
  .compare-head__actions {
    display: flex;
    gap: 0.4rem;
    align-items: center;
  }
  .compare-top {
    display: grid;
    grid-template-columns: 1.1fr 1fr;
    gap: 0.75rem;
    align-items: start;
  }
  .compare-card,
  .compare-suggestions,
  .manual-compare,
  .compare-results {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.75rem;
    background: color-mix(in srgb, var(--color-surface-1) 70%, transparent);
  }
  .compare-suggestions__head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .suggestion-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .suggestion-card {
    border: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
    border-radius: var(--radius-control);
    padding: 0.6rem 0.65rem;
    background: color-mix(in srgb, var(--color-surface-2) 60%, transparent);
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .suggestion-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .score-pill {
    padding: 0.2rem 0.55rem;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
    color: var(--color-accent);
    font-weight: 700;
  }
  .manual-compare {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .manual-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .manual-head input {
    flex: 1;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    padding: 0.45rem 0.6rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
  }
  .manual-list {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .manual-row {
    width: 100%;
    border: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
    border-radius: var(--radius-control);
    padding: 0.5rem 0.6rem;
    background: color-mix(in srgb, var(--color-surface-2) 50%, transparent);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.6rem;
    text-align: left;
  }
  .manual-row__body {
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }
  .compare-results {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .compare-metrics {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
    gap: 0.4rem;
  }
  .metric-row {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.35rem;
    align-items: center;
    border: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
    padding: 0.35rem 0.4rem;
    border-radius: var(--radius-control);
  }
  .metric-label {
    color: var(--color-text-muted);
  }
  .metric-values {
    display: grid;
    grid-template-columns: auto auto auto auto;
    gap: 0.35rem;
    align-items: center;
    justify-content: end;
  }
  .delta {
    padding: 0.1rem 0.35rem;
    border-radius: 999px;
    border: 1px solid var(--color-border);
    font-weight: 700;
    font-size: 0.9rem;
  }
  .delta.up {
    color: var(--color-accent);
    border-color: color-mix(in srgb, var(--color-accent) 60%, var(--color-border));
  }
  .delta.down {
    color: var(--color-danger);
    border-color: color-mix(in srgb, var(--color-danger) 70%, var(--color-border));
  }
  .compare-summaries {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
    gap: 0.75rem;
  }
  .summary-col header {
    margin-bottom: 0.25rem;
  }
  .compare-hr {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
    gap: 0.6rem;
  }
  .hr-shared-toggle {
    display: flex;
    justify-content: flex-end;
    align-items: center;
    font-size: 0.9rem;
    color: var(--color-text-muted);
  }
  .hr-shared-toggle input {
    margin-right: 0.35rem;
  }
  .hr-compare-card {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .exercise-diffs {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    border: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
    padding: 0.6rem;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--color-surface-1) 60%, transparent);
  }
  .diff-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.35rem;
  }
  .diff-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .diff-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 0.35rem 0.5rem;
    align-items: center;
    padding: 0.45rem 0.5rem;
    border: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--color-surface-2) 55%, transparent);
  }
  .diff-label {
    font-weight: 700;
  }
  .diff-deltas {
    display: inline-flex;
    gap: 0.3rem;
    flex-wrap: wrap;
  }
  .diff-baseline {
    display: inline-flex;
    gap: 0.3rem;
    flex-wrap: wrap;
  }
  .diff-unmatched {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 0.4rem;
  }
  .pill-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem;
  }
  .chip.subtle {
    background: color-mix(in srgb, var(--color-surface-2) 70%, transparent);
    border-color: color-mix(in srgb, var(--color-border) 70%, transparent);
  }
  .baseline {
    position: relative;
    padding-left: 0.5rem;
    font-size: 0.9rem;
  }
  .baseline.source {
    border-color: color-mix(in srgb, var(--color-accent) 60%, var(--color-border));
  }
  .baseline.target {
    border-color: color-mix(in srgb, var(--color-border) 70%, transparent);
  }
  .delta.pill {
    background: color-mix(in srgb, var(--color-surface-2) 65%, transparent);
    border-color: color-mix(in srgb, var(--color-border) 70%, transparent);
    font-weight: 600;
  }
  .metric-arrow {
    font-weight: 700;
    color: var(--color-text-muted);
  }
  .metric-arrow.up {
    color: var(--color-accent);
  }
  .metric-arrow.down {
    color: var(--color-danger);
  }
  @media (max-width: 900px) {
    .compare-top {
      grid-template-columns: 1fr;
    }
    .compare-modal {
      max-height: 90vh;
    }
  }
  .eyebrow {
    text-transform: uppercase;
    letter-spacing: 0.08em;
    font-size: 0.8rem;
    margin: 0;
    color: var(--color-text-muted);
  }
  .muted.tiny {
    font-size: 0.8rem;
  }
  .list {
    width: 100%;
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: .85rem;
    justify-items: stretch;
    align-items: start;
  }
  .card {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem 1.15rem;
    background: var(--color-surface-1);
    display: flex;
    flex-direction: column;
    gap: .65rem;
    width: 100%;
  }

  @media (max-width: 760px) {
    .list {
      grid-template-columns: 1fr;
    }
  }
  .card-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .card-header.two-col {
    display: grid;
    grid-template-columns: minmax(0, 1.1fr) minmax(0, 1fr);
    gap: 0.75rem;
    align-items: center;
  }
  .header-left {
    min-width: 0;
    overflow-wrap: anywhere;
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .meta-row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
    flex-wrap: wrap;
  }
  .tag-row.inline {
    display: inline-flex;
    gap: 0.35rem;
  }
  .header-right {
    min-width: 0;
    flex-wrap: wrap;
    display: flex;
    justify-content: flex-end;
    align-items: center;
    gap: 0.5rem;
  }
  .badge {
    font-size: .85rem;
    color: var(--color-text-secondary);
    font-variant-numeric: tabular-nums;
  }
  .badge.subtle { font-weight: 550; }
  .meta-row .tag-row.inline { margin-bottom: 0; }
  .tag-row.inline .tag-chip.selected {
    background: var(--color-surface-3);
    color: var(--color-text-secondary);
    border: 0;
    border-radius: 4px;
    font-size: .74rem;
    padding: .13rem .38rem;
    cursor: default;
  }
  .summary-chips {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: .4rem 0;
  }
  .chip {
    padding-inline: .75rem;
    font-variant-numeric: tabular-nums;
    font-size: .9rem;
    font-weight: 550;
    color: var(--color-text-primary);
  }
  .summary-chips .chip + .chip { border-left: 1px solid var(--color-border); }
  .summary-chips .chip:first-child { padding-left: 0; }
  .summary-chips .chip:last-child { padding-right: 0; }
  .compact-summary {
    padding-top: .65rem;
    border-top: 1px solid var(--color-border);
    display: flex;
    flex-direction: column;
    gap: .2rem;
    color: var(--color-text-primary);
    font-size: .9rem;
  }
  .compact-summary .summary-line {
    line-height: 1.2;
  }
  .hr-card {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    align-items: flex-end;
    min-width: 320px;
    justify-content: center;
  }
  .hr-label { font-weight: 650; color: var(--accent-ink); font-size: .85rem; }
  .hr-card-top {
    display: flex;
    justify-content: space-between;
    align-items: center;
    width: 100%;
  }
	  .hr-stats {
	    display: flex;
	    gap: 0.5rem;
	    flex-wrap: wrap;
    justify-content: flex-end;
    color: var(--color-text-muted);
    font-size: 0.95rem;
  }
  .hr-spark {
    width: 320px;
    height: 120px;
    background: var(--hr-spark-bg, color-mix(in srgb, var(--color-surface-1) 70%, transparent));
    border: 1px solid var(--hr-spark-border, color-mix(in srgb, var(--color-border) 60%, transparent));
    border-radius: var(--radius-control);
  }
  .hr-spark .hr-line {
    stroke: var(--hr-spark-line, var(--color-text-primary));
  }
  .hr-spark .avg-line {
    stroke: var(--hr-spark-avg, color-mix(in srgb, var(--color-text-muted) 70%, transparent));
  }
  .hr-spark .hr-max {
    fill: var(--hr-spark-max, var(--color-accent));
  }
  .meta-edit {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 0.5rem;
    align-items: center;
  }
  .meta-edit input {
    width: 100%;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.45rem 0.6rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
  }
	  .notes-field__row {
	    display: flex;
	    align-items: center;
	    gap: 0.5rem;
	    flex-wrap: wrap;
	  }
	  .notes-field__preview {
	    margin-top: 0.35rem;
	    border: 1px solid var(--color-border);
	    border-radius: var(--radius-control);
	    background: color-mix(in srgb, var(--color-surface-1) 75%, transparent);
	    padding: 0.6rem 0.7rem;
	    font-size: 0.95rem;
	    line-height: 1.35;
	  }
	  .notes-block {
	    border: 1px solid var(--color-border);
	    border-radius: var(--radius-control);
	    background: color-mix(in srgb, var(--color-surface-1) 72%, transparent);
	    padding: 0.7rem 0.8rem;
	    font-size: 0.95rem;
	    line-height: 1.35;
	  }
		  .notes-block__head {
		    display: flex;
		    align-items: center;
		    justify-content: space-between;
		    gap: 0.5rem;
		    margin-bottom: 0.35rem;
		  }
		  .notes-block__actions {
		    display: inline-flex;
		    align-items: center;
		    gap: 0.35rem;
		  }
		  .notes-markdown {
		    display: flow-root;
		  }
		  .notes-markdown.collapsed,
		  .notes-field__preview.collapsed {
		    max-height: 110px;
		    overflow: hidden;
	    position: relative;
	  }
	  .notes-markdown.collapsed::after,
	  .notes-field__preview.collapsed::after {
	    content: '';
	    position: absolute;
	    left: 0;
	    right: 0;
	    bottom: 0;
	    height: 15px;
	    pointer-events: none;
	    background: linear-gradient(
	      to bottom,
	      transparent,
	      color-mix(in srgb, var(--color-surface-1) 90%, transparent)
	    );
	  }
	  .markdown :global(p) {
      color: var(--color-text-secondary);
	    margin: 0.35rem 0;
	  }
	  .markdown :global(ul),
	  .markdown :global(ol) {
	    margin: 0.35rem 0 0.5rem;
	    padding-left: 1.25rem;
	  }
	  .markdown :global(li) {
	    margin: 0.2rem 0;
	  }
	  .markdown :global(code) {
	    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
	    font-size: 0.92em;
	    background: color-mix(in srgb, var(--color-surface-2) 80%, transparent);
	    border: 1px solid color-mix(in srgb, var(--color-border) 80%, transparent);
	    padding: 0.1rem 0.35rem;
	    border-radius: 8px;
	  }
	  .markdown :global(pre) {
	    background: color-mix(in srgb, var(--color-surface-2) 85%, transparent);
	    border: 1px solid var(--color-border);
	    border-radius: var(--radius-control);
	    padding: 0.65rem 0.75rem;
	    overflow: auto;
	  }
	  .markdown :global(pre code) {
	    background: transparent;
	    border: none;
	    padding: 0;
	  }
	  .markdown :global(blockquote) {
	    margin: 0.6rem 0;
	    border-left: 3px solid color-mix(in srgb, var(--color-accent) 55%, var(--color-border));
	    padding-left: 0.7rem;
	    opacity: 0.95;
	  }
	  .markdown :global(a) {
	    color: var(--color-accent);
	    text-decoration: underline;
	    text-underline-offset: 2px;
	  }
	  .markdown :global(input[type='checkbox']) {
	    accent-color: var(--color-accent);
	    transform: translateY(1px);
	  }
  .inline-filter {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    color: var(--color-text-muted);
    font-size: 0.95rem;
  }
  .inline-filter input {
    width: 16px;
    height: 16px;
  }
  .tag-filter {
    display: flex;
    gap: 0.3rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .tag-chip {
    border: 1px solid var(--color-border);
    border-radius: 999px;
    padding: 0.2rem 0.55rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    cursor: pointer;
    font-size: 0.9rem;
  }
  .tag-chip.selected {
    background: color-mix(in srgb, var(--color-accent) 20%, var(--color-surface-1));
    border-color: color-mix(in srgb, var(--color-accent) 60%, var(--color-border));
  }
  .tag-row {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
    margin-bottom: 0.35rem;
  }
  .tag-editor {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .tag-input-wrap {
    display: flex;
    gap: 0.35rem;
    align-items: center;
  }
  .tag-input-wrap input {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.4rem 0.55rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
  }
  .template-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 1rem;
    min-width: 320px;
    width: min(520px, 90vw);
    max-height: 80vh;
    overflow: auto;
    z-index: 110;
    display: flex;
    flex-direction: column;
    gap: 1rem;
    align-items: stretch;
  }
  .template-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .template-item {
    text-align: left;
    padding: 0.6rem 0.7rem;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    cursor: pointer;
  }
  .sets {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    width: 100%;
  }
  .set-row {
    width: 100%;
    border: 1px solid color-mix(in srgb, var(--color-border) 65%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--color-surface-1) 60%, transparent);
    padding: 0.5rem 0.65rem;
  }
  .view-row {
    display: grid;
    grid-template-columns: 1.3fr 1.2fr 0.6fr 0.45fr 0.45fr 0.45fr;
    gap: 0.3rem;
    align-items: center;
  }
  .view-row.rest-row {
    grid-template-columns: 1fr;
    background: color-mix(in srgb, var(--color-surface-2) 50%, transparent);
  }
  .rest-label {
    grid-column: 1 / -1;
  }
  .actions {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .card-actions-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
    margin: 0;
    position: relative;
  }
  .card-actions-row > button {
    min-height: var(--control-height);
    padding: 0.55rem 0.7rem;
  }
  .actions .destructive {
    margin-left: auto;
  }
  .hr-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.2rem;
    padding: 0.1rem 0.45rem;
    border-radius: 999px;
    border: 1px solid color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
    color: var(--color-accent);
    margin-left: 0.35rem;
    font-size: 0.8rem;
  }
  @media (max-width: 720px) {
    .meta-edit {
      grid-template-columns: 1fr;
    }
  }

  @media (max-width: 720px) {
    .card-header.two-col {
      grid-template-columns: 1fr;
      gap: 0.75rem;
    }
    .header-right {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      align-items: flex-start;
    }
    .hr-card {
      width: 100%;
      align-items: flex-start;
    }
    .summary-chips {
      justify-content: flex-start;
    }
    .hr-card-top {
      width: 100%;
      justify-content: flex-start;
      gap: 0.4rem;
    }
    .hr-card {
      align-items: flex-start;
    }
    .hr-spark {
      width: 100%;
    }
  }
.view-toggle {
  display: inline-flex;
  gap: 0.25rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-control);
  padding: 0.15rem;
}
.view-toggle button {
  border: none;
  background: transparent;
  padding: 0.35rem 0.65rem;
  border-radius: 8px;
  color: var(--color-text-primary);
}
.view-toggle button.active {
  background: color-mix(in srgb, var(--color-accent) 25%, var(--color-surface-1));
  color: var(--color-accent-muted);
}
.calendar-shell {
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
}
.calendar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.month-nav {
  display: inline-flex;
  gap: 0.35rem;
  align-items: center;
}
.calendar-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 0.45rem;
  background: color-mix(in srgb, var(--color-surface-1) 60%, transparent);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-control);
  padding: 1rem;
  width: 100%;
}
.calendar-shell {
  position: relative;
}
.dow {
  text-align: center;
  font-size: 0.9rem;
  color: var(--color-text-muted);
}
.day {
  min-height: 90px;
  min-width: 0;
  width: 100%;
  max-width: 100%;
  border: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
  border-radius: var(--radius-control);
  padding: 0.55rem 0.55rem 0.45rem;
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
  cursor: pointer;
  background: color-mix(in srgb, var(--color-surface-2) 60%, transparent);
  transition: border-color 120ms ease, background 120ms ease;
}
.day:hover {
  border-color: var(--color-border-hover);
}
.day.empty {
  background: transparent;
  border: none;
  cursor: default;
}
.day.active {
  border-color: var(--color-accent);
  background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface-2));
}
.hover-card {
  display: none;
}
@media (hover: hover) and (min-width: 960px) {
  .hover-card {
    display: block;
    position: absolute;
    top: 0.5rem;
    width: min(360px, 42vw);
    max-width: 440px;
    max-height: min(84vh, 720px);
    overflow: auto;
    background: color-mix(in srgb, var(--color-surface-2) 90%, transparent);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.75rem;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.25);
    opacity: 0;
    pointer-events: none;
    transition: opacity 160ms ease, transform 160ms ease;
    transform: translateY(6px);
    z-index: 5;
  }
  .hover-card.left {
    right: auto;
  }
  .hover-card.right {
    left: auto;
  }
  .hover-card.above {
    transform-origin: bottom right;
  }
  .hover-card.below {
    transform-origin: top right;
  }
  .hover-card.visible {
    opacity: 1;
    transform: translateY(0);
  }
  .hover-card .hover-head h4 {
    margin: 0 0 0.15rem;
  }
  .hover-card .tag-row {
    margin-top: 0.25rem;
  }
  .hover-card .hover-hr {
    width: 100%;
    min-width: 0;
    align-items: flex-start;
  }
  .hover-card .hover-hr .hr-stats {
    justify-content: flex-start;
    font-size: 0.9rem;
    gap: 0.35rem;
  }
  .hover-card .hover-hr .hover-spark {
    width: 100%;
    max-width: 100%;
    height: 90px;
  }
}
.day-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.day-num {
  font-weight: 600;
}
.day-count {
  font-size: 0.85rem;
  background: color-mix(in srgb, var(--color-accent) 25%, var(--color-surface-1));
  border: 1px solid color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
  color: var(--color-text-primary);
  border-radius: 999px;
  padding: 0.1rem 0.5rem;
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--color-accent);
  opacity: 0.6;
}
.day-list {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  width: 100%;
}
.day-row {
  display: grid;
  grid-template-columns: 10px 1fr;
  align-items: center;
  gap: 0.3rem;
  padding: 0.1rem 0.15rem;
  border-radius: 8px;
  background: color-mix(in srgb, var(--color-surface-1) 30%, transparent);
  min-width: 0;
  width: 100%;
}
.day-row-body {
  display: flex;
  flex-direction: column;
  gap: 0.12rem;
  min-width: 0;
}
.day-row-title {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-primary);
  font-size: 0.62rem;
  text-align: left;
}
.day-row-meta {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: 0.55rem;
  color: var(--color-text-muted);
}
.day-row-badge {
  font-size: 0.55rem;
}
.day-row-hr {
  font-size: 0.55rem;
  padding: 0.08rem 0.3rem;
  border-radius: 6px;
  border: 1px solid color-mix(in srgb, var(--color-accent) 60%, var(--color-border));
  color: var(--color-accent);
}

.week-head,
.week-list {
  display: none;
}
.week-row {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-control);
  padding: 0.65rem;
  background: color-mix(in srgb, var(--color-surface-1) 60%, transparent);
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  align-items: flex-start;
  width: 100%;
  text-align: left;
}
.week-row.active {
  border-color: var(--color-accent);
  background: color-mix(in srgb, var(--color-accent) 10%, var(--color-surface-1));
}
.week-row__label {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  width: 100%;
  justify-content: space-between;
}
.week-row__day {
  font-weight: 700;
}
.week-row__count {
  background: color-mix(in srgb, var(--color-accent) 25%, var(--color-surface-1));
  border: 1px solid color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
  color: var(--color-text-primary);
  border-radius: 999px;
  padding: 0.1rem 0.5rem;
  font-size: 0.85rem;
}
.week-row__items {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  width: 100%;
}
.week-row__item {
  display: grid;
  grid-template-columns: 10px 1fr auto;
  gap: 0.35rem;
  align-items: center;
  width: 100%;
  text-align: left;
}
.week-row__title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.week-row__meta {
  display: flex;
  gap: 0.3rem;
  align-items: center;
  font-size: 0.8rem;
}

@media (max-width: 720px) {
  .calendar-head,
  .calendar-grid {
    display: none;
  }
  .week-head {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .week-list {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
}
.calendar-detail {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-control);
  padding: 0.9rem;
  background: color-mix(in srgb, var(--color-surface-2) 70%, transparent);
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.calendar-detail h4 {
  margin: 0;
}
.compact-list .card {
  grid-template-columns: 1fr;
  min-width: 0;
}
@media (max-width: 980px) {
  .calendar-grid {
    grid-template-columns: repeat(7, minmax(38px, 1fr));
    padding: 0.75rem;
  }
}
  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    border: 0;
  }
  .mini-buttons {
    display: inline-flex;
    gap: 0.25rem;
  }
  .mini-buttons button {
    padding: 0.35rem 0.55rem;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 100;
  }
  .confirm-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 1rem;
    min-width: 260px;
    max-height: 80vh;
    overflow-y: auto;
    z-index: 110;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .share-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1.1rem;
    width: min(900px, 95vw);
    max-height: 90vh;
    overflow: auto;
    z-index: 120;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .share-modal.two-col {
    display: grid;
    grid-template-columns: 320px minmax(0, 1fr);
    gap: 1rem;
    align-items: stretch;
  }
  .share-config-panel {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    padding: 0.5rem;
  }
  .share-config {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
    align-items: center;
  }
  .share-config label {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.95rem;
    color: var(--color-text-muted);
  }
  .share-config label.disabled {
    opacity: 0.55;
  }
  .share-config label input {
    width: 16px;
    height: 16px;
  }
  .share-preview-panel {
    min-width: 0;
    max-height: 80dvh;
    background: color-mix(in srgb, var(--color-surface-1) 60%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent);
    border-radius: var(--radius-card);
    padding: 0.5rem;
    display: flex;
    align-items: start;
    justify-content: center;
    overflow: auto;
  }
  .share-preview-panel canvas {
    margin-block: auto;
    width: 100%;
    min-width: 0;
    max-width: 100%;
    height: auto;
    border-radius: var(--radius-control);
    border: 1px solid color-mix(in srgb, var(--color-border) 60%, transparent);
  }
  .add-row {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin-top: 0.35rem;
  }
  @media (max-width: 720px) {
    .share-modal {
      width: 95vw;
      max-height: 90vh;
      padding: 0.85rem;
      overflow-y: auto;
    }
    .share-modal.two-col {
      grid-template-columns: 1fr;
      grid-auto-rows: auto;
      gap: 0.75rem;
    }
    .share-config-panel {
      padding: 0.25rem;
      border-bottom: 1px solid color-mix(in srgb, var(--color-border) 70%, transparent);
    }
    .share-preview-panel {
      max-height: 50vh;
    }
    .share-preview-panel canvas {
      width: 100%;
    }
  }
  button {
    padding: 0.45rem 0.8rem;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    cursor: pointer;
  }
  button.primary {
    background: var(--color-accent);
    color: var(--color-on-accent);
    border-color: color-mix(in srgb, var(--color-accent) 70%, var(--color-border));
    font-weight: 700;
  }
  button.primary:hover {
    background: var(--color-accent);
    box-shadow: 0 0 0 2px var(--color-border-hover);
  }
  .mini-buttons button.primary {
    flex: 1;
  }
  button.danger {
    border-color: var(--color-danger);
    color: var(--color-danger);
  }
  .ghost {
    background: transparent;
  }
  .muted {
    color: var(--color-text-muted);
    margin: 0;
  }
  .muted.small {
    font-size: 0.85rem;
  }
  .error {
    color: var(--color-danger);
  }
  .status {
    color: var(--color-text-muted);
  }
  .status.small,
  .error.small {
    font-size: 0.9rem;
  }
  .title-input {
    width: 100%;
    max-width: 900px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.5rem 0.65rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
  }
  @media (max-width: 720px) {
    .set-row {
      grid-template-columns: 1fr;
      padding: 0.45rem 0.5rem;
    }
    .set-row.rest-row {
      grid-template-columns: 1fr;
    }
    .actions {
      justify-content: flex-start;
    }
  }
  .history-heading { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem; }
  .history-tools { display: flex; gap: 0.5rem; align-items: center; }
  .history-tools > button, .view-toggle button { min-height: var(--control-height); }
  .inline-filter { min-height: var(--control-height); }
  .inline-filter input { min-height: 0; }
  .card h3 { margin: 0; }
  @media (max-width: 640px) {
    .history-heading { align-items: flex-start; }
    .card { padding-inline: .8rem; }
    .summary-chips .chip { font-size: .82rem; padding-inline: .4rem; }
    .search-field input { font-size: 1rem; }
    .card-actions-row button i { display: none; }
    .history-tools { width: 100%; }
    .history-tools > button { flex: 1; }
  }
</style>
