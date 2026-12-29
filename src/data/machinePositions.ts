// GENERATED data (scripts/buildFactoryMaps.py): where each machine stands on the layout drawings.
import type { LayoutId } from './mapData'
import positions from './machinePositions.json'

export interface MachinePosition {
  code: string
  /** The code was hard to read on the drawing. */
  uncertain?: boolean
  /** Centre [x, y] of each place the machine is drawn at, in image % (same space as FLOORS zones). */
  centers: number[][]
  /** Closed outlines, lists of [x, y] in image %. */
  outlines: number[][][]
}

const NONE: readonly MachinePosition[] = []
const BY_LAYOUT: Partial<Record<LayoutId, readonly MachinePosition[]>> = positions

/** Machines drawn on a layout; empty for layouts without position data (warehouse, 2nd floor). */
export const machinesOnLayout = (id: LayoutId): readonly MachinePosition[] => BY_LAYOUT[id] ?? NONE
