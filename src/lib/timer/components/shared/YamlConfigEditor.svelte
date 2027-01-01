<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte'
  import { validateWorkout } from '$lib/timer/lib/validateWorkout'
  import YAML from 'yaml'
  import { settings } from '$lib/stores/settings'

  interface Props {
    onValueChange?: (value: string) => void
    onOpenHelp?: () => void
    onSaveNameChange?: (value: string) => void
    onSave?: () => void
    onApply?: () => void
    onRevert?: () => void
    onReset?: () => void
    onTriggerImport?: () => void
    onExport?: () => void
    onImportChange?: (value: Event) => void
    onCopyShare?: () => void
    title?: string;
    value?: string;
    saveName?: string;
    parseError?: Error | null;
    hasPendingChanges?: boolean;
    previewTotals?: { work: number; rest: number; total: number } | null;
    shareMagicString?: string;
    showActions?: boolean;
    showShare?: boolean;
    showNameInput?: boolean;
    disableSave?: boolean;
    disableApply?: boolean;
    disableRevert?: boolean;
    disableReset?: boolean;
  }

  let {
    onValueChange, onOpenHelp, onSaveNameChange, onSave, onApply, onRevert, onReset, onTriggerImport, onExport, onImportChange, onCopyShare,
    title = 'Configuration (YAML)',
    value = $bindable(''),
    saveName = $bindable(''),
    parseError = null,
    hasPendingChanges = false,
    previewTotals = null,
    shareMagicString = '',
    showActions = true,
    showShare = true,
    showNameInput = true,
    disableSave = false,
    disableApply = false,
    disableRevert = false,
    disableReset = false
  }: Props = $props();

  let monacoContainer: HTMLDivElement | null = $state(null)
  let vimStatusEl: HTMLDivElement | null = $state(null)
  let editor: any = null
  let monacoModel: any = $state(null)
  let monacoReady = $state(false)
  let monacoError: string | null = $state(null)
  let disposeFns: (() => void)[] = []
  let vimMode: any = null
  let vimInitSeq = 0
  let vimInitPromise: Promise<void> | null = null
  let vimEnabled = $derived($settings.editor?.vimMode ?? false)
  let lastEmitted = $state(value)
  let schemaIssues: string[] = $state([])

  const formatAjvError = (err: any) => {
    const path = err?.instancePath || err?.schemaPath || '/'
    let message = err?.message ?? 'Schema validation failed'
    if (err?.keyword === 'enum' && Array.isArray(err?.params?.allowedValues)) {
      message += ` (allowed: ${err.params.allowedValues.join(', ')})`
    }
    if (err?.keyword === 'type' && err?.params?.type) {
      message += ` (expected type ${err.params.type})`
    }
    if (err?.keyword === 'required' && err?.params?.missingProperty) {
      message += ` (missing property "${err.params.missingProperty}")`
    }
    if (err?.keyword === 'additionalProperties' && err?.params?.additionalProperty) {
      message += ` (unknown property "${err.params.additionalProperty}")`
    }
    return `${path}: ${message}`
  }
  const formatDuration = (seconds?: number | null) => {
    const safe = Number(seconds)
    if (!Number.isFinite(safe) || safe <= 0) return '0s'
    const mins = Math.floor(safe / 60)
    const secs = Math.round(safe % 60)
    if (mins <= 0) return `${secs}s`
    return `${mins}m ${secs}s`
  }

  const destroyMonaco = () => {
    disposeFns.forEach((fn) => {
      try {
        fn()
      } catch {
        // ignore
      }
    })
    disposeFns = []
    vimInitSeq += 1
    vimInitPromise = null
    if (vimMode?.dispose) vimMode.dispose()
    vimMode = null
    if (vimStatusEl) vimStatusEl.textContent = ''
    if (editor?.dispose) editor.dispose()
    if (monacoModel?.dispose) monacoModel.dispose()
    editor = null
    monacoModel = null
    monacoReady = false
  }

  const initVim = async () => {
    if (!vimEnabled) return
    if (!editor || !vimStatusEl || vimMode) return
    if (vimInitPromise) return
    const seq = ++vimInitSeq
    try {
      vimInitPromise = import('monaco-vim').then((mod: any) => {
        if (seq !== vimInitSeq) return
        if (!vimEnabled) return
        if (!editor || !vimStatusEl || vimMode) return
        if (typeof mod?.initVimMode !== 'function') return
        vimStatusEl.textContent = ''
        vimMode = mod.initVimMode(editor, vimStatusEl)
      })
      await vimInitPromise
    } catch {
      // ignore
    } finally {
      if (seq === vimInitSeq) vimInitPromise = null
    }
  }

  const syncVim = () => {
    if (!vimEnabled) {
      vimInitSeq += 1
      vimInitPromise = null
      if (vimMode?.dispose) vimMode.dispose()
      vimMode = null
      if (vimStatusEl) vimStatusEl.textContent = ''
      return
    }
    initVim()
  }

  onDestroy(() => {
    destroyMonaco()
  })

  onMount(async () => {
    if (typeof window === 'undefined') return
    try {
      await tick()
      if (!monacoContainer) {
        throw new Error('Editor container not ready')
      }
      const container = monacoContainer
      const { editor: monacoEditor, applyEditorTheme } = await import('$lib/editor/monaco')
      if (!container.isConnected || monacoContainer !== container) return
      applyEditorTheme()
      monacoModel = monacoEditor.createModel(value ?? '', 'yaml')
      const runValidation = () => {
        if (!monacoModel) return
        const issues: string[] = []
        let parsed: any = null
        try {
          parsed = YAML.parse(monacoModel.getValue())
        } catch (err: any) {
          const pos = err?.linePos?.[0]
          const line = pos?.line ?? err?.line ?? 1
          const col = pos?.col ?? err?.column ?? 1
          issues.push(`Parse error (line ${line}, col ${col}): ${err?.message ?? 'Invalid YAML'}`)
        }
        if (parsed) {
          const ok = validateWorkout(parsed)
          if (!ok && validateWorkout.errors?.length) {
            for (const err of validateWorkout.errors) {
              issues.push(formatAjvError(err))
            }
          }
        }
        schemaIssues = issues
        // Keep Monaco markers empty so validation is shown in the status area instead
        monacoEditor.setModelMarkers(monacoModel, 'yaml', [])
      }
      const d1 = monacoModel.onDidChangeContent(() => {
        const next = monacoModel.getValue()
        if (next === lastEmitted) return
        lastEmitted = next
        onValueChange?.(next)
        runValidation()
      })
      runValidation()

      editor = monacoEditor.create(monacoContainer!, {
        model: monacoModel,
        language: 'yaml',
        minimap: { enabled: false },
        fontSize: 14,
        lineNumbers: 'on',
        automaticLayout: true,
        scrollBeyondLastLine: false,
        renderWhitespace: 'selection',
        theme: 'kb-theme',
        quickSuggestions: true
      })

      syncVim()

      disposeFns = [() => d1.dispose()]
      monacoReady = true
      monacoError = null
    } catch (error) {
      const err: any = error
      console.warn('Failed to init Monaco YAML editor', err)
      monacoError = err?.message ?? 'Failed to load editor'
      monacoReady = false
      destroyMonaco()
    }
  })

  $effect(() => {
    if (monacoReady && monacoModel) {
      const current = monacoModel.getValue()
      if (value !== current) {
        monacoModel.setValue(value ?? '')
        lastEmitted = value ?? ''
      }
    }
  })

  $effect(() => {
    if (monacoReady) {
      syncVim()
    }
  })
</script>

<section class="config-editor">
  <div class="config-editor__header">
    <div class="config-editor__title">
      <h3>{title}</h3>
      <button class="text-button text-button--info" type="button" onclick={() => onOpenHelp?.()}>
        Syntax help
      </button>
      {#if showNameInput}
        <label class="config-editor__label">
          <span>Workout name</span>
          <input
            type="text"
            placeholder="e.g. Lower Body Burner"
            bind:value={saveName}
            oninput={(event) => onSaveNameChange?.(event.currentTarget.value)}
          />
        </label>
      {/if}
    </div>
    {#if showActions}
      <div class="config-editor__buttons">
        <button
          class="primary"
          type="button"
          onclick={() => onSave?.()}
          disabled={!!parseError || disableSave}
        >
          Save workout
        </button>
        <button
          class="accent"
          type="button"
          onclick={() => onApply?.()}
          disabled={!!parseError || !hasPendingChanges || disableApply}
        >
          Apply changes
        </button>
        <button
          class="secondary"
          type="button"
          onclick={() => onRevert?.()}
          disabled={!hasPendingChanges || disableRevert}
        >
          Revert edits
        </button>
        <button
          class="ghost"
          type="button"
          onclick={() => onReset?.()}
          disabled={!hasPendingChanges || disableReset}
        >
          Reset to default
        </button>
      </div>
      <div class="config-editor__buttons config-editor__buttons--secondary">
        <button class="secondary" type="button" onclick={() => onTriggerImport?.()}>
          Import YAML
        </button>
        <button class="ghost" type="button" onclick={() => onExport?.()}>
          Export YAML
        </button>
        <input
          class="file-input-hidden"
          type="file"
          accept=".yaml,.yml,text/yaml,text/plain"
          onchange={(event) => onImportChange?.(event)}
        />
      </div>
    {/if}
  </div>
  <div class="config-editor__body">
    <div class={['monaco-shell', { hidden: !monacoReady }]} bind:this={monacoContainer}></div>
    {#if !monacoReady}
      <textarea
        class={{ 'has-error': !!parseError }}
        bind:value={value}
        rows="18"
        spellcheck="false"
        oninput={(event) => onValueChange?.(event.currentTarget.value)}
      ></textarea>
      {#if monacoError}
        <p class="status status--warning">Editor fallback: {monacoError}</p>
      {/if}
    {/if}
    <div class="config-editor__status">
      <div class="vim-status" hidden={!vimEnabled} bind:this={vimStatusEl}></div>
      {#if parseError}
        <p class="status status--error">
          Parse error: {parseError.message}
        </p>
      {:else if schemaIssues.length}
        <div class="status status--pending">
          <p class="status">Validation issues:</p>
          <ul class="schema-issues">
            {#each schemaIssues as issue}
              <li>{issue}</li>
            {/each}
          </ul>
        </div>
      {:else if hasPendingChanges}
        <p class="status status--pending">
          Parsed successfully. Apply to update the workout overview.
        </p>
      {:else}
        <p class="status status--ok">Config is in sync with the workout.</p>
      {/if}

      {#if previewTotals}
        <ul class="config-editor__summary">
          <li>Total work: {formatDuration(previewTotals.work)}</li>
          <li>Total rest: {formatDuration(previewTotals.rest)}</li>
          <li>Total time: {formatDuration(previewTotals.total)}</li>
        </ul>
      {/if}
    </div>
    {#if shareMagicString && showShare}
      <div class="magic-share">
        <h4>Magic share string</h4>
        <p class="magic-share__hint">
          Share compressed workouts between devices. Copy the generated string or paste one you received.
        </p>
        <div class="magic-share__row">
          <input class="magic-share__output" type="text" readonly value={shareMagicString} />
          <button class="secondary" type="button" onclick={() => onCopyShare?.()}>Copy</button>
        </div>
      </div>
    {/if}
  </div>
</section>

<style>
  .config-editor {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    border: 1px solid var(--color-border, #1f2a40);
    border-radius: var(--radius-card);
    padding: 0.75rem;
    background: color-mix(in srgb, var(--color-surface-1, #0d1628) 55%, transparent);
  }
  .config-editor__header {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .config-editor__title {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
  }
  .config-editor__label {
    display: inline-flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .config-editor__buttons {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }
  .config-editor__buttons--secondary {
    margin-top: 0.25rem;
  }
  .config-editor__body {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  textarea {
    border: 1px solid var(--color-border, #1f2a40);
    border-radius: var(--radius-control);
    padding: 0.65rem 0.75rem;
    background: var(--color-surface-1, #0d1628);
    color: var(--color-text-primary, #e2e8f0);
    font-family: 'Space Grotesk', monospace;
  }
  textarea.has-error {
    border-color: var(--color-danger, #f87171);
  }
  .monaco-shell {
    border: 1px solid var(--color-border, #1f2a40);
    border-radius: var(--radius-control);
    min-height: 420px;
    max-height: 760px;
    overflow: hidden;
    position: relative;
    z-index: 0;
  }
  .hidden {
    display: none;
  }
  .config-editor__status {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }
  .status {
    margin: 0;
    font-size: 0.95rem;
  }
  .status--ok {
    color: var(--color-text-muted, #94a3b8);
  }
  .status--pending {
    color: var(--color-warning-strong, #fbbf24);
  }
  .status--error {
    color: var(--color-danger, #f87171);
  }
  .schema-issues {
    margin: 0.25rem 0 0;
    padding-left: 1.25rem;
    color: var(--color-text-muted, #94a3b8);
  }
  .config-editor__summary {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 0.25rem 0.75rem;
    color: var(--color-text-muted, #94a3b8);
  }
  .magic-share {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
    padding: 0.5rem 0.65rem;
    border-radius: var(--radius-control);
    border: 1px dashed var(--color-border, #1f2a40);
  }
  .magic-share__row {
    display: flex;
    gap: 0.35rem;
    align-items: center;
  }
  .magic-share__output {
    flex: 1;
    border: 1px solid var(--color-border, #1f2a40);
    border-radius: var(--radius-control);
    padding: 0.45rem 0.6rem;
    background: var(--color-surface-1, #0d1628);
    color: var(--color-text-primary, #e2e8f0);
  }
  .file-input-hidden {
    display: none;
  }
  button {
    padding: 0.5rem 0.8rem;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border, #1f2a40);
    background: var(--color-surface-1, #0d1628);
    color: var(--color-text-primary, #e2e8f0);
    cursor: pointer;
  }
  button.primary {
    background: linear-gradient(135deg, var(--color-accent, #4f9cf9), var(--color-accent-hover, #3b82f6));
    color: var(--color-text-inverse, #f8fafc);
    border: none;
  }
  button.accent {
    background: color-mix(in srgb, var(--color-accent, #4f9cf9) 18%, transparent);
    border-color: color-mix(in srgb, var(--color-accent, #4f9cf9) 45%, transparent);
  }
  button.secondary {
    background: color-mix(in srgb, var(--color-surface-1, #0d1628) 60%, transparent);
  }
  button.ghost {
    background: transparent;
  }
  .text-button {
    background: transparent;
    border: none;
    color: var(--color-accent, #4f9cf9);
    padding: 0.25rem 0.4rem;
    cursor: pointer;
  }
  .text-button--info {
    color: var(--color-text-muted, #94a3b8);
    text-decoration: underline;
  }
</style>
