export const layouts = [
  { id: 'split', name: 'Split clock' },
  { id: 'band', name: 'Switch bar' },
  { id: 'dial', name: 'Dial' },
  { id: 'focus', name: 'Hand first' },
  { id: 'halves', name: 'Halfway' },
  { id: 'score', name: 'Scoreboard' }
] as const

export type BoardLayout = typeof layouts[number]['id']
export type PictureLayout = BoardLayout | 'classic'
export type PictureProgress = 'time' | 'sets' | 'simple'

export type PicturePreferences = {
  bigPictureLayout?: PictureLayout
  bigPictureProgress?: PictureProgress
}

export function pictureLayout(prefs: PicturePreferences): PictureLayout {
  return layouts.find(item => item.id === prefs.bigPictureLayout)?.id ?? 'classic'
}

export function pictureProgress(prefs: PicturePreferences): PictureProgress {
  const mode = prefs.bigPictureProgress
  if (mode === 'time' || mode === 'sets' || mode === 'simple') return mode
  // Existing sessions keep their two bars until the user picks a layout.
  return pictureLayout(prefs) === 'classic' ? 'simple' : 'sets'
}
