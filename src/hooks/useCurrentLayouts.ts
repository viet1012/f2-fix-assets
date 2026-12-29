import { useMemo } from 'react'
import { mapImageUrl } from '../api/mapLayoutApi'
import type { RelocationLayout } from '../components/relocation/RelocationFloorMap'
import { machinesOnLayout, type MachinePosition } from '../data/machinePositions'
import { FLOORS, type LayoutId } from '../data/mapData'
import { useMapLayouts } from './mapLayoutsContext'

/** A layout as drawn now. `custom`: added in the app; it has machines but no zones. */
export type CurrentLayout = Omit<RelocationLayout, 'id'> & { id: string; custom?: boolean }

/** FLOORS and the machine positions, with the changes saved in the app applied. */
export function useCurrentLayouts() {
  const { byId, custom } = useMapLayouts()
  return useMemo(() => {
    const changed = [...byId.values()].some((l) => l.imageId !== null)
    /** The built-in layouts: the only ones with zones, so the only ones machines can be relocated on. */
    const layouts: readonly RelocationLayout[] = !changed ? FLOORS : FLOORS.map((f) => {
      const imageId = byId.get(f.id)?.imageId ?? null
      // The "3D look" drawing belongs to the built-in image: without it the 3D view uses the background itself.
      return imageId === null ? f : { ...f, imageData: mapImageUrl(imageId), imageData3d: undefined }
    })
    /** ... followed by the ones added in the app. */
    const allLayouts: readonly CurrentLayout[] = [...layouts, ...custom.flatMap((c): CurrentLayout[] => {
      const imageId = byId.get(c.layoutId)?.imageId ?? null
      if (imageId === null) return []
      return [{ id: c.layoutId, title: c.title, custom: true, imageData: mapImageUrl(imageId), imgW: c.imgW, imgH: c.imgH, dbFloor: null, zones: [], areas: [], subAreas: [] }]
    })]
    const machinesOf = (id: string): readonly MachinePosition[] => byId.get(id)?.machines ?? machinesOnLayout(id as LayoutId)
    return { layouts, allLayouts, machinesOf }
  }, [byId, custom])
}
