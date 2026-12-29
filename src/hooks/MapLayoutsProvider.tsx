import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { fetchMapLayouts, type ServerLayout } from '../api/mapLayoutApi'
import { MapLayoutsContext, type MapLayoutsState } from './mapLayoutsContext'

/** Holds the layouts edited in the app (nothing is requested until a tab needs them). */
export function MapLayoutsProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Pick<MapLayoutsState, 'status' | 'canEdit' | 'byId' | 'custom'>>({ status: 'idle', canEdit: false, byId: new Map(), custom: [] })

  /** Request under way, shared by everyone who asks meanwhile. */
  const pending = useRef<Promise<void> | null>(null)

  const load = useCallback(() => {
    // Only the first load shows "loading", and only its failure "error": later ones keep the map that is on screen.
    setState((s) => (s.status === 'idle' ? { ...s, status: 'loading' } : s))
    pending.current ??= fetchMapLayouts()
      .then(
        ({ canEdit, layouts, custom = [] }) => setState({ status: 'ready', canEdit, custom, byId: new Map(layouts.map((l) => [l.layoutId, l])) }),
        (e: unknown) => {
          setState((s) => (s.status === 'loading' ? { ...s, status: 'error' } : s))
          throw e
        },
      )
      .finally(() => { pending.current = null })
    return pending.current
  }, [])

  const apply = useCallback((layout: ServerLayout) => {
    setState((s) => ({ ...s, byId: new Map(s.byId).set(layout.layoutId, layout) }))
  }, [])

  const value = useMemo(() => ({ ...state, load, apply }), [state, load, apply])
  return <MapLayoutsContext.Provider value={value}>{children}</MapLayoutsContext.Provider>
}
