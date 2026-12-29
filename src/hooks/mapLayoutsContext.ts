import { createContext, useContext, useEffect } from 'react'
import type { CustomLayout, ServerLayout } from '../api/mapLayoutApi'

export interface MapLayoutsState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  canEdit: boolean
  /** Edited layouts by layout id. */
  byId: ReadonlyMap<string, ServerLayout>
  /** Layouts added in the app. */
  custom: readonly CustomLayout[]
  /** Reads the current state from the server; rejects when that fails (`status` is "error" when nothing was ever loaded). */
  load: () => Promise<void>
  /** Takes over the state returned by a save. */
  apply: (layout: ServerLayout) => void
}

/** Without <MapLayoutsProvider>: the maps built into the app, read-only. */
export const MapLayoutsContext = createContext<MapLayoutsState>({
  status: 'ready', canEdit: false, byId: new Map(), custom: [], load: () => Promise.resolve(), apply: () => {},
})

/** Layouts edited in the app; the first user of the hook loads them. */
export function useMapLayouts(): MapLayoutsState {
  const state = useContext(MapLayoutsContext)
  const { status, load } = state
  useEffect(() => {
    if (status === 'idle') load().catch(() => {}) // reported through `status`
  }, [status, load])
  return state
}
