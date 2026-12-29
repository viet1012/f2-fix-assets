import { useMemo } from 'react'
import { mapImageUrl } from '../api/mapLayoutApi'
import type { RelocationLayout } from '../components/relocation/RelocationFloorMap'
import { machinesOnLayout, type MachinePosition } from '../data/machinePositions'
import { FLOORS, type LayoutId } from '../data/mapData'
import { useMapLayouts } from './mapLayoutsContext'

/** A layout as drawn now: FLOORS with the background replaced when it was changed in the app. */
export type CurrentLayout = RelocationLayout

/** FLOORS and the machine positions, with the changes saved in the app applied. */
export function useCurrentLayouts() {
  const { byId } = useMapLayouts()
  return useMemo(() => {
    const changed = [...byId.values()].some((l) => l.imageId !== null)
    const layouts: readonly CurrentLayout[] = !changed ? FLOORS : FLOORS.map((f) => {
      const imageId = byId.get(f.id)?.imageId ?? null
      // The "3D look" drawing belongs to the built-in image: without it the 3D view uses the background itself.
      return imageId === null ? f : { ...f, imageData: mapImageUrl(imageId), imageData3d: undefined }
    })
    const machinesOf = (id: LayoutId): readonly MachinePosition[] => byId.get(id)?.machines ?? machinesOnLayout(id)
    return { layouts, machinesOf }
  }, [byId])
}
