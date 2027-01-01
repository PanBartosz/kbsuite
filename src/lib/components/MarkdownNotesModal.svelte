<script lang="ts">
  import { onDestroy, tick } from 'svelte'
  import { browser } from '$app/env'
  import { modal } from '$lib/actions/modal'
  import { renderMarkdownToHtml } from '$lib/markdown/render'
  import { settings, openSettingsModal } from '$lib/stores/settings'
  import { defaultNotesTemplates, type NotesTemplate } from '$lib/notes/templates'

  interface Props {
    onClose?: () => void
    onSave?: (value: string) => void
    onValueChange?: (value: string) => void
    open?: boolean;
    title?: string;
    subtitle?: string;
    value?: string;
    statsMarkdown?: string;
    saveDisabled?: boolean;
    saving?: boolean;
    saveStatus?: string;
    saveError?: string;
  }

  let {
    onClose, onSave, onValueChange,
    open = false,
    title = 'Notes',
    subtitle = '',
    value = '',
    statsMarkdown = '',
    saveDisabled = false,
    saving = false,
    saveStatus = '',
    saveError = ''
  }: Props = $props();

  let viewMode: 'split' | 'edit' | 'preview' = $state('split')
  let vimEnabled = $derived($settings.editor?.vimMode ?? false)
  let templates: NotesTemplate[] = $derived(Array.isArray($settings.editor?.notesTemplates) && $settings.editor.notesTemplates.length
        ? $settings.editor.notesTemplates
        : defaultNotesTemplates())
  let templateId = $state('kb_comp')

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
  let lastEmitted = ''
  let previewHtml = $derived((value ?? '').trim() ? renderMarkdownToHtml(value) : '')

  $effect(() => {
    if (templates.length && !templates.some((t) => t.id === templateId)) {
      templateId = templates[0]?.id ?? 'kb_comp'
    }
  })

  const close = () => onClose?.()
  const currentValue = () => monacoModel?.getValue?.() ?? value ?? ''
  const save = () => onSave?.(currentValue())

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

  const emitValue = () => {
    const next = monacoModel?.getValue?.() ?? value ?? ''
    if (next === lastEmitted) return
    lastEmitted = next
    onValueChange?.(next)
  }

  const insertText = async (text: string) => {
    if (editor?.executeEdits && monacoModel) {
      const selection = editor.getSelection?.()
      if (!selection) {
        onValueChange?.(`${value ?? ''}${text}`)
        await tick()
        return
      }
      editor.executeEdits('kb-notes', [
        {
          range: selection,
          text,
          forceMoveMarkers: true
        }
      ])
      editor.focus()
      emitValue()
      return
    }
    onValueChange?.(`${value ?? ''}${text}`)
    await tick()
  }

  const wrapSelection = async (before: string, after: string) => {
    if (editor?.executeEdits && monacoModel) {
      const selection = editor.getSelection?.()
      if (!selection) {
        onValueChange?.(`${value ?? ''}${before}${after}`)
        await tick()
        return
      }
      const selected = selection ? monacoModel.getValueInRange(selection) : ''
      const text = `${before}${selected || ''}${after}`
      editor.executeEdits('kb-notes', [{ range: selection, text, forceMoveMarkers: true }])
      editor.focus()
      emitValue()
      return
    }
    onValueChange?.(`${before}${value ?? ''}${after}`)
    await tick()
  }

  const insertTemplate = async () => {
    const tmpl = templates.find((t) => t.id === templateId)?.body ?? ''
    if (!tmpl) return
    const prefix = value?.trim() ? '\n\n' : ''
    await insertText(prefix + tmpl)
  }

  const insertSnapshot = async () => {
    const snap = (statsMarkdown || '').trim()
    if (!snap) return
    const prefix = value?.trim() ? '\n\n' : ''
    await insertText(prefix + snap + '\n')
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
    if (vimEnabled) {
      initVim()
      return
    }
    vimInitSeq += 1
    vimInitPromise = null
    if (vimMode?.dispose) vimMode.dispose()
    vimMode = null
    if (vimStatusEl) vimStatusEl.textContent = ''
  }

  const initMonaco = async () => {
    if (!browser) return
    try {
      monacoError = null
      await tick()
      if (!monacoContainer) throw new Error('Editor container not ready')
      const container = monacoContainer
      const { editor: monacoEditor, applyEditorTheme } = await import('$lib/editor/monaco')
      if (!container.isConnected || monacoContainer !== container) return
      applyEditorTheme()
      monacoModel = monacoEditor.createModel(value ?? '', 'markdown')

      editor = monacoEditor.create(monacoContainer!, {
        model: monacoModel,
        language: 'markdown',
        minimap: { enabled: false },
        fontSize: 14,
        lineNumbers: 'on',
        wordWrap: 'on',
        automaticLayout: true,
        scrollBeyondLastLine: false,
        theme: 'kb-theme',
        quickSuggestions: false
      })

      lastEmitted = value ?? ''
      const d1 = monacoModel.onDidChangeContent(() => emitValue())
      disposeFns = [d1.dispose.bind(d1)].filter(Boolean)
      monacoReady = true
      monacoError = null
      setTimeout(() => editor?.focus?.(), 0)
      syncVim()
    } catch (error) {
      const err: any = error
      console.warn('Failed to init Monaco markdown editor', err)
      monacoError = err?.message ?? 'Failed to load editor'
      monacoReady = false
      destroyMonaco()
    }
  }

  const ensureOpen = () => {
    if (!open) return
    if (browser) {
      viewMode = window.innerWidth <= 860 ? 'edit' : 'split'
    }
    initMonaco()
  }

  $effect(() => {
    if (open) {
      ensureOpen()
    } else {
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
    if (open) {
      syncVim()
    }
  })

  onDestroy(() => {
    destroyMonaco()
  })
</script>

{#if open}
  <div
    class="modal-backdrop"
    role="button"
    tabindex="0"
    aria-label="Close modal"
    onclick={close}
    onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && close()}
  ></div>
  <div
    class="notes-modal"
    role="dialog" aria-modal="true" aria-label={title || "Workout journal"}
    {@attach modal(() => ({ onClose: close, closeOnEscape: !vimEnabled, initialFocus: '.notes-modal__close' }))}
  >
    <header class="notes-head">
      <div>
        <p class="eyebrow">Workout Journal</p>
        <h3>{title}</h3>
        {#if subtitle}<p class="muted tiny">{subtitle}</p>{/if}
      </div>
      <div class="notes-head__actions">
        {#if vimEnabled}
          <span class="vim-pill muted tiny" title="Vim keybindings enabled in Settings">Vim</span>
        {/if}
        <button class="ghost small" type="button" onclick={openSettingsModal}>Settings</button>
        <button class="ghost small notes-modal__close" type="button" onclick={close} aria-label="Close">✕</button>
      </div>
    </header>

    <div class="toolbar">
      <div class="toolbar-group">
        <button class="ghost small" type="button" title="Bold" onclick={() => wrapSelection('**', '**')}>
          <strong>B</strong>
        </button>
        <button class="ghost small" type="button" title="Italic" onclick={() => wrapSelection('*', '*')}>
          <em>I</em>
        </button>
        <button class="ghost small" type="button" title="Code" onclick={() => wrapSelection('`', '`')}>Code</button>
        <button class="ghost small" type="button" title="Quote" onclick={() => insertText('\n> ')}>Quote</button>
        <button class="ghost small" type="button" title="Task" onclick={() => insertText('\n- [ ] ')}>Task</button>
      </div>
      <div class="toolbar-group">
        <select class="compact" bind:value={templateId}>
          {#each templates as tmpl}
            <option value={tmpl.id}>{tmpl.label}</option>
          {/each}
        </select>
        <button
          class="ghost small"
          type="button"
          onclick={insertTemplate}
          disabled={!templates.find((t) => t.id === templateId)?.body?.trim()}
        >
          Insert template
        </button>
        <button class="ghost small" type="button" onclick={insertSnapshot} disabled={!statsMarkdown.trim()}>
          Insert snapshot
        </button>
      </div>
      <div class="toolbar-group view-modes">
        <button class={['ghost small', { active: viewMode === 'edit' }]} type="button" onclick={() => (viewMode = 'edit')}>
          Edit
        </button>
        <button
          class={['ghost small', { active: viewMode === 'split' }]}
          type="button"
          onclick={() => (viewMode = 'split')}
        >
          Split
        </button>
        <button
          class={['ghost small', { active: viewMode === 'preview' }]}
          type="button"
          onclick={() => (viewMode = 'preview')}
        >
          Preview
        </button>
      </div>
    </div>

    <div class={['panes', { 'panes--split': viewMode === 'split' }]}>
      <div class={['pane pane--editor', { hidden: viewMode === 'preview' }]}>
        <div class="editor-shell">
          <div class="monaco" hidden={!monacoReady} bind:this={monacoContainer}></div>
          {#if !monacoReady}
            <div class="editor-fallback">
              {#if monacoError}
                <p class="error small">Editor fallback: {monacoError}</p>
              {:else}
                <p class="muted small">Loading editor…</p>
              {/if}
              <textarea
                rows="12"
                value={value}
                placeholder="Write your session notes in Markdown…"
                oninput={(e) => onValueChange?.(e.currentTarget.value)}
              ></textarea>
            </div>
          {/if}
        </div>
        <div class="vim-status" bind:this={vimStatusEl}></div>
      </div>

      <div class={['pane pane--preview', { hidden: viewMode === 'edit' }]}>
        <div class="preview markdown">
          {#if previewHtml}
            {@html previewHtml}
          {:else}
            <p class="muted small">No notes yet.</p>
          {/if}
        </div>
      </div>
    </div>

    <footer class="notes-foot">
      <p class="muted tiny">{value.length} chars · Markdown</p>
      <div class="notes-foot__actions">
        <button class="primary" type="button" onclick={save} disabled={saving || saveDisabled}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button class="ghost" type="button" onclick={close}>Close</button>
        {#if saveStatus}<span class="muted tiny">{saveStatus}</span>{/if}
        {#if saveError}<span class="error tiny">{saveError}</span>{/if}
      </div>
    </footer>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in srgb, var(--color-surface-1) 60%, transparent);
    backdrop-filter: blur(6px);
    z-index: 500;
  }

  .notes-modal {
    position: fixed;
    z-index: 505;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: min(1100px, 96vw);
    height: min(92vh, 900px);
    background: var(--color-surface-2);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    padding: 1rem;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    box-shadow: 0 18px 48px rgba(0, 0, 0, 0.35);
  }

  @media (max-width: 640px) {
    .notes-modal {
      width: 100vw;
      height: 100vh;
      border-radius: 0;
      top: 0;
      left: 0;
      transform: none;
    }
  }

  .notes-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 0.75rem;
  }

	  .notes-head__actions {
	    display: flex;
	    align-items: center;
	    gap: 0.4rem;
	  }

	  button {
	    padding: 0.55rem 0.8rem;
	    border-radius: var(--radius-control);
	    border: 1px solid var(--color-border);
	    background: var(--color-surface-1);
	    color: var(--color-text-primary);
	    cursor: pointer;
	  }

	  button.ghost {
	    background: transparent;
	  }

	  button.primary {
	    background: linear-gradient(135deg, var(--color-accent), var(--color-accent-hover));
	    color: var(--color-text-inverse);
	    border: none;
	  }

	  button.small {
	    padding: 0.4rem 0.55rem;
	    font-size: 0.9rem;
	  }

	  button:disabled {
	    opacity: 0.55;
	    cursor: not-allowed;
	  }

	  .vim-pill {
	    display: inline-flex;
	    align-items: center;
	    padding: 0.25rem 0.45rem;
	    border-radius: 999px;
	    border: 1px solid var(--color-border);
	    background: color-mix(in srgb, var(--color-surface-1) 70%, transparent);
	    user-select: none;
	  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
    justify-content: space-between;
  }

  .toolbar-group {
    display: inline-flex;
    gap: 0.35rem;
    align-items: center;
    flex-wrap: wrap;
  }

  .view-modes button.active {
    background: color-mix(in srgb, var(--color-accent) 18%, transparent);
    border-color: color-mix(in srgb, var(--color-accent) 50%, var(--color-border));
  }

  select.compact {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.4rem 0.55rem;
    background: var(--color-surface-1);
    color: var(--color-text-primary);
  }

  .panes {
    flex: 1;
    display: grid;
    grid-template-columns: 1fr;
    gap: 0.75rem;
    min-height: 0;
  }

  .panes.panes--split {
    grid-template-columns: 1fr 1fr;
  }

  @media (max-width: 860px) {
    .panes.panes--split {
      grid-template-columns: 1fr;
    }
  }

  .pane {
    border: 1px solid var(--color-border);
    border-radius: var(--radius-card);
    background: var(--color-surface-1);
    overflow: hidden;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .pane.hidden {
    display: none;
  }

  .editor-shell {
    flex: 1;
    min-height: 0;
    position: relative;
  }

  .monaco {
    position: absolute;
    inset: 0;
  }

  .editor-fallback {
    position: absolute;
    inset: 0;
    padding: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .editor-fallback textarea {
    flex: 1;
    width: 100%;
    border-radius: var(--radius-control);
    border: 1px solid var(--color-border);
    background: var(--color-surface-1);
    color: var(--color-text-primary);
    padding: 0.6rem 0.7rem;
    resize: none;
  }

  .vim-status {
    padding: 0.35rem 0.55rem;
    border-top: 1px solid var(--color-border);
    font-size: 0.85rem;
    color: var(--color-text-muted);
    min-height: 1.6rem;
  }

  .preview {
    padding: 0.85rem 0.95rem;
    overflow: auto;
    line-height: 1.4;
  }

  .preview.markdown :global(h1),
  .preview.markdown :global(h2),
  .preview.markdown :global(h3) {
    margin: 0.8rem 0 0.4rem;
  }

  .preview.markdown :global(p) {
    margin: 0.4rem 0;
  }

  .preview.markdown :global(ul),
  .preview.markdown :global(ol) {
    margin: 0.4rem 0 0.6rem;
    padding-left: 1.25rem;
  }

  .preview.markdown :global(li) {
    margin: 0.2rem 0;
  }

  .preview.markdown :global(code) {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace;
    font-size: 0.92em;
    background: color-mix(in srgb, var(--color-surface-2) 80%, transparent);
    border: 1px solid color-mix(in srgb, var(--color-border) 80%, transparent);
    padding: 0.1rem 0.35rem;
    border-radius: 8px;
  }

  .preview.markdown :global(pre) {
    background: color-mix(in srgb, var(--color-surface-2) 85%, transparent);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-control);
    padding: 0.65rem 0.75rem;
    overflow: auto;
  }

  .preview.markdown :global(pre code) {
    background: transparent;
    border: none;
    padding: 0;
  }

  .preview.markdown :global(blockquote) {
    margin: 0.6rem 0;
    border-left: 3px solid color-mix(in srgb, var(--color-accent) 55%, var(--color-border));
    padding-left: 0.7rem;
    opacity: 0.95;
  }

  .preview.markdown :global(a) {
    color: var(--color-accent);
    text-decoration: underline;
    text-underline-offset: 2px;
  }

  .preview.markdown :global(table) {
    border-collapse: collapse;
    margin: 0.6rem 0;
    width: 100%;
    font-size: 0.95rem;
  }

  .preview.markdown :global(th),
  .preview.markdown :global(td) {
    border: 1px solid var(--color-border);
    padding: 0.35rem 0.5rem;
  }

	  .notes-foot {
	    display: flex;
	    align-items: center;
	    justify-content: space-between;
	    gap: 0.75rem;
	  }

	  .notes-foot__actions {
	    display: inline-flex;
	    align-items: center;
	    gap: 0.5rem;
	    flex-wrap: wrap;
	    justify-content: flex-end;
	  }

	  .error {
	    color: var(--color-danger);
	  }
	</style>
