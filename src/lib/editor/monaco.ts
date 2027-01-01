import { editor } from 'monaco-editor/editor'
import EditorWorker from 'monaco-editor/editor/editor.worker?worker'
import 'monaco-editor/languages/definitions/yaml/register'
import 'monaco-editor/languages/definitions/markdown/register'
import 'monaco-editor/features/tokenization/register'
import 'monaco-editor/features/bracketMatching/register'
import 'monaco-editor/features/clipboard/register'
import 'monaco-editor/features/comment/register'
import 'monaco-editor/features/contextmenu/register'
import 'monaco-editor/features/find/register'
import 'monaco-editor/features/folding/register'
import 'monaco-editor/features/indentation/register'
import 'monaco-editor/features/linesOperations/register'
import 'monaco-editor/features/multicursor/register'
import 'monaco-editor/features/suggest/register'
import 'monaco-editor/features/wordOperations/register'

self.MonacoEnvironment ??= { getWorker: () => new EditorWorker() }

export function applyEditorTheme() {
  const tokens = getComputedStyle(document.documentElement)
  // Production CSS can shorten #ffffff to #fff. Monaco's token colors require RGB bytes.
  const color = (key: string) => {
    const value = tokens.getPropertyValue('--color-' + key).trim()
    return value.replace(/^#([a-f0-9])([a-f0-9])([a-f0-9])$/i, '#$1$1$2$2$3$3')
  }
  editor.defineTheme('kb-theme', {
    base: tokens.colorScheme === 'light' ? 'vs' : 'vs-dark',
    inherit: true,
    rules: [],
    colors: {
      'editor.background': color('surface-1'),
      'editor.foreground': color('text-primary'),
      'editorLineNumber.foreground': color('text-muted'),
      'editorCursor.foreground': color('accent'),
      'editor.selectionBackground': color('accent') + '40'
    }
  })
}

export { editor }
