import type { Scene } from './types'

export const PROJECT_STORAGE_KEY = 'story-studio-project-v1'

export const initialScenes: Scene[] = [
  { id: 1, title: 'The quiet beginning', duration: 5, color: '#33465d', note: 'Establish the setting' },
  { id: 2, title: 'Something in the shadows', duration: 7, color: '#5b3d48', note: 'Build suspense' },
  { id: 3, title: 'A closer look', duration: 6, color: '#4c554b', note: 'Reveal the subject' },
  { id: 4, title: 'The turning point', duration: 8, color: '#66513a', note: 'Main story beat' },
]
