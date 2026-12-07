import { PROJECT_STORAGE_KEY } from './constants'
import type { SavedProject } from './types'

export function loadSavedProject(): SavedProject | null {
  try {
    const raw = localStorage.getItem(PROJECT_STORAGE_KEY)
    if (!raw) return null
    const saved = JSON.parse(raw) as SavedProject
    if (!Array.isArray(saved.scenes) || !saved.scenes.length) return null
    return saved
  } catch { return null }
}

export function openMediaDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('story-studio-media',3)
    request.onupgradeneeded=()=>{
      const db=request.result
      if(!db.objectStoreNames.contains('audio')) db.createObjectStore('audio')
      if(!db.objectStoreNames.contains('images')) db.createObjectStore('images')
    }
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error || new Error('Could not open browser storage.'))
    request.onblocked=()=>reject(new Error('Browser storage is busy. Close other StoryStudio tabs and try again.'))
  })
}
