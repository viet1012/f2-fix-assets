import { alpha, Box } from '@mui/material'
import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { flushSync } from 'react-dom'
import type { MapArea } from '../../data/mapData'
import type { Lang } from '../../types/fixedAsset'
import { movePlace, placeBounds, resizePlace, sceneToImage, type EditMachine, type ImageSize, type Place, type Point } from '../../utils/mapEditing'
import { EXPLORE_ZOOM_STEPS, MapScene, uprightTransform } from './MapScene'

/** The machine being edited, and which of its places. */
export interface PlaceRef {
  code: string
  index: number
}

const COLORS = { normal: '#059669', changed: '#7c3aed', selected: '#ea580c' } as const
const LABEL_ZOOM = 2
/** A press moving less than this many screen px only selects. */
const DRAG_START = 3

const pathOf = (p: Place) => p.outlines.map((ring) => `M${ring.map(([x, y]) => `${x} ${y}`).join('L')}Z`).join('')

/** Pointer position in % of the image, whatever the zoom, scroll and rotation. */
function pointIn(scene: Element, e: { clientX: number; clientY: number }, rotationDeg: number): Point {
  const r = scene.getBoundingClientRect()
  return sceneToImage((e.clientX - r.left) / (r.width || 1), (e.clientY - r.top) / (r.height || 1), rotationDeg)
}

interface PlaceShapeProps {
  code: string
  index: number
  place: Place
  state: 'normal' | 'changed' | 'selected'
  onPress: (e: ReactPointerEvent<Element>, ref: PlaceRef) => void
}

/** Memoized: only the dragged machine is drawn again while the pointer moves. */
const PlaceShape = memo(function PlaceShape({ code, index, place, state, onPress }: PlaceShapeProps) {
  return (
    <path className="edit-machine map-no-pan" data-machine={code} data-place={index} data-state={state} d={pathOf(place)} onPointerDown={(e) => onPress(e, { code, index })}>
      <title>{code}</title>
    </path>
  )
})

interface Props extends ImageSize {
  lang: Lang
  title: string
  imageData: string
  rotationDeg?: number
  areas: readonly MapArea[]
  machines: readonly EditMachine[]
  changed: ReadonlySet<string>
  selected: PlaceRef | null
  onSelect: (ref: PlaceRef | null) => void
  onChangePlace: (ref: PlaceRef, place: Place) => void
  /** Set while a new machine waits for its spot: the next click on the map reports it. */
  onPick?: (at: Point) => void
}

/** The map of the editor: drag a machine to move it, drag its corner handle to resize it. */
export function MachineEditScene({ lang, title, imageData, imgW, imgH, rotationDeg = 0, areas, machines, changed, selected, onSelect, onChangePlace, onPick }: Props) {
  const [zoomIndex, setZoomIndex] = useState(0)
  /** Shape under the pointer during a drag; committed (one undo step) on release. */
  const [drag, setDrag] = useState<{ ref: PlaceRef; place: Place } | null>(null)
  const labelRef = useRef<HTMLDivElement>(null)
  const size = { imgW, imgH }
  const isSelected = (code: string, index: number) => selected?.code === code && selected.index === index

  // Picked in the side list: bring it into the zoomed viewport (not while dragging it).
  useEffect(() => {
    labelRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [selected?.code, selected?.index])

  const current = useRef({ machines, onSelect, onChangePlace })
  current.current = { machines, onSelect, onChangePlace }
  const stop = useRef<(() => void) | null>(null)
  useEffect(() => () => stop.current?.(), [])

  const start = (e: ReactPointerEvent<Element>, ref: PlaceRef, change: (from: Place, start: Point, now: Point) => Place) => {
    if (e.button !== 0) return
    const scene = e.currentTarget.closest('.map-scene')!
    e.preventDefault()
    // Leaves a text field first (it applies its value), so the arrow keys move the machine again.
    if (document.activeElement instanceof HTMLInputElement) {
      const field = document.activeElement
      flushSync(() => field.blur())
    }
    const from = current.current.machines.find((m) => m.code === ref.code)?.places[ref.index]
    if (!from) return
    current.current.onSelect(ref)
    const origin = pointIn(scene, e, rotationDeg)
    const { clientX, clientY, pointerId } = e
    let next: Place | null = null
    const onMove = (m: PointerEvent) => {
      if (m.pointerId !== pointerId) return
      if (!next && Math.hypot(m.clientX - clientX, m.clientY - clientY) < DRAG_START) return
      next = change(from, origin, pointIn(scene, m, rotationDeg))
      setDrag({ ref, place: next })
    }
    const finish = (keep: boolean) => {
      stop.current?.()
      setDrag(null)
      if (keep && next) current.current.onChangePlace(ref, next)
    }
    const onUp = (m: PointerEvent) => { if (m.pointerId === pointerId) finish(true) }
    const onCancel = (m: PointerEvent) => { if (m.pointerId === pointerId) finish(false) }
    stop.current?.()
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    stop.current = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      stop.current = null
    }
  }
  const press = useRef<PlaceShapeProps['onPress']>(() => {})
  press.current = (e, ref) => start(e, ref, (from, a, b) => movePlace(from, b[0] - a[0], b[1] - a[1]))
  const onPress = useRef<PlaceShapeProps['onPress']>((e, ref) => press.current(e, ref)).current

  const places = machines.flatMap((m) => m.places.map((place, index) => ({
    code: m.code,
    index,
    uncertain: m.uncertain,
    place: drag && drag.ref.code === m.code && drag.ref.index === index ? drag.place : place,
    selected: isSelected(m.code, index),
  })))
  const active = places.find((p) => p.selected)
  const handle = active && !onPick ? placeBounds(active.place) : null
  const labelAll = EXPLORE_ZOOM_STEPS[zoomIndex] >= LABEL_ZOOM
  // The image's bottom-right corner is on another side of the screen when the scene is turned.
  const handleCursor = rotationDeg % 180 === 0 ? 'nwse-resize' : 'nesw-resize'

  return (
    <MapScene
      lang={lang}
      title={title}
      imageData={imageData}
      imgW={imgW}
      imgH={imgH}
      rotationDeg={rotationDeg}
      fit="contain"
      explore
      onViewChange={(v) => setZoomIndex(v.zoomIndex)}
      sceneSx={{
        '& .edit-area': { fill: 'none', stroke: '#2563eb', strokeOpacity: 0.45, strokeWidth: 1.2, vectorEffect: 'non-scaling-stroke', pointerEvents: 'none' },
        '& .edit-machine': { cursor: 'move', touchAction: 'none', fill: alpha(COLORS.normal, 0.22), stroke: COLORS.normal, strokeWidth: 1.3, strokeLinejoin: 'round', vectorEffect: 'non-scaling-stroke', pointerEvents: onPick ? 'none' : 'all' },
        '& .edit-machine:hover': { strokeWidth: 2.6 },
        '& .edit-machine[data-state="changed"]': { fill: alpha(COLORS.changed, 0.25), stroke: COLORS.changed },
        '& .edit-machine[data-state="selected"]': { fill: alpha(COLORS.selected, 0.35), stroke: COLORS.selected, strokeWidth: 2.6 },
        '& .edit-pick': { fill: 'transparent', pointerEvents: 'all', cursor: 'crosshair' },
        '& .edit-label': {
          position: 'absolute',
          transform: `translate(-50%, -50%)${uprightTransform(rotationDeg)}`,
          px: '2px',
          borderRadius: '3px',
          fontSize: 9,
          fontWeight: 700,
          lineHeight: '11px',
          color: '#064e3b',
          bgcolor: 'rgba(255,255,255,0.85)',
          whiteSpace: 'nowrap',
          pointerEvents: 'none',
          userSelect: 'none',
        },
        '& .edit-label[data-selected="true"]': { zIndex: 2, px: '5px', fontSize: 11, lineHeight: '18px', color: '#fff', bgcolor: COLORS.selected },
        '& .edit-handle': { position: 'absolute', zIndex: 3, width: 12, height: 12, transform: 'translate(-50%, -50%)', borderRadius: '3px', bgcolor: '#fff', border: `2px solid ${COLORS.selected}`, cursor: handleCursor, touchAction: 'none' },
      }}
      svg={
        <>
          {areas.map((a) => <polygon key={a.code} className="edit-area" points={a.points.map((p) => `${p.x},${p.y}`).join(' ')} />)}
          {[...places.filter((p) => !p.selected), ...places.filter((p) => p.selected)].map((p) => (
            <PlaceShape key={`${p.code}/${p.index}`} code={p.code} index={p.index} place={p.place} state={p.selected ? 'selected' : changed.has(p.code) ? 'changed' : 'normal'} onPress={onPress} />
          ))}
          {onPick && <rect className="edit-pick" data-testid="edit-pick" x={0} y={0} width={100} height={100} onClick={(e) => onPick(pointIn(e.currentTarget.closest('.map-scene')!, e, rotationDeg))} />}
        </>
      }
      svgProps={{ 'aria-hidden': true, focusable: 'false' }}
    >
      {places.filter((p) => labelAll || p.selected).map((p) => (
        <Box key={`${p.code}/${p.index}`} ref={p.selected ? labelRef : undefined} className="edit-label" data-selected={p.selected} aria-hidden style={{ left: `${p.place.center[0]}%`, top: `${p.place.center[1]}%` }}>
          {p.code}{p.uncertain ? '?' : ''}
        </Box>
      ))}
      {active && handle && (
        <Box
          className="edit-handle map-no-pan"
          data-testid="edit-handle"
          aria-hidden
          style={{ left: `${handle.right}%`, top: `${handle.bottom}%` }}
          onPointerDown={(e) => start(e, { code: active.code, index: active.index }, (from, _, now) => resizePlace(from, now, size))}
        />
      )}
    </MapScene>
  )
}
