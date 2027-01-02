<script lang="ts">
  import type { PlanEdit, RoundEdit, SetEdit } from '$lib/timer/lib/editorTypes'
  import SessionBlocks from '$lib/stats/SessionBlocks.svelte'
  import ActionMenu from '$lib/components/ActionMenu.svelte'
  import { onMount } from 'svelte'
  import { replaceState } from '$app/navigation'
  import YAML from 'yaml'
  import { tryParsePlan } from '$lib/timer/lib/workoutPlan'
  import { toSeconds as coerceSeconds, repeatCount as coerceRepetitions } from '$lib/timer/lib/timeline'
  import defaultPlanSource from '$lib/timer/config/default-plan.yaml?raw'
  import { buildTimeline } from '$lib/timer/lib/timeline.js'
  import { computePlanTotals as computeTotals } from '$lib/timer/lib/planTotals'
  import { buildPlannedSummary, type PlannedSummaryBlock } from '$lib/timer/lib/planSummary'
  import { settings, openSettingsModal } from '$lib/stores/settings'
  import TimelineView from '$lib/timer/components/shared/TimelineView.svelte'
  import RoundsSetsView from '$lib/timer/components/shared/RoundsSetsView.svelte'
  import { defaultAiSystemPrompt } from '$lib/ai/prompts'
  import { loadPendingCount, shares } from '$lib/stores/shares'
  import { pushToast } from '$lib/stores/toasts'
  import { modal } from '$lib/actions/modal'
  import { browser } from '$app/env'

  type Planned = {
    id: string
    updated_at?: number
    planned_for: number
    title: string
    yaml_source: string
    plan_json?: { wod?: { version?: number } }
    notes?: string
    tags?: string[]
  }

  type WorkoutTemplate = { id: string; name: string; description?: string; yaml_source?: string }

  let plans: Planned[] = $state.raw([])
  let loading = $state(false)
  let error = $state('')
  let selectedDateKey = $state('')
  let calendarMonth = $state(new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime())
  let editOpen = $state(false)
  let advancedOpen = $state(false)
  let editSaving = $state(false)
  let editError = $state('')
  let workoutChosen = $state(false)
  let editVersion = $state<number>()
  let editId: string | null = $state(null)
  let editTitle = $state('')
  let editDate = $state('')
  let editYaml = $state(defaultPlanSource)
  let editNotes = $state('')
  let editTags: string[] = $state([])
  let newTag = $state('')
  let libraryWorkouts: WorkoutTemplate[] = $state([])
  let libraryModalOpen = $state(false)
  let libraryLoading = $state(false)
  let libraryError = $state('')
  let todayPlan: Planned | null = $state(null)
  let showYamlHelp = $state(false)
  let duplicateOpen = $state(false)
  let duplicateSource: Planned | null = null
  let duplicateDate = $state('')
  let duplicateCopyMeta = $state(true)
  let mobileWeekStart = $state(Date.now())
  let planEditorOpen = $state(false)
  let dayDetailEl: HTMLElement | null = $state(null)
  let lastScrolledDay: string | null = $state(null)
  let hoverPlan: Planned | null = $state(null)
  let hoverSummary: PlannedSummaryBlock[] = $state([])
  let hoverTotals: { work: number; rest: number; total: number } | null = $state(null)
  let hoverAlignX: 'left' | 'right' = $state('right')
  let hoverAlignY: 'above' | 'below' = $state('below')
  let hoverLeft = $state(8)
  let hoverTop = $state(8)
  let calendarShellEl: HTMLElement | null = $state(null)
  let roundEditorOpen = $state(false)
  let roundEditorData: any = $state(null)
  let roundEditorIndex: number | null = $state(null)
  let setEditorOpen = $state(false)
  let setEditorRoundIndex: number | null = $state(null)
  let setEditorSetIndex: number | null = $state(null)
  let setEditorData: any = $state(null)
  let aiPrompt = $state('')
  let aiStatus = $state('')
  let aiError = $state('')
  let isGenerating = $state(false)
  let aiEditInstructions = $state('')
  let aiEditStatus = $state('')
  let aiEditError = $state('')
  let isAiEditing = $state(false)
  const OPENAI_CHAT_MODEL = 'gpt-4o-mini'
  let openAiKey = $derived($settings.openAiKey ?? '')
  const systemPrompt = defaultAiSystemPrompt
  let shareModalOpen = $state(false)
  let shareTarget: Planned | null = $state(null)
  let shareDefaultDate = $state('')
  let inviteDates: Record<string, string> = $state({})
  let inviteStatus: Record<string, string> = $state({})
  let inviteError: Record<string, string> = $state({})
  let confirmDeleteId: string | null = $state(null)
  let confirmDeletePlan: Planned | null = $derived(confirmDeleteId ? plans.find((p) => p.id === confirmDeleteId) ?? null : null)
  let deleteStatus = $state('')
  let deleteError = $state('')

  const dayKey = (ts: number) => {
    const d = new Date(ts)
    const y = d.getFullYear()
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    return `${y}-${m}-${day}`
  }
  const startOfWeek = (ts: number) => {
    const d = new Date(ts)
    const dow = (d.getDay() + 6) % 7 // Monday first
    d.setDate(d.getDate() - dow)
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }
  const startOfMonthWeekday = (ts: number) => {
    const d = new Date(ts)
    d.setDate(1)
    const dow = d.getDay()
    return (dow + 6) % 7 // Monday first
  }
  const daysInMonth = (ts: number) => {
    const d = new Date(ts)
    return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  }
  const moveMonth = (delta: number) => {
    const d = new Date(calendarMonth)
    d.setMonth(d.getMonth() + delta)
    calendarMonth = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
    selectedDateKey = ''
  }
  const monthLabel = (ts: number) =>
    new Date(ts).toLocaleString(undefined, { month: 'long', year: 'numeric' })
  const weekLabel = (startTs: number) => {
    const start = new Date(startTs)
    const end = new Date(startTs)
    end.setDate(end.getDate() + 6)
    return `${start.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
  }

  const loadPlans = async () => {
    loading = true
    error = ''
    try {
      const res = await fetch('/api/planned-workouts')
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to load plans')
      plans = data?.items ?? []
    } catch (err) {
      error = (err as any)?.message ?? 'Failed to load plans'
    } finally {
      loading = false
      computeToday()
    }
  }

  const computeToday = () => {
    const key = dayKey(Date.now())
    todayPlan = plans.find((p) => dayKey(p.planned_for) === key) ?? null
  }

  const selectTemplate = (tmpl: WorkoutTemplate) => {
    if (tmpl?.yaml_source) {
      editTitle = tmpl.name ?? editTitle
      editYaml = tmpl.yaml_source
      workoutChosen = true
      editError = ''
    }
    libraryModalOpen = false
  }

  const openLibrary = async () => {
    libraryModalOpen = true
    if (libraryLoading) return
    libraryLoading = true
    libraryError = ''
    try {
      const res = await fetch('/api/workouts')
      if (!res.ok) throw new Error('Could not load your workouts. Please try again.')
      const data = await res.json()
      libraryWorkouts = (data.workouts ?? []).map((workout: any) => {
        const parsed = tryParsePlan(workout.yaml_source ?? '')
        return { ...workout, roundCount: parsed.plan?.rounds?.length, totals: parsed.plan ? computeTotals(parsed.plan) : null }
      }).sort((a: any, b: any) => Number(a.is_template) - Number(b.is_template))
    } catch (err) {
      libraryError = (err as Error).message
    } finally {
      libraryLoading = false
    }
  }

  const buildCustom = () => {
    workoutChosen = true
    advancedOpen = true
    if (!editTitle) editTitle = previewResult.plan?.title || 'Custom workout'
  }

  const openNew = (dateKey?: string) => {
    advancedOpen = false
    workoutChosen = false
    editError = ''
    editId = null
    editVersion = undefined
    editTitle = ''
    editYaml = defaultPlanSource
    editNotes = ''
    editTags = []
    newTag = ''
    editDate = dateKey ?? dayKey(Date.now())
    editOpen = true
  }

  const openDuplicate = (plan: Planned) => {
    duplicateSource = plan
    duplicateDate = selectedDateKey || dayKey(plan.planned_for)
    duplicateCopyMeta = true
    duplicateOpen = true
  }

  const openShare = (plan: Planned) => {
    shareTarget = plan
    shareDefaultDate = dayKey(plan.planned_for)
    shareModalOpen = true
  }

  const closeShare = () => {
    shareModalOpen = false
    shareTarget = null
  }

  const closeDuplicate = () => {
    duplicateOpen = false
    duplicateSource = null
  }

  const closeEdit = () => {
    if (editSaving) return
    editOpen = false
    libraryModalOpen = false
  }

  const closeDeleteConfirm = () => {
    confirmDeleteId = null
    deleteError = ''
    deleteStatus = ''
  }

  const openEdit = (plan: Planned) => {
    advancedOpen = false
    workoutChosen = true
    editError = ''
    editId = plan.id
    editVersion = plan.updated_at
    editTitle = plan.title ?? ''
    editYaml = plan.yaml_source ?? ''
    editNotes = plan.notes ?? ''
    editTags = (plan.tags ?? []).map((t) => t.trim()).filter(Boolean)
    editDate = dayKey(plan.planned_for)
    editOpen = true
  }

  const savePlan = async () => {
    if (editSaving || !workoutChosen) return
    const plannedFor = new Date(`${editDate}T12:00:00`).getTime()
    if (!Number.isFinite(plannedFor) || !editTitle.trim() || previewResult.error) {
      editError = 'Choose a date, enter a title, and check the workout configuration.'
      return
    }
    editSaving = true
    editError = ''
    try {
      const res = await fetch('/api/planned-workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editId, expectedUpdatedAt: editVersion,
          title: editTitle,
          plannedFor,
          yaml_source: editYaml,
          notes: editNotes,
          tags: editTags
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to save plan')
      const item: Planned | null = data?.item ?? null
      if (item) {
        const existing = plans.find((p) => p.id === item.id)
        plans = existing ? plans.map((p) => (p.id === item.id ? item : p)) : [...plans, item]
      }
      const key = dayKey(plannedFor)
      selectedDateKey = key
      const d = new Date(plannedFor)
      calendarMonth = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
      // ensure full refresh from backend so calendar updates without reload
      await loadPlans()
      editOpen = false
      computeToday()
      pushToast('Planned workout saved.', 'success')
    } catch (err) {
      editError = (err as any)?.message ?? 'Failed to save plan'
    } finally {
      editSaving = false
    }
  }

  const handleDuplicateSave = async () => {
    if (!duplicateSource) return
    const plannedFor = new Date(duplicateDate + 'T12:00:00').getTime()
    if (!plannedFor) {
      error = 'Invalid date'
      return
    }
    try {
      const res = await fetch('/api/planned-workouts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: duplicateSource.title,
          plannedFor,
          yaml_source: duplicateSource.yaml_source,
          notes: duplicateCopyMeta ? duplicateSource.notes : '',
          tags: duplicateCopyMeta ? duplicateSource.tags : []
        })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to duplicate plan')
      const item: Planned | null = data?.item ?? null
      if (item) {
        plans = [...plans, item]
      }
      const key = dayKey(plannedFor)
      selectedDateKey = key
      const d = new Date(plannedFor)
      calendarMonth = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
      await loadPlans()
      computeToday()
      pushToast('Workout duplicated.', 'success')
    } catch (err) {
      error = (err as any)?.message ?? 'Failed to duplicate plan'
      pushToast(error, 'error')
    } finally {
      closeDuplicate()
    }
  }

  const requestDeletePlan = (id: string) => {
    confirmDeleteId = id
    deleteStatus = ''
    deleteError = ''
  }

  const deletePlan = async (id: string) => {
    deleteStatus = 'Deleting…'
    deleteError = ''
    try {
      const res = await fetch(`/api/planned-workouts/${id}`, { method: 'DELETE' })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error) throw new Error(data?.error ?? 'Failed to delete plan')
      plans = plans.filter((p) => p.id !== id)
      await loadPlans()
      computeToday()
      deleteStatus = 'Deleted'
      pushToast('Planned workout deleted.', 'success')
      setTimeout(() => (deleteStatus = ''), 1500)
      confirmDeleteId = null
    } catch (err) {
      deleteStatus = ''
      deleteError = (err as any)?.message ?? 'Failed to delete plan'
      pushToast(deleteError, 'error')
    }
  }

  const inviteForId = (id: string) => $shares?.pending?.find((inv) => inv.id === id)

  const acceptInvite = async (id: string) => {
    const invite = inviteForId(id)
    if (!invite) return
    const dateStr =
      inviteDates[id] || (invite.planned_for ? dayKey(invite.planned_for) : '')
    const plannedFor = dateStr ? new Date(dateStr + 'T12:00:00').getTime() : null
    if (!plannedFor) {
      inviteError = { ...inviteError, [id]: 'Select a valid date.' }
      return
    }
    inviteStatus = { ...inviteStatus, [id]: 'Saving…' }
    inviteError = { ...inviteError, [id]: '' }
    try {
      const res = await fetch(`/api/shared-workouts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'accept', plannedFor })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to accept')
      await loadPendingCount()
      await loadPlans()
      inviteStatus = { ...inviteStatus, [id]: 'Added to planner.' }
      pushToast('Invite added to planner.', 'success')
      setTimeout(() => {
        inviteStatus = { ...inviteStatus, [id]: '' }
      }, 2000)
    } catch (err) {
      inviteError = { ...inviteError, [id]: (err as any)?.message ?? 'Failed to accept' }
      inviteStatus = { ...inviteStatus, [id]: '' }
      pushToast(inviteError[id] || 'Failed to accept invite', 'error')
    }
  }

  const rejectInvite = async (id: string) => {
    inviteStatus = { ...inviteStatus, [id]: 'Updating…' }
    inviteError = { ...inviteError, [id]: '' }
    try {
      const res = await fetch(`/api/shared-workouts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reject' })
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data?.error ?? 'Failed to reject')
      await loadPendingCount()
      inviteStatus = { ...inviteStatus, [id]: 'Rejected.' }
      pushToast('Invite rejected.', 'success')
      setTimeout(() => {
        inviteStatus = { ...inviteStatus, [id]: '' }
      }, 1500)
    } catch (err) {
      inviteError = { ...inviteError, [id]: (err as any)?.message ?? 'Failed to reject' }
      inviteStatus = { ...inviteStatus, [id]: '' }
      pushToast(inviteError[id] || 'Failed to reject invite', 'error')
    }
  }

  const addTag = () => {
    const t = newTag.trim()
    if (!t) return
    if (editTags.includes(t)) {
      newTag = ''
      return
    }
    editTags = [...editTags, t].slice(0, 8)
    newTag = ''
  }

  const openSettings = () => openSettingsModal()

  const updatePlanSource = (mutate: (plan: any) => void) => {
    const parsed = tryParsePlan(editYaml)
    if (parsed.error || !parsed.plan) return
    const nextPlan = parsed.raw
    mutate(nextPlan)
    editYaml = YAML.stringify(nextPlan)
  }

  const openPlanEditor = () => {
    planEditorOpen = true
  }

  const setInviteDate = (id: string, value: string) => {
    inviteDates = { ...inviteDates, [id]: value }
  }

  const defaultInviteDate = (invite: any) =>
    invite?.planned_for ? dayKey(invite.planned_for) : ''

  const closePlanEditor = () => {
    planEditorOpen = false
  }

  const handlePlanSave = ({ values }: PlanEdit) => {
    updatePlanSource((plan) => {
      const nextTitle = values.title?.trim()
      plan.title = nextTitle || plan.title || 'Planned session'
      const nextDescription = values.description?.trim?.() ?? ''
      if (nextDescription) {
        plan.description = nextDescription
      } else {
        delete plan.description
      }
      plan.preStartSeconds = coerceSeconds(values.preStartSeconds ?? plan.preStartSeconds)
      const nextLabel = values.preStartLabel?.trim?.() ?? ''
      if (nextLabel) {
        plan.preStartLabel = nextLabel
      } else {
        delete plan.preStartLabel
      }
    })
    closePlanEditor()
  }

  const openRoundEditor = (round: any, index: number) => {
    roundEditorData = round
    roundEditorIndex = index
    roundEditorOpen = true
  }

  const closeRoundEditor = () => {
    roundEditorOpen = false
    roundEditorData = null
    roundEditorIndex = null
  }

  const handleRoundSave = (detail: RoundEdit) => {
    const roundIndex = Number(detail.roundIndex ?? roundEditorIndex)
    if (!Number.isInteger(roundIndex) || roundIndex < 0) {
      closeRoundEditor()
      return
    }
    const { values } = detail
    updatePlanSource((plan) => {
      if (!Array.isArray(plan.rounds) || !plan.rounds[roundIndex]) return
      const target = plan.rounds[roundIndex]
      target.label = values.label?.trim?.() || target.label || `Round ${roundIndex + 1}`
      target.repetitions = coerceRepetitions(values.repetitions ?? target.repetitions)
      target.restAfterSeconds = coerceSeconds(values.restAfterSeconds ?? target.restAfterSeconds)
      if (
        values.transitionAfterSeconds === undefined ||
        values.transitionAfterSeconds === null ||
        values.transitionAfterSeconds === ''
      ) {
        delete target.transitionAfterSeconds
      } else {
        target.transitionAfterSeconds = coerceSeconds(values.transitionAfterSeconds)
      }
    })
    closeRoundEditor()
  }

  const openSetEditor = (roundIndex: number, setIndex: number) => {
    setEditorRoundIndex = roundIndex
    setEditorSetIndex = setIndex
    const parsed = tryParsePlan(editYaml)
    const setData =
      parsed.plan?.rounds?.[roundIndex]?.sets && parsed.plan.rounds[roundIndex].sets[setIndex]
    setEditorData = setData ?? null
    setEditorOpen = true
  }

  const closeSetEditor = () => {
    setEditorOpen = false
    setEditorRoundIndex = null
    setEditorSetIndex = null
    setEditorData = null
  }

  const handleSetSave = (detail: SetEdit) => {
    const roundIndex = Number(detail.roundIndex ?? setEditorRoundIndex)
    const setIndex = Number(detail.setIndex ?? setEditorSetIndex)
    if (!Number.isInteger(roundIndex) || roundIndex < 0 || !Number.isInteger(setIndex) || setIndex < 0) {
      closeSetEditor()
      return
    }
    const { values } = detail
    updatePlanSource((plan) => {
      if (!Array.isArray(plan.rounds) || !plan.rounds[roundIndex]) return
      const round = plan.rounds[roundIndex]
      if (!Array.isArray(round.sets) || !round.sets[setIndex]) return
      const target = round.sets[setIndex]
      target.label = values.label?.trim?.() || target.label || `Set ${setIndex + 1}`
      target.workSeconds = coerceSeconds(values.workSeconds ?? target.workSeconds)
      target.restSeconds = coerceSeconds(values.restSeconds ?? target.restSeconds)
      target.transitionSeconds = coerceSeconds(values.transitionSeconds ?? target.transitionSeconds)
      target.repetitions = coerceRepetitions(values.repetitions ?? target.repetitions)
      const rpm = values.targetRpm
      if (rpm === null || rpm === undefined) {
        delete target.targetRpm
      } else {
        target.targetRpm = Math.max(Number(rpm) || 0, 0)
      }
    })
    closeSetEditor()
  }

  const formatDuration = (seconds?: number | null) => {
    const safe = Number(seconds)
    if (!Number.isFinite(safe) || safe <= 0) return '0s'
    const mins = Math.floor(safe / 60)
    const secs = Math.round(safe % 60)
    if (mins <= 0) return `${secs}s`
    if (secs === 0) return `${mins}m`
    return `${mins}m ${secs}s`
  }

  const extractYaml = (content: string) => {
    if (!content) return ''
    const fenceMatch = content.match(/```(?:yaml)?\s*([\s\S]*?)```/i)
    if (fenceMatch) return fenceMatch[1].trim()
    return content.trim()
  }

  const applyYamlSource = (yaml: string) => {
    const result = tryParsePlan(yaml)
    if (result.error || !result.plan) {
      throw result.error ?? new Error('Invalid workout YAML')
    }
    editYaml = yaml
    previewResult = result
    previewTotals = computeTotals(result.plan)
  }

  let previewResult: { plan: any | null; error: Error | null } = $derived(tryParsePlan(editYaml))
  let previewTotals: { work: number; rest: number; total: number } | null = $derived(previewResult.plan ? computeTotals(previewResult.plan) : null)
  let timelinePreview = $derived(previewResult.plan ? buildTimeline(previewResult.plan) : [])

  const summarizeYaml = (yaml: string) => {
    const { plan } = tryParsePlan(yaml)
    if (!plan) return null
    const totals = computeTotals(plan)
    return { totals, blocks: totals.total ? buildPlannedSummary(plan) : [] }
  }
  const summaries = new Map<string, ReturnType<typeof summarizeYaml>>()
  const summaryFor = (yaml?: string | null) => {
    if (!yaml) return null
    if (!summaries.has(yaml)) {
      if (summaries.size >= 64) summaries.delete(summaries.keys().next().value!)
      summaries.set(yaml, summarizeYaml(yaml))
    }
    return summaries.get(yaml)
  }

  const generateWorkoutFromAi = async () => {
    const description = aiPrompt.trim()
    if (!description) {
      aiError = 'Describe the workout before generating.'
      aiStatus = ''
      return
    }
    const key = openAiKey.trim()
    if (!key) {
      aiError = 'Add your OpenAI API key to generate workouts.'
      aiStatus = ''
      return
    }

    aiError = ''
    aiStatus = 'Contacting OpenAI…'
    isGenerating = true

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify({
          model: OPENAI_CHAT_MODEL,
          temperature: 0.7,
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: `Create a workout YAML configuration that matches this description:\n${description}`
            }
          ]
        })
      })

      if (!response.ok) {
        const errorText = await response.text()
        throw new Error(`OpenAI request failed: ${response.status} ${errorText}`)
      }

      const data = await response.json()
      const content = data?.choices?.[0]?.message?.content ?? ''
      const yaml = extractYaml(content)
      if (!yaml) {
        throw new Error('OpenAI response did not contain YAML output.')
      }

      applyYamlSource(yaml)
      editTitle = previewResult.plan?.title ?? editTitle
      aiStatus = 'Workout generated. Review and adjust as needed.'
      aiError = ''
      pushToast('Workout generated from AI.', 'success')
    } catch (error) {
      console.warn('OpenAI workout generation error', error)
      aiError = (error as any)?.message ?? 'Failed to generate workout.'
      aiStatus = ''
      pushToast(aiError || 'Failed to generate workout.', 'error')
    } finally {
      isGenerating = false
    }
  }

  const modifyWorkoutWithAi = async () => {
    const instructions = aiEditInstructions.trim()
    if (!instructions) {
      aiEditError = 'Describe how to modify the current workout.'
      aiEditStatus = ''
      return
    }
    const key = openAiKey.trim()
    if (!key) {
      aiEditError = 'Add your OpenAI API key to modify workouts.'
      aiEditStatus = ''
      return
    }

    aiEditError = ''
    aiEditStatus = 'Contacting OpenAI…'
    isAiEditing = true

    const userContent = `Here is the current workout YAML:\n${editYaml}\n\nApply these changes:\n${instructions}\n\nKeep IDs stable when possible and return YAML only.`

    try {
      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${key}`
        },
        body: JSON.stringify({
          model: OPENAI_CHAT_MODEL,
          temperature: 0.7,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userContent }
          ]
        })
      })

      if (!response.ok) {
        const errorText = await response.text()
        throw new Error(`OpenAI request failed: ${response.status} ${errorText}`)
      }

      const data = await response.json()
      const content = data?.choices?.[0]?.message?.content ?? ''
      const yaml = extractYaml(content)
      if (!yaml) {
        throw new Error('OpenAI response did not contain YAML output.')
      }

      applyYamlSource(yaml)
      aiEditStatus = 'Workout updated. Review and apply changes as needed.'
      aiEditError = ''
      pushToast('Workout updated.', 'success')
    } catch (error) {
      console.warn('OpenAI workout edit error', error)
      aiEditError = (error as any)?.message ?? 'Failed to modify workout.'
      aiEditStatus = ''
      pushToast(aiEditError || 'Failed to modify workout.', 'error')
    } finally {
      isAiEditing = false
    }
  }

  const groupByDay = (items: Planned[]) => {
    const days = new Map<string, Planned[]>()
    for (const item of items) {
      const key = dayKey(item.planned_for)
      const list = days.get(key)
      if (list) list.push(item)
      else days.set(key, [item])
    }
    return days
  }
  let plansByDay = $derived(groupByDay(plans))
  let selectedDayPlans = $derived(plansByDay.get(selectedDateKey ?? '') ?? [])
  const todayKey = dayKey(Date.now())
  $effect(() => {
    mobileWeekStart = selectedDateKey ? startOfWeek(new Date(`${selectedDateKey}T12:00:00`).getTime()) : mobileWeekStart
  })
  let mobileWeekDays = $derived(Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mobileWeekStart)
    d.setDate(d.getDate() + i)
    const ts = d.getTime()
    return { key: dayKey(ts), label: d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' }) }
  }))

  const openTimer = (plan: Planned, mode: 'timer' | 'big') => {
    const id = plan.id
    if (!id) return
    const base = mode === 'big' ? '/big-picture' : '/timer'
    window.location.href = `${base}?planned=${encodeURIComponent(id)}`
  }

  $effect(() => {
    if ($shares?.pending?.length) {
      const next = { ...inviteDates }
      let changed = false
      for (const inv of $shares.pending) {
        if (!next[inv.id]) {
          next[inv.id] = defaultInviteDate(inv)
          changed = true
        }
      }
      if (changed) inviteDates = next
    }
  })

  const shiftWeek = (delta: number) => {
    const next = new Date(mobileWeekStart)
    next.setDate(next.getDate() + delta * 7)
    mobileWeekStart = startOfWeek(next.getTime())
    const key = dayKey(mobileWeekStart)
    selectedDateKey = key
    calendarMonth = new Date(next.getFullYear(), next.getMonth(), 1).getTime()
  }

  onMount(() => {
    const params = new URLSearchParams(location.search)
    const requested = params.get('day')
    const shareId = params.get('share')
    const stamp = requested && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? Date.parse(requested + 'T12:00:00') : NaN
    const selected = Number.isFinite(stamp) && dayKey(stamp) === requested ? new Date(stamp) : new Date()
    calendarMonth = new Date(selected.getFullYear(), selected.getMonth(), 1).getTime()
    selectedDateKey = dayKey(selected.getTime())
    lastScrolledDay = selectedDateKey
    mobileWeekStart = startOfWeek(selected.getTime())
    let active = true
    void loadPlans().then(async () => {
      if (!shareId || !active) return
      try {
        let plan = plans.find(item => item.id === shareId)
        if (!plan) {
          const res = await fetch('/api/planned-workouts/' + encodeURIComponent(shareId))
          if (res.ok) plan = (await res.json()).item
        }
        if (!active) return
        if (!plan) throw new Error()
        selectedDateKey = dayKey(plan.planned_for)
        const date = new Date(plan.planned_for)
        calendarMonth = new Date(date.getFullYear(),date.getMonth(),1).getTime()
        replaceState('/plan?day=' + selectedDateKey,{})
        openShare(plan)
      } catch {
        if (active) pushToast('This plan is unavailable in the current account.', 'error')
      }
    })
    loadPendingCount()
    return () => { active = false }
  })

  $effect(() => {
    if (browser && selectedDateKey && dayDetailEl && selectedDateKey !== lastScrolledDay && window.innerWidth < 760) {
      lastScrolledDay = selectedDateKey
      requestAnimationFrame(() =>
        dayDetailEl?.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
      )
    }
  })

  const setHoverPlan = (
    plan: Planned | null,
    alignX: 'left' | 'right' = 'right',
    anchorEl?: HTMLElement | null
  ) => {
    if (!plan) {
      hoverPlan = null
      hoverSummary = []
      hoverTotals = null
      return
    }
    hoverAlignX = alignX
    if (anchorEl && calendarShellEl) {
      const shellRect = calendarShellEl.getBoundingClientRect()
      const rect = anchorEl.getBoundingClientRect()
      const cardWidth = 360
      const cardHeight = browser
        ? Math.min(Math.max(window.innerHeight * 0.6, 320), 720)
        : 420
      const gutter = 12
      const maxLeft = Math.max(gutter, shellRect.width - cardWidth - gutter)
      const spaceRight = shellRect.right - rect.right
      const spaceLeft = rect.left - shellRect.left
      const placeRight = spaceRight >= spaceLeft
      hoverAlignX = placeRight ? 'right' : 'left'
      const desiredLeft =
        hoverAlignX === 'right'
          ? rect.right - shellRect.left + gutter
          : rect.left - shellRect.left - cardWidth - gutter
      hoverLeft = Math.min(Math.max(desiredLeft, gutter), maxLeft)

      const spaceBelow = shellRect.bottom - rect.bottom
      const spaceAbove = rect.top - shellRect.top
      const placeBelow = spaceBelow >= cardHeight || spaceBelow >= spaceAbove
      hoverAlignY = placeBelow ? 'below' : 'above'
      const desiredTop =
        hoverAlignY === 'below'
          ? rect.bottom - shellRect.top + gutter
          : rect.top - shellRect.top - cardHeight - gutter
      const maxTop = Math.max(gutter, shellRect.height - cardHeight - gutter)
      hoverTop = Math.min(Math.max(desiredTop, gutter), maxTop)
    }
    hoverPlan = plan
    const summary = summaryFor(plan.yaml_source)
    hoverTotals = summary?.totals ?? null
    hoverSummary = summary?.blocks ?? []
  }

</script>

<div class="planner-page">
  <header class="route-heading">
    <h1>Planner</h1>
    <a class="wod-entry" href={'/wod?day=' + (selectedDateKey || todayKey)}><i class="ri-equalizer-line" aria-hidden="true"></i>Build WOD</a>
  </header>

  {#if loading}
    <p>Loading…</p>
  {:else if error}
    <p class="error">{error}</p>
  {:else}
    <section class={['today-block', { 'no-plan': !todayPlan }]}>
      <div class="today-head">
        <div>
          <p class="eyebrow">Today</p>
          <h3>{new Date().toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}</h3>
        </div>
      </div>
      {#if todayPlan}
        <div class="today-card">
          <div>
            <h4>{todayPlan.title || 'Planned workout'}</h4>
            {#if todayPlan.tags?.length}
              <div class="tag-row">
                {#each todayPlan.tags as tag}
                  <span class="tag-chip">{tag}</span>
                {/each}
              </div>
            {/if}
            {#if todayPlan.notes}<p class="muted small">{todayPlan.notes}</p>{/if}
          </div>
          <div class="today-actions">
            <button class="primary" onclick={() => openTimer(todayPlan!, 'timer')}><i class="ri-play-fill" aria-hidden="true"></i> Start workout</button>
            <button class="ghost" onclick={() => openTimer(todayPlan!, 'big')}>Big Picture</button>
            <button class="ghost" onclick={() => openEdit(todayPlan!)}>Edit</button>
            <ActionMenu context={todayPlan.title || 'Planned workout'}>
              {#if todayPlan.plan_json?.wod}
                <a href={'/wod?planned=' + encodeURIComponent(todayPlan.id)}>Adapt WOD</a>
              {/if}
              <button type="button" onclick={() => openShare(todayPlan!)}>Share</button>
              <button type="button" onclick={() => openDuplicate(todayPlan!)}>Duplicate</button>
              <button class="danger" type="button" onclick={() => requestDeletePlan(todayPlan!.id)}>Delete</button>
            </ActionMenu>
          </div>
        </div>
      {:else}
        <p class="muted small">No plan for today.</p>
      {/if}
    </section>

    <section class="calendar-shell" bind:this={calendarShellEl} role="presentation" onmouseleave={() => setHoverPlan(null)}>
      <div class="week-head mobile-only">
        <div class="month-nav">
          <button class="ghost" aria-label="Previous week" onclick={() => shiftWeek(-1)}>←</button>
          <strong>{weekLabel(mobileWeekStart)}</strong>
          <button class="ghost" aria-label="Next week" onclick={() => shiftWeek(1)}>→</button>
        </div>
        <div class="inline-actions">
          <button class="primary" onclick={() => openNew(selectedDateKey || dayKey(mobileWeekStart))}>
            Add workout
          </button>
        </div>
      </div>
      <div class="week-list mobile-only">
        {#each mobileWeekDays as dayInfo}
          {const itemsForDay = $derived(plansByDay.get(dayInfo.key) ?? [])}
          <button
            type="button"
            class={['week-row', { active: selectedDateKey === dayInfo.key }]}
            onclick={() => (selectedDateKey = dayInfo.key)}
            onmouseenter={() => setHoverPlan(itemsForDay[0] ?? null)}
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
                  <div class="week-row__item">
                    <span class="dot"></span>
                    <span class="week-row__title">{it.title || 'Workout'}</span>
                  </div>
                {/each}
              </div>
            {:else}
              <span class="muted tiny">No workouts</span>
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
        <div class="inline-actions">
          <button
            class="primary"
            onclick={() => openNew(selectedDateKey || dayKey(calendarMonth))}
          >
            Add workout
          </button>
        </div>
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
          {const itemsForDay = $derived(plansByDay.get(key) ?? [])}
          {const colIndex = $derived((startOfMonthWeekday(calendarMonth) + day - 1) % 7)}
          <button
            type="button"
            class={['day', { active: selectedDateKey === key }]}
            aria-current={key === todayKey ? "date" : undefined}
            onclick={() => (selectedDateKey = key)}
            onmouseenter={(event) =>
              setHoverPlan(itemsForDay[0] ?? null, colIndex >= 4 ? 'right' : 'left', event.currentTarget as HTMLElement)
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
                  {const hrTag = $derived(it.tags?.includes('hr') || false)}
                  <div
                    class="day-row"
                    title={`${it.title || 'Workout'}`}
                    onmouseenter={(event) =>
                      setHoverPlan(it, colIndex >= 4 ? 'right' : 'left', event.currentTarget as HTMLElement)
                    }
                    role="presentation"
                  >
                    <span class="dot"></span>
                    <div class="day-row-body">
                      <span class="day-row-title">{it.title || 'Workout'}</span>
                      <div class="day-row-meta">
                        {#if hrTag}<span class="day-row-hr">HR</span>{/if}
                      </div>
                    </div>
                  </div>
                {/each}
              </div>
            {/if}
          </button>
        {/each}
        {#each Array((7 - (startOfMonthWeekday(calendarMonth) + daysInMonth(calendarMonth)) % 7) % 7) as _}
          <div class="day empty"></div>
        {/each}
      </div>
      {#if hoverPlan}
        <div
          class={['hover-card', { visible: !!hoverPlan, left: hoverAlignX === 'left', right: hoverAlignX === 'right', above: hoverAlignY === 'above', below: hoverAlignY === 'below' }]}
          style={`left:${hoverLeft}px; top:${hoverTop}px;`}
        >
          <div class="hover-head">
            <div>
              <p class="eyebrow">Preview</p>
              <h4>{hoverPlan.title || 'Workout'}</h4>
              <p class="muted tiny">
                {new Date(hoverPlan.planned_for).toLocaleDateString()}
                {#if hoverTotals}
                  · {formatDuration(hoverTotals.total)}
                {/if}
              </p>
              {#if hoverPlan.tags?.length}
                <div class="tag-row">
                  {#each hoverPlan.tags.slice(0, 3) as tag}
                    <span class="tag-chip">{tag}</span>
                  {/each}
                  {#if hoverPlan.tags.length > 3}
                    <span class="tag-chip muted">+{hoverPlan.tags.length - 3}</span>
                  {/if}
                </div>
              {/if}
            </div>
          </div>
          {#if hoverSummary.length}
            <SessionBlocks blocks={hoverSummary} compact />
          {:else if hoverTotals}
            <p class="muted tiny">
              Total {formatDuration(hoverTotals.total)} · Work {formatDuration(hoverTotals.work)} · Rest {formatDuration(hoverTotals.rest)}
            </p>
          {/if}
        </div>
      {/if}
    </section>

    {#if $shares.pending.length}
    <section class="shares-block">
      <div class="shares-head">
        <div>
          <p class="eyebrow">Incoming shares</p>
          <h3>Shared with you</h3>
        </div>
        <p class="muted small">Accept to add to your planner.</p>
      </div>
      {#if !$shares.loaded && !$shares.pending.length}
        <p class="muted small">Loading shared workouts…</p>
      {:else if $shares.pending.length === 0}
        <p class="muted small">No pending shared workouts.</p>
      {:else}
        <div class="list">
          {#each $shares.pending as invite}
            <article class="card">
              <div class="card-header">
                <div>
                  <p class="muted small">From {invite.sender_username ?? 'someone'}</p>
                  <h4>{invite.title || 'Workout'}</h4>
                  {#if invite.message}
                    <p class="muted small">“{invite.message}”</p>
                  {/if}
                  {#if invite.tags?.length}
                    <div class="tag-row">
                      {#each invite.tags as tag}
                        <span class="tag-chip">{tag}</span>
                      {/each}
                    </div>
                  {/if}
                  {#if summaryFor(invite.yaml_source)?.totals}
                    {const totals = $derived(summaryFor(invite.yaml_source)?.totals!)}
                    <p class="muted small">
                      Total {formatDuration(totals.total)} · Work {formatDuration(totals.work)} · Rest {formatDuration(totals.rest)}
                    </p>
                  {/if}
                </div>
                <div class="actions">
                  <input
                    type="date"
                    value={inviteDates[invite.id] || defaultInviteDate(invite)}
                    oninput={(e) => setInviteDate(invite.id, (e.target as HTMLInputElement).value)}
                  />
                  <button class="primary" onclick={() => acceptInvite(invite.id)}>
                    Accept
                  </button>
                  <button class="ghost danger" onclick={() => rejectInvite(invite.id)}>Reject</button>
                </div>
              </div>
              {#if summaryFor(invite.yaml_source)?.blocks.length}
                {const summaryBlocks = $derived(summaryFor(invite.yaml_source)!.blocks)}
                <SessionBlocks blocks={summaryBlocks} showSingle />
                  {/if}
              {#if inviteStatus[invite.id]}
                <p class="status">{inviteStatus[invite.id]}</p>
              {/if}
              {#if inviteError[invite.id]}
                <p class="error">{inviteError[invite.id]}</p>
              {/if}
            </article>
          {/each}
        </div>
      {/if}
    </section>

    {/if}
    <section class="day-detail" bind:this={dayDetailEl}>
      <div class="day-head">
        <h3>{selectedDateKey ? new Date(`${selectedDateKey}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : 'Select a day'}</h3>
        {#if selectedDateKey}
          <div class="actions">
            <a class="wod-entry compact" href={'/wod?day=' + selectedDateKey} aria-label={'Build WOD for ' + selectedDateKey}>WOD</a>
            <button class="ghost" onclick={() => openNew(selectedDateKey)}><i class="ri-add-line" aria-hidden="true"></i> Add workout</button>
          </div>
        {/if}
      </div>
      {#if selectedDayPlans.length === 0}
        <p class="muted small">No planned workouts for this day.</p>
      {:else}
        <div class="list">
          {#each selectedDayPlans as item (item.id)}
            <article class="card">
              <div class="card-header">
                <div>
                  <h4>{item.title || 'Workout'}</h4>
                  {#if summaryFor(item.yaml_source)?.totals}
                    {const totals = $derived(summaryFor(item.yaml_source)?.totals!)}
                    <p class="muted small">
                      Total {formatDuration(totals.total)} · Work {formatDuration(totals.work)} · Rest {formatDuration(totals.rest)}
                    </p>
                  {:else}
                    <p class="muted small">{new Date(item.planned_for).toLocaleDateString()}</p>
                  {/if}
                  {#if item.tags?.length}
                    <div class="tag-row">
                      {#each item.tags as tag}
                        <span class="tag-chip">{tag}</span>
                      {/each}
                    </div>
                  {/if}
                  {#if item.notes}<p class="muted small">{item.notes}</p>{/if}
                </div>
                <div class="actions">
            <button class="primary" onclick={() => openTimer(item, 'timer')}><i class="ri-play-fill" aria-hidden="true"></i> Start workout</button>
            <button class="ghost" onclick={() => openTimer(item, 'big')}>Big Picture</button>
            <button class="ghost" onclick={() => openEdit(item)}>Edit</button>
            <ActionMenu context={item.title || 'Planned workout'}>
              {#if item.plan_json?.wod}
                <a href={'/wod?planned=' + encodeURIComponent(item.id)}>Adapt WOD</a>
              {/if}
              <button type="button" onclick={() => openShare(item)}>Share</button>
              <button type="button" onclick={() => openDuplicate(item)}>Duplicate</button>
              <button class="danger" type="button" onclick={() => requestDeletePlan(item.id)}>Delete</button>
            </ActionMenu>
          </div>
              </div>
              {#if summaryFor(item.yaml_source)?.blocks.length}
                {const summaryBlocks = $derived(summaryFor(item.yaml_source)!.blocks)}
                <SessionBlocks blocks={summaryBlocks} />
                  {/if}
            </article>
          {/each}
        </div>
      {/if}
    </section>
  {/if}

{#if duplicateOpen}
  <div
    class="modal-backdrop"
    role="button"
    tabindex="0"
    aria-label="Close modal"
    onclick={closeDuplicate}
    onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeDuplicate()}
  ></div>
  <div class="edit-modal" role="dialog" aria-modal="true" aria-label="Duplicate workout" {@attach modal(() => ({ onClose: closeDuplicate }))}>
    <header>
      <h3>Duplicate workout</h3>
      <button class="ghost" onclick={closeDuplicate} aria-label="Close">✕</button>
    </header>
    <div class="form">
      <label>
        <span class="muted small">Target date</span>
        <input type="date" bind:value={duplicateDate} />
      </label>
      <label class="inline-checkbox">
        <input type="checkbox" bind:checked={duplicateCopyMeta} />
        <span class="muted small">Copy notes and tags</span>
      </label>
    </div>
    <div class="actions">
      <button class="primary" onclick={handleDuplicateSave}>Duplicate</button>
      <button class="ghost" onclick={closeDuplicate}>Cancel</button>
    </div>
  </div>
{/if}

{#if confirmDeleteId}
  <div
    class="modal-backdrop"
    role="button"
    tabindex="0"
    aria-label="Close modal"
    onclick={closeDeleteConfirm}
    onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeDeleteConfirm()}
  ></div>
  <div class="confirm-modal" role="dialog" aria-modal="true" aria-label="Delete planned workout" {@attach modal(() => ({ onClose: closeDeleteConfirm }))}>
    <p>Delete this planned workout?</p>
    <p class="muted small">{confirmDeletePlan?.title || 'Planned workout'}</p>
    {#if deleteError}<p class="error small">{deleteError}</p>{/if}
    <div class="actions">
      <button
        class="ghost"
        onclick={closeDeleteConfirm}
      >
        Cancel
      </button>
      <button
        class="danger"
        disabled={deleteStatus === 'Deleting…'}
        onclick={() => confirmDeleteId && deletePlan(confirmDeleteId)}
      >
        {deleteStatus || 'Delete'}
      </button>
    </div>
  </div>
{/if}

{#if shareModalOpen && shareTarget}
  {#await import('$lib/components/SharePlanModal.svelte') then { default: SharePlanModal }}
    <SharePlanModal
      open={shareModalOpen}
      title={shareTarget.title || 'Planned workout'}
      defaultDate={shareDefaultDate}
      plannedId={shareTarget.id}
      omitLoadsByDefault={!!shareTarget.plan_json?.wod}
      onShared={() => {
        loadPendingCount()
        pushToast('Workout shared.', 'success')
        closeShare()
      }}
      onClose={closeShare}
    />
  {:catch}
    <p class="error">The sharing dialog could not be loaded.</p>
  {/await}
{/if}

{#if editOpen}
  <div
    class="modal-backdrop"
    role="button"
    tabindex="0"
    aria-label="Close modal"
    onclick={closeEdit}
    onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && closeEdit()}
  ></div>
	  <div class="edit-modal" role="dialog" aria-modal="true" aria-label={editId ? 'Edit planned workout' : 'Add planned workout'} tabindex="-1" {@attach modal(() => ({ onClose: closeEdit, closeOnEscape: !($settings.editor?.vimMode ?? false) }))}>
      <header>
        <h3>{editId ? 'Edit planned workout' : 'Add planned workout'}</h3>
        <button class="ghost" disabled={editSaving} onclick={closeEdit} aria-label="Close">✕</button>
      </header>
      <div class="form" inert={editSaving}>
        <div class="library-picker">
          <div>
            <p class="eyebrow">Start with a workout</p>
            <strong>{workoutChosen ? editTitle || 'Your workout' : 'What are you training?'}</strong>
            <p class="muted small">Your saved workouts and ready-to-use templates.</p>
          </div>
          <div class="picker-actions">
            <button class="primary" type="button" onclick={openLibrary}>{workoutChosen ? 'Change workout' : 'Choose from library'}</button>
            {#if !workoutChosen}<button class="ghost" type="button" onclick={buildCustom}>Build my own</button>{/if}
          </div>
        </div>
        {#if workoutChosen}
        <label>
          <span class="muted small">Title</span>
          <input type="text" bind:value={editTitle} placeholder="Planned workout" />
        </label>
        <label>
          <span class="muted small">Date</span>
          <input type="date" bind:value={editDate} />
        </label>
        <label>
          <span class="muted small">Notes</span>
          <textarea rows="2" bind:value={editNotes} placeholder="Optional notes"></textarea>
        </label>
        {#if previewTotals}
          <dl class="chosen-summary" aria-label="Workout overview">
            <div><dt>Total time</dt><dd>{formatDuration(previewTotals.total)}</dd></div>
            <div><dt>Work / rest</dt><dd>{formatDuration(previewTotals.work)} / {formatDuration(previewTotals.rest)}</dd></div>
            <div><dt>Rounds</dt><dd>{previewResult.plan?.rounds?.length ?? 0}</dd></div>
          </dl>
        {/if}
        <details class="advanced-editor" bind:open={advancedOpen}>
          <summary>Advanced workout details</summary>
          {#if advancedOpen}
          <p class="muted small">Tags, YAML, AI assistance, and structural editing are optional.</p>
          <label>
            <span class="muted small">Tags</span>
            <div class="tag-editor">
              {#each editTags as tag}
                <span class="tag-chip">
                  {tag}
                  <button class="ghost icon-btn" aria-label="Remove tag" onclick={() => (editTags = editTags.filter((t) => t !== tag))}>×</button>
                </span>
              {/each}
              <div class="tag-input-wrap">
                <input type="text" placeholder="Add tag" bind:value={newTag} />
                <button class="ghost small" type="button" onclick={addTag}>Add</button>
              </div>
            </div>
          </label>
          {#await import('$lib/timer/components/shared/YamlConfigEditor.svelte') then { default: YamlConfigEditor }}
            <YamlConfigEditor
              title="Configuration (YAML)"
              bind:value={editYaml}
              parseError={previewResult.error}
              hasPendingChanges={false}
              previewTotals={previewTotals}
              showActions={false}
              showShare={false}
              showNameInput={false}
              onValueChange={(source) => (editYaml = source)}
              onOpenHelp={() => (showYamlHelp = true)}
            />
          {:catch}
            <p class="error small">The enhanced editor could not be loaded. You can edit the YAML below.</p>
            <label>Workout YAML<textarea rows="12" bind:value={editYaml}></textarea></label>
          {/await}
          {#await import('$lib/timer/components/shared/AiAssistantPanel.svelte') then { default: AiAssistantPanel }}
            <AiAssistantPanel
              bind:prompt={aiPrompt}
              bind:editInstructions={aiEditInstructions}
              isGenerating={isGenerating}
              status={aiStatus}
              error={aiError}
              isEditing={isAiEditing}
              editStatus={aiEditStatus}
              editError={aiEditError}
              onGenerate={() => generateWorkoutFromAi()}
              onModify={() => modifyWorkoutWithAi()}
              onOpenSettings={openSettings}
            />
          {:catch}
            <p class="error small">The AI assistant could not be loaded.</p>
          {/await}
        {#if timelinePreview.length}
          <TimelineView phases={timelinePreview} activeIndex={-1} title="Timeline preview" />
          <RoundsSetsView
            plan={previewResult.plan}
            timeline={timelinePreview}
            showEditButtons={true}
            headerActionLabel="Edit session info"
            onEditPlan={openPlanEditor}
            onEditRound={({ round, index }) => openRoundEditor(round, index)}
            onEditSet={({ roundIndex, setIndex }) => openSetEditor(roundIndex, setIndex)}
          />
        {/if}
          {/if}
        </details>
        {/if}
      </div>
      {#if editError}<p class="error" role="alert">{editError}</p>{/if}
      <div class="actions">
        <button class="primary" disabled={editSaving || !workoutChosen} onclick={savePlan}>{editSaving ? 'Saving…' : 'Save'}</button>
        <button class="ghost" disabled={editSaving} onclick={closeEdit}>Cancel</button>
      </div>
  </div>
{/if}

{#if libraryModalOpen}
  {#await import('$lib/timer/components/LibraryModal.svelte') then { default: LibraryModal }}
    <LibraryModal
      open={libraryModalOpen}
      workouts={libraryWorkouts}
      loading={libraryLoading}
      error={libraryError}
      selectLabel="Use workout"
      onRetry={openLibrary}
      onClose={() => (libraryModalOpen = false)}
      onSelect={({ workout }) => selectTemplate(workout)}
    />
  {:catch}
    <p class="error">The workout library could not be loaded.</p>
  {/await}
{/if}

{#if showYamlHelp}
  {#await import('$lib/timer/components/YamlHelpModal.svelte') then { default: YamlHelpModal }}
    <YamlHelpModal open={showYamlHelp} onClose={() => (showYamlHelp = false)} />
  {:catch}
    <p class="error">The YAML help could not be loaded.</p>
  {/await}
{/if}
{#if planEditorOpen}
  {#await import('$lib/timer/components/PlanEditorModal.svelte') then { default: PlanEditorModal }}
    <PlanEditorModal
      open={planEditorOpen}
      title={previewResult.plan?.title}
      description={previewResult.plan?.description}
      preStartSeconds={previewResult.plan?.preStartSeconds}
      preStartLabel={previewResult.plan?.preStartLabel}
      onClose={closePlanEditor}
      onSave={handlePlanSave}
    />
  {:catch}
    <p class="error">The session editor could not be loaded.</p>
  {/await}
{/if}
{#if roundEditorOpen}
  {#await import('$lib/timer/components/RoundEditorModal.svelte') then { default: RoundEditorModal }}
    <RoundEditorModal
      open={roundEditorOpen}
      round={roundEditorData}
      roundIndex={roundEditorIndex ?? 0}
      onClose={closeRoundEditor}
      onSave={handleRoundSave}
    />
  {:catch}
    <p class="error">The round editor could not be loaded.</p>
  {/await}
{/if}
{#if setEditorOpen}
  {#await import('$lib/timer/components/SetEditorModal.svelte') then { default: SetEditorModal }}
    <SetEditorModal
      open={setEditorOpen}
      roundIndex={setEditorRoundIndex ?? 0}
      setIndex={setEditorSetIndex ?? 0}
      set={setEditorData}
      onClose={closeSetEditor}
      onSave={handleSetSave}
    />
  {:catch}
    <p class="error">The set editor could not be loaded.</p>
  {/await}
{/if}
</div>

<style>
  .planner-page {
    max-width: 1300px;
    width: min(1300px, 100%);
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  .planner-page > header { grid-area: planner-header; }
  .mobile-only { display: none; }
  .today-block,
  .calendar-shell,
  .day-detail {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    background: var(--color-surface-1);
  }
  .today-block.no-plan, .today-head > div {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: .4rem .8rem;
  }
  .today-block.no-plan { padding-block: .8rem; }
  .today-block.no-plan p, .today-head .eyebrow { margin: 0; }
  .today-head .eyebrow { color: var(--accent-ink); }
  .library-picker {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.9rem 1rem;
    border: 1px solid color-mix(in srgb, var(--color-accent) 35%, var(--color-border));
    border-radius: var(--radius-card);
    background: color-mix(in srgb, var(--color-accent) 8%, var(--color-surface-1));
  }
  .library-picker p { margin: 0.2rem 0 0; }
  .picker-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .picker-actions button { white-space: nowrap; }
  .chosen-summary { display: grid; grid-template-columns: 1fr 1.5fr 0.7fr; gap: 0.5rem; padding: 0.85rem; margin: 0; border-radius: var(--radius-control); background: var(--color-surface-3); }
  .chosen-summary dt { color: var(--color-text-muted); font-size: 0.8rem; }
  .chosen-summary dd { margin: 0.2rem 0 0; font-weight: 700; }
  .advanced-editor > summary { padding-block: 0.6rem; }
  .advanced-editor {
    border-top: 1px solid var(--color-border);
    padding-top: 0.75rem;
  }
  .advanced-editor > summary {
    cursor: pointer;
    color: var(--color-text-primary);
    font-weight: 700;
  }
  .advanced-editor > .muted { margin: 0.45rem 0 0.75rem; }
  .today-head,
  .day-head,
  .calendar-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
  }
  .today-card {
    margin-top: 0.5rem;
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.5rem;
  }
  .today-actions {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
  }
  .calendar-shell {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    position: relative;
  }
  .calendar-grid {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 1px;
    background: var(--color-border);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    overflow: hidden;
  }
  .dow {
    padding: .38rem 0;
    text-align: center;
    font-size: .79rem;
    color: var(--color-text-secondary);
    background: var(--color-surface-2);
  }
  .calendar-grid .day {
    min-height: 78px;
    border: 0;
    border-radius: 0;
    padding: .4rem;
    display: flex;
    flex-direction: column;
    text-align: left;
    gap: .2rem;
    background: var(--color-surface-1);
    font-variant-numeric: tabular-nums;
  }
  .calendar-grid .day:hover { background: var(--color-surface-2); }
  .calendar-grid .day.empty { background: var(--color-bg); }
  .calendar-grid .day.active {
    background: color-mix(in srgb, var(--color-accent) 7%, var(--color-surface-1));
    box-shadow: inset 0 0 0 2px var(--color-accent);
  }
  .day[aria-current='date'] .day-num {
    background: var(--color-accent);
    color: var(--color-on-accent);
    border-radius: 50%;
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
  }
  .day:focus-visible {
    outline: 2px solid var(--color-accent);
    outline-offset: -3px;
  }
  .day-top {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .day-num {
    width: 1.65rem;
    line-height: 1.65rem;
    text-align: center;
    font-weight: 550;
  }
  .day-count {
    font-size: 0.85rem;
    background: color-mix(in srgb, var(--color-accent) 25%, var(--color-surface-1));
    border: 1px solid color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
    color: var(--color-text-primary);
    border-radius: 999px;
    padding: 0.1rem 0.5rem;
  }
  .day-list {
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
  }
  .day-row {
    display: grid;
    grid-template-columns: 8px 1fr;
    align-items: center;
    gap: 0.3rem;
    padding: 0.1rem 0.15rem;
    border-radius: 8px;
    background: color-mix(in srgb, var(--color-surface-1) 30%, transparent);
    min-width: 0;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-accent);
    opacity: 0.6;
  }
  .day-row-body {
    display: flex;
    flex-direction: column;
    gap: 0.12rem;
    min-width: 0;
  }
  .day-row-title {
    display: -webkit-box;
    line-clamp: 2;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: normal;
    overflow-wrap: anywhere;
    color: var(--color-text-primary);
    font-size: 0.85rem;
    text-align: left;
  }
  .day-row-meta {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.75rem;
    color: var(--color-text-muted);
  }
  .day-row-hr {
    font-size: 0.75rem;
    padding: 0.08rem 0.3rem;
    border-radius: 6px;
    border: 1px solid color-mix(in srgb, var(--color-accent) 60%, var(--color-border));
    color: var(--color-accent);
  }
  .day-head h3, .card-header h4 { margin: 0; font-size: 1.05rem; }
  .card-header p { margin: .25rem 0; }
  .day-detail .card {
    border-top: 1px solid var(--color-border);
    padding-block: .9rem .25rem;
    display: flex;
    flex-direction: column;
    gap: .8rem;
    overflow-wrap: anywhere;
  }
  .card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .actions {
    display: flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .tag-row {
    display: inline-flex;
    gap: 0.35rem;
    flex-wrap: wrap;
  }
  .tag-chip {
    border: 1px solid var(--color-border);
    border-radius: 999px;
    padding: 0.2rem 0.55rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    font-size: 0.9rem;
  }
  .inline-actions {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .confirm-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 120;
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 1rem;
    min-width: 260px;
    box-shadow: 0 18px 60px rgba(0, 0, 0, 0.35);
  }
  .confirm-modal .actions {
    justify-content: flex-end;
    margin-top: 0.75rem;
  }
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.5);
    z-index: 100;
  }
  .edit-modal {
    position: fixed;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    z-index: 110;
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    width: min(960px, 95vw);
    max-height: 90vh;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .edit-modal header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }
  .inline-checkbox {
    flex-direction: row;
    align-items: center;
    gap: 0.4rem;
  }
  input, textarea {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.5rem 0.65rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    font: inherit;
    min-width: 0;
    max-width: 100%;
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
  :global(.text-button) {
    background: transparent;
    border: none;
    color: var(--color-accent);
    padding: 0.2rem 0.35rem;
    cursor: pointer;
    font-weight: 600;
  }
  :global(.text-button:hover) {
    color: var(--color-accent-hover);
    text-decoration: underline;
  }
  :global(.rounds__header-button) {
    background: color-mix(in srgb, var(--color-accent) 18%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-accent) 40%, var(--color-border));
    color: var(--color-text-primary);
  }
  :global(.mini-rounds .rounds__header) {
    display: none;
  }
  :global(.mini-rounds .rounds__list) {
    gap: 0.8rem;
  }
  :global(.mini-rounds .round) {
    padding: 1rem 1.1rem;
    gap: 0.8rem;
  }
  :global(.mini-rounds .round__header h3) {
    font-size: 1.05rem;
  }
  :global(.mini-rounds .round__header p) {
    font-size: 0.85rem;
  }
  :global(.mini-rounds .round__badge) {
    padding: 0.25rem 0.75rem;
    font-size: 0.78rem;
  }
  :global(.mini-rounds .set) {
    padding: 0.85rem 1rem;
    gap: 0.6rem;
  }
  :global(.mini-rounds .set h4) {
    font-size: 0.95rem;
  }
  :global(.mini-rounds .set p) {
    font-size: 0.85rem;
  }
  :global(.mini-rounds .segment-block) {
    padding: 0.55rem 0.65rem;
    font-size: 0.8rem;
  }
  :global(.mini-rounds .round-timeline) {
    padding: 0.6rem 0.75rem;
    gap: 0.7rem;
  }
  :global(.mini-rounds .round-rest-block) {
    padding: 0.6rem 0.7rem;
    font-size: 0.82rem;
  }
  .shares-block {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    background: color-mix(in srgb, var(--color-surface-2) 80%, transparent);
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }
  .shares-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .shares-block input[type='date'] {
    padding: 0.35rem 0.5rem;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
  }
  /* Compact summary chips (reused from history) */
  @media (max-width: 720px) {
    .library-picker { align-items: stretch; flex-direction: column; }
    .today-head {
      flex-direction: column;
      align-items: flex-start;
      gap: 0.35rem;
    }
    .today-card {
      flex-direction: column;
      align-items: stretch;
      gap: 0.75rem;
    }
    .today-actions {
      justify-content: flex-start;
      gap: 0.4rem;
    }
    .calendar-head {
      flex-wrap: wrap;
      align-items: flex-start;
      gap: 0.4rem;
    }
    .calendar-head .inline-actions {
      width: 100%;
      display: flex;
      justify-content: flex-start;
    }
    .calendar-head .inline-actions button {
      width: 100%;
    }
    .calendar-grid {
      gap: 0.35rem;
    }
    .day {
      padding: 0.45rem 0.45rem 0.4rem;
    }
    .calendar-head,
    .calendar-grid {
      display: none;
    }
    .week-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 0.5rem;
    }
    .week-head button { padding-inline: .6rem; }
    .week-list {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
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
      grid-template-columns: 10px 1fr;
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
  }
  @media (min-width: 1000px) {
    .planner-page {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(320px, 0.62fr);
      grid-template-areas:
        'planner-header planner-header'
        'today today'
        'calendar detail'
        'shares shares';
      align-items: start;
    }
    .today-block { grid-area: today; }
    .calendar-shell { grid-area: calendar; min-width: 0; }
    .day-detail { grid-area: detail; min-width: 0; }
    .shares-block { grid-area: shares; }
    .mobile-only {
      display: none;
    }
  }
  button {
    min-height: var(--control-height);
    padding: 0.5rem 0.8rem;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    cursor: pointer;
  }
  button.primary {
    background: var(--color-accent);
    color: var(--color-on-accent);
    border: none;
  }
  button.ghost {
    background: transparent;
  }
  button.danger {
    border-color: var(--color-danger);
    color: var(--color-danger);
  }
  .icon-btn {
    padding: 0 0.35rem;
  }
  .error {
    color: var(--color-danger);
  }
  .today-head h3 { margin: 0; font-size: 1rem; }
  .today-card h4 { margin: 0 0 0.4rem; font-size: 1.2rem; }
  .today-card { align-items: center; gap: 1rem; }
  .today-card > div { min-width: 0; }
  .today-actions { flex-shrink: 0; }
  .today-actions button, .card-header .actions button { min-height: var(--control-height); }
  .shares-block { order: 10; }
  .edit-modal > .actions { position: sticky; bottom: -1rem; background: var(--color-surface-2); padding-block: 0.75rem; border-top: 1px solid var(--color-border); z-index: 2; }
  @media (max-width: 640px) {
    .library-picker { flex-direction: column; align-items: stretch; }
    .picker-actions button { flex: 1; }
    .edit-modal { inset: 0; transform: none; width: 100%; max-height: 100dvh; border-radius: 0; padding-bottom: max(1rem, env(safe-area-inset-bottom)); }
    .edit-modal > .actions { margin-top: auto; }
  }
  @media (min-width: 721px) and (max-width: 1100px) {
    .today-card { flex-direction: column; align-items: stretch; }
    .today-actions { justify-content: flex-start; }
  }
</style>
