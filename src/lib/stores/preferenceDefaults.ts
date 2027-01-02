import { defaultCounter } from '$lib/counter/exercises/settings'
import { defaultNotesTemplates } from '$lib/notes/templates'
import { defaultInsightsPrompt } from '$lib/ai/prompts'

export const themes = ['dark', 'light', 'vibrant', 'neon', 'midnight', 'sand'] as const
export const preferenceDefaults = () => ({
  theme: themes[0] as (typeof themes)[number],
  aiInsightsPrompt: defaultInsightsPrompt,
  editor: { vimMode: false, notesTemplates: defaultNotesTemplates() },
  timer: {
    ttsEnabled: false,
    enableMetronome: false,
    notificationsEnabled: false,
    audioEnabled: true,
    openAiVoice: 'alloy',
    autoOpenSummaryOnComplete: true,
    skipDelaySeconds: 0,
    enableOverlayBigPictureFullscreen: false
  },
  counter: { ...defaultCounter }
})
