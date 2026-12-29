import {
  Alert, Autocomplete, Box, Button, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, Divider, FormControlLabel,
  InputAdornment, List, ListItemButton, Stack, Switch, TextField, Typography,
} from '@mui/material'
import ArrowBackRounded from '@mui/icons-material/ArrowBackRounded'
import DeleteOutlineRounded from '@mui/icons-material/DeleteOutlineRounded'
import RotateRightRounded from '@mui/icons-material/RotateRightRounded'
import SearchRounded from '@mui/icons-material/SearchRounded'
import UndoRounded from '@mui/icons-material/UndoRounded'
import WallpaperRounded from '@mui/icons-material/WallpaperRounded'
import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { MapLayoutError, saveMapMachines, type ServerLayout } from '../../api/mapLayoutApi'
import type { MachinePosition } from '../../data/machinePositions'
import { useMapLayouts } from '../../hooks/mapLayoutsContext'
import { useCurrentLayouts, type CurrentLayout } from '../../hooks/useCurrentLayouts'
import type { Lang } from '../../types/fixedAsset'
import {
  changesBetween, isValidCode, movePlace, newPlace, normalizeCode, rotatePlace, screenDelta, toEditMachine, toMachinePosition,
  type EditMachine, type Place, type Point,
} from '../../utils/mapEditing'
import { ErrorState } from '../common/States'
import { BackgroundDialog } from './BackgroundDialog'
import { MachineEditScene, type PlaceRef } from './MachineEditScene'

/** Arrow keys move the selected machine by this share of the screen's map (Shift: x10). */
const NUDGE = 0.001
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

interface Props {
  lang: Lang
  layoutId: string
  /** Machine codes of the asset data, offered when adding a machine. */
  assetCodes: readonly string[]
  onClose: () => void
}

/** Full-screen editor of one layout (section PE IT; the server checks every save). Always starts from the saved state. */
export default function MapEditor(props: Props) {
  const { lang, layoutId, onClose } = props
  const vi = lang === 'vi'
  const { load, canEdit, byId } = useMapLayouts()
  const { allLayouts, machinesOf } = useCurrentLayouts()
  const layout = allLayouts.find((l) => l.id === layoutId)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  /** Remounts the editor on the freshly loaded state. */
  const [round, setRound] = useState(0)

  const refresh = () => {
    setState('loading')
    load().then(() => { setRound((n) => n + 1); setState('ready') }, () => setState('error'))
  }
  useEffect(refresh, [load])

  if (state === 'ready' && canEdit && layout) {
    const elsewhere = new Map(allLayouts.filter((l) => l.id !== layoutId).flatMap((l) => machinesOf(l.id).map((m): [string, string] => [m.code, l.title])))
    return (
      <Editor
        {...props}
        key={round}
        layout={layout}
        initial={machinesOf(layoutId)}
        server={byId.get(layoutId)}
        elsewhere={elsewhere}
        onRestart={refresh}
      />
    )
  }
  return (
    <Dialog open onClose={onClose} aria-label={vi ? 'Chỉnh sửa sơ đồ' : 'Edit map'}>
      <DialogContent>
        {state === 'loading' ? (
          <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}><CircularProgress size={20} /><Typography>{vi ? 'Đang tải bản mới nhất...' : 'Loading the latest version...'}</Typography></Stack>
        ) : state === 'error' ? (
          <ErrorState title={vi ? 'Không tải được sơ đồ từ server' : 'Could not load the map from the server'} message="GET /api/map-layouts" onRetry={refresh} retryLabel={vi ? 'Thử lại' : 'Retry'} />
        ) : canEdit ? (
          <Alert severity="warning">{vi ? 'Layout này vừa bị người khác xoá.' : 'Someone else has just deleted this layout.'}</Alert>
        ) : (
          <Alert severity="warning">{vi ? 'Chỉ bộ phận PE IT mới được sửa sơ đồ vị trí.' : 'Only section PE IT may edit the map.'}</Alert>
        )}
      </DialogContent>
      <DialogActions><Button onClick={onClose}>{vi ? 'Đóng' : 'Close'}</Button></DialogActions>
    </Dialog>
  )
}

interface EditorProps extends Props {
  layout: CurrentLayout
  initial: readonly MachinePosition[]
  server: ServerLayout | undefined
  /** Machine code -> title of another layout it is drawn on. */
  elsewhere: ReadonlyMap<string, string>
  onRestart: () => void
}

function Editor({ lang, layout, initial, server, elsewhere, assetCodes, onClose, onRestart }: EditorProps) {
  const vi = lang === 'vi'
  const { apply } = useMapLayouts()
  const size = { imgW: layout.imgW, imgH: layout.imgH }
  const rotationDeg = layout.rotationDeg ?? 0
  // Taken once: saving a background gives a new version but keeps the positions being edited.
  const [saved] = useState<readonly EditMachine[]>(() => initial.map((m) => toEditMachine(m, size)))
  /** Every state since opening; the last one is shown, undo drops it. Steps in a row with the same `run` count as one. */
  const [history, setHistory] = useState<readonly { machines: readonly EditMachine[]; run?: string }[]>([{ machines: saved }])
  const [selected, setSelected] = useState<PlaceRef | null>(null)
  const [query, setQuery] = useState('')
  const [newCode, setNewCode] = useState('')
  /** Code waiting for a click on the map. */
  const [placing, setPlacing] = useState('')
  const [rename, setRename] = useState<string | null>(null)
  const [background, setBackground] = useState(false)
  const [discard, setDiscard] = useState<'close' | 'restart' | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null)

  const { machines } = history[history.length - 1]
  const changes = useMemo(() => changesBetween(saved, machines), [saved, machines])
  const changed = useMemo(() => new Set([...changes.added, ...changes.changed]), [changes])
  const count = changes.added.length + changes.changed.length + changes.removed.length
  const dirty = count > 0
  const codes = useMemo(() => new Set(machines.map((m) => m.code)), [machines])
  const machine = selected ? machines.find((m) => m.code === selected.code) : undefined
  const place = selected && machine?.places[selected.index]

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const commit = (next: readonly EditMachine[], run?: string) =>
    setHistory((h) => [...(run && h[h.length - 1].run === run ? h.slice(0, -1) : h), { machines: next, run }])
  const select = (ref: PlaceRef | null) => { setSelected(ref); setRename(null) }
  const undo = () => {
    if (history.length < 2) return
    const back = history[history.length - 2].machines
    setHistory(history.slice(0, -1))
    if (selected && !back.find((m) => m.code === selected.code)?.places[selected.index]) select(null)
  }
  const update = (code: string, change: (m: EditMachine) => EditMachine, run?: string) => commit(machines.map((m) => (m.code === code ? change(m) : m)), run)
  const changePlace = (ref: PlaceRef, next: Place, run?: string) =>
    update(ref.code, (m) => ({ ...m, places: m.places.map((p, i) => (i === ref.index ? next : p)) }), run)
  const removePlace = (ref: PlaceRef) => {
    const m = machines.find((x) => x.code === ref.code)
    if (!m) return
    if (m.places.length > 1) update(ref.code, (x) => ({ ...x, places: x.places.filter((_, i) => i !== ref.index) }))
    else commit(machines.filter((x) => x.code !== ref.code))
    select(null)
  }

  const codeProblem = (input: string, own = ''): string => {
    const code = normalizeCode(input)
    if (!code || code === own) return ''
    if (!isValidCode(code)) return vi ? 'Mã máy không hợp lệ' : 'Not a valid machine code'
    if (codes.has(code)) return vi ? `${code} đã có trên sơ đồ này` : `${code} is already on this map`
    return ''
  }
  const startPlacing = () => {
    const code = normalizeCode(newCode)
    if (!code || codeProblem(newCode)) return
    setPlacing(code)
    select(null)
  }
  const placeNew = (at: Point) => {
    commit([...machines, { code: placing, places: [newPlace(at, size)] }])
    select({ code: placing, index: 0 })
    setPlacing('')
    setNewCode('')
  }
  const applyRename = () => {
    if (rename === null || !machine || codeProblem(rename, machine.code)) return
    const code = normalizeCode(rename)
    if (code && code !== machine.code) {
      update(machine.code, (m) => ({ ...m, code }))
      setSelected({ code, index: selected!.index })
    }
    setRename(null)
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      apply(await saveMapMachines(layout.id, server?.version ?? 0, machines.map(toMachinePosition)))
      onClose()
    } catch (e) {
      setSaving(false)
      setError({ message: e instanceof Error ? e.message : String(e), conflict: e instanceof MapLayoutError && e.status === 409 })
    }
  }
  const leave = () => {
    if (saving) return
    if (dirty) setDiscard('close')
    else onClose()
  }

  const onKeyDown = (e: KeyboardEvent) => {
    // Dialogs opened from here bubble through React too; typing keeps its own keys.
    if (background || discard || !(e.target instanceof Element) || e.target.closest('input, textarea, [role="listbox"]')) return
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      undo()
    } else if (selected && place && e.key in ARROWS) {
      e.preventDefault()
      const [dx, dy] = ARROWS[e.key].map((v) => v * NUDGE * (e.shiftKey ? 10 : 1))
      const [x, y] = screenDelta(dx, dy, rotationDeg)
      changePlace(selected, movePlace(place, x * 100, y * 100), `nudge ${selected.code}/${selected.index}`)
    } else if (selected && e.key === 'Delete') {
      e.preventDefault()
      removePlace(selected)
    }
  }

  const listed = machines.filter((m) => m.code.includes(normalizeCode(query)))
  const summary = [
    changes.added.length ? (vi ? `${changes.added.length} thêm` : `${changes.added.length} added`) : '',
    changes.changed.length ? (vi ? `${changes.changed.length} sửa` : `${changes.changed.length} changed`) : '',
    changes.removed.length ? (vi ? `${changes.removed.length} xoá` : `${changes.removed.length} removed`) : '',
  ].filter(Boolean).join(' · ')

  return (
    <Dialog
      open
      fullScreen
      aria-label={vi ? `Chỉnh sửa ${layout.title}` : `Edit ${layout.title}`}
      onKeyDown={onKeyDown}
      onClose={() => {
        // Esc: first drops what is in progress, then leaves.
        if (placing) setPlacing('')
        else if (selected) select(null)
        else leave()
      }}
    >
      <Stack spacing={1} sx={{ p: 1, height: '100%', minHeight: 0 }}>
        <Stack direction="row" useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
          <Typography variant="h2" component="h2" sx={{ mr: 1 }}>{vi ? 'Chỉnh sửa' : 'Edit'}: {layout.title}</Typography>
          <Typography variant="body2" color="text.secondary" aria-live="polite">{summary || (vi ? 'Chưa có thay đổi' : 'No changes')}</Typography>
          <Box sx={{ flex: 1 }} />
          <Button color="inherit" startIcon={<UndoRounded />} disabled={saving || history.length < 2} onClick={undo}>{vi ? 'Hoàn tác' : 'Undo'}</Button>
          <Button color="inherit" startIcon={<WallpaperRounded />} disabled={saving} onClick={() => setBackground(true)}>{vi ? 'Đổi ảnh nền' : 'Change background'}</Button>
          <Button color="inherit" disabled={saving} onClick={leave}>{vi ? 'Thoát' : 'Exit'}</Button>
          <Button variant="contained" disabled={saving || !dirty} onClick={() => void save()}>{saving ? (vi ? 'Đang lưu...' : 'Saving...') : (vi ? 'Lưu vị trí' : 'Save positions')}</Button>
        </Stack>
        {error && (
          <Alert
            severity="error"
            action={error.conflict ? <Button color="inherit" size="small" onClick={() => setDiscard('restart')}>{vi ? 'Tải bản mới nhất' : 'Load the latest'}</Button> : undefined}
          >
            {vi ? 'Không lưu được: ' : 'Could not save: '}{error.message}
          </Alert>
        )}
        {placing && (
          <Alert severity="info" action={<Button color="inherit" size="small" onClick={() => setPlacing('')}>{vi ? 'Huỷ' : 'Cancel'}</Button>}>
            {vi ? `Bấm vào chỗ đặt máy ${placing} trên bản đồ.` : `Click where ${placing} stands on the map.`}
          </Alert>
        )}
        <Box sx={{ flex: 1, minHeight: 0, display: 'grid', gap: 1, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) 300px' }, gridTemplateRows: { xs: 'minmax(0, 2fr) minmax(0, 1fr)', md: 'minmax(0, 1fr)' } }}>
          <Card sx={{ minHeight: 0 }}>
            <MachineEditScene
              lang={lang}
              title={layout.title}
              imageData={layout.imageData}
              {...size}
              rotationDeg={rotationDeg}
              areas={layout.areas}
              machines={machines}
              changed={changed}
              selected={selected}
              onSelect={select}
              onChangePlace={(ref, next) => changePlace(ref, next)}
              onPick={placing ? placeNew : undefined}
            />
          </Card>
          <Card sx={{ minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            {machine && place && selected ? (
              <Stack spacing={1.5} sx={{ p: 2, overflow: 'auto' }}>
                <Button size="small" color="inherit" startIcon={<ArrowBackRounded />} sx={{ alignSelf: 'flex-start' }} onClick={() => select(null)}>{vi ? 'Danh sách máy' : 'All machines'}</Button>
                <TextField
                  size="small"
                  label={vi ? 'Mã máy' : 'Machine code'}
                  value={rename ?? machine.code}
                  error={!!codeProblem(rename ?? '', machine.code)}
                  helperText={codeProblem(rename ?? '', machine.code) || undefined}
                  onChange={(e) => setRename(e.target.value)}
                  onBlur={applyRename}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') applyRename()
                    if (e.key === 'Escape') { e.stopPropagation(); setRename(null) }
                  }}
                />
                {machine.places.length > 1 && <Typography variant="body2">{vi ? `Đang chọn chỗ ${selected.index + 1}/${machine.places.length} của máy này.` : `Place ${selected.index + 1} of ${machine.places.length} of this machine.`}</Typography>}
                {elsewhere.has(machine.code) && <Alert severity="warning">{vi ? `Máy này cũng đang có trên ${elsewhere.get(machine.code)}.` : `This machine is also drawn on ${elsewhere.get(machine.code)}.`}</Alert>}
                <FormControlLabel
                  control={<Switch size="small" checked={!!machine.uncertain} onChange={(_, on) => update(machine.code, (m) => ({ code: m.code, places: m.places, ...(on ? { uncertain: true } : {}) }))} />}
                  label={vi ? 'Cần kiểm tra lại' : 'Needs checking'}
                />
                <Button variant="outlined" startIcon={<RotateRightRounded />} onClick={() => changePlace(selected, rotatePlace(place, size))}>{vi ? 'Xoay 90°' : 'Turn 90°'}</Button>
                <Button variant="outlined" color="error" startIcon={<DeleteOutlineRounded />} onClick={() => removePlace(selected)}>
                  {machine.places.length > 1 ? (vi ? 'Xoá chỗ này' : 'Remove this place') : (vi ? 'Xoá khỏi sơ đồ' : 'Remove from the map')}
                </Button>
                <Typography variant="caption" color="text.secondary">
                  {vi ? 'Kéo máy để dời, kéo ô vuông ở góc để đổi cỡ. Phím mũi tên dời từng chút (giữ Shift để dời nhanh), Ctrl+Z để hoàn tác.' : 'Drag the machine to move it, its corner square to resize it. Arrow keys nudge it (Shift: faster), Ctrl+Z undoes.'}
                </Typography>
              </Stack>
            ) : (
              <>
                <Stack spacing={1} sx={{ p: 2, pb: 1.5 }}>
                  <Typography variant="overline" color="text.secondary">{vi ? 'Thêm máy' : 'Add a machine'}</Typography>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                    <Autocomplete
                      freeSolo
                      fullWidth
                      size="small"
                      options={assetCodes.filter((c) => !codes.has(c))}
                      inputValue={newCode}
                      onInputChange={(_, v) => setNewCode(v)}
                      renderInput={(params) => (
                        <TextField
                          {...params}
                          label={vi ? 'Mã máy mới' : 'New machine code'}
                          error={!!codeProblem(newCode)}
                          helperText={codeProblem(newCode) || (elsewhere.has(normalizeCode(newCode)) ? (vi ? `Đang có trên ${elsewhere.get(normalizeCode(newCode))}` : `Also on ${elsewhere.get(normalizeCode(newCode))}`) : undefined)}
                        />
                      )}
                    />
                    <Button variant="outlined" sx={{ height: 40, whiteSpace: 'nowrap', flexShrink: 0 }} disabled={!newCode.trim() || !!codeProblem(newCode)} onClick={startPlacing}>{vi ? 'Đặt máy' : 'Place'}</Button>
                  </Stack>
                </Stack>
                <Divider />
                <TextField
                  size="small"
                  sx={{ m: 2, mb: 1 }}
                  placeholder={vi ? 'Tìm trên sơ đồ' : 'Find on the map'}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  slotProps={{ htmlInput: { 'aria-label': vi ? 'Tìm máy trên sơ đồ' : 'Find a machine on the map' }, input: { startAdornment: <InputAdornment position="start"><SearchRounded fontSize="small" /></InputAdornment> } }}
                />
                <List dense disablePadding sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
                  {listed.flatMap((m) => m.places.map((_, i) => (
                    <ListItemButton key={`${m.code}/${i}`} onClick={() => { setPlacing(''); select({ code: m.code, index: i }) }} sx={{ py: 0.25, gap: 1 }}>
                      <Typography variant="body2" sx={{ flex: 1, fontWeight: changed.has(m.code) ? 700 : 400 }}>{m.code}{m.places.length > 1 ? ` (${i + 1}/${m.places.length})` : ''}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {changes.added.includes(m.code) ? (vi ? 'mới thêm' : 'added') : changed.has(m.code) ? (vi ? 'đã sửa' : 'changed') : m.uncertain ? (vi ? 'cần kiểm tra' : 'to check') : ''}
                      </Typography>
                    </ListItemButton>
                  )))}
                </List>
              </>
            )}
          </Card>
        </Box>
      </Stack>

      {background && (
        <BackgroundDialog
          lang={lang}
          layout={layout}
          machines={machines}
          version={server?.version ?? 0}
          customized={!layout.custom && server?.imageId != null}
          onSaved={(next) => { apply(next); setBackground(false) }}
          onClose={() => setBackground(false)}
        />
      )}
      <Dialog open={discard !== null} onClose={() => setDiscard(null)} aria-label={vi ? 'Bỏ thay đổi' : 'Discard changes'}>
        <DialogContent><DialogContentText>{vi ? `Bỏ các thay đổi chưa lưu (${summary})?` : `Discard the unsaved changes (${summary})?`}</DialogContentText></DialogContent>
        <DialogActions>
          <Button color="inherit" onClick={() => setDiscard(null)}>{vi ? 'Sửa tiếp' : 'Keep editing'}</Button>
          <Button color="error" onClick={() => (discard === 'restart' ? onRestart() : onClose())}>{vi ? 'Bỏ thay đổi' : 'Discard'}</Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  )
}
