import { Autocomplete, Box, Button, Card, Chip, FormControlLabel, IconButton, Menu, MenuItem, Popover, Stack, Switch, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material'
import FullscreenExitRounded from '@mui/icons-material/FullscreenExitRounded'
import FullscreenRounded from '@mui/icons-material/FullscreenRounded'
import AddRounded from '@mui/icons-material/AddRounded'
import EditOutlined from '@mui/icons-material/EditOutlined'
import InfoOutlined from '@mui/icons-material/InfoOutlined'
import MoreVertRounded from '@mui/icons-material/MoreVertRounded'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { FLOORS, MAP_DIV, MAP_FACTORY, ZONE_INDEX } from '../../data/mapData'
import { useMapLayouts } from '../../hooks/mapLayoutsContext'
import { useCurrentLayouts } from '../../hooks/useCurrentLayouts'
import { useFillHeight } from '../../hooks/useFillHeight'
import type { FixedAsset, Lang } from '../../types/fixedAsset'
import { uniq } from '../../utils/fixedAsset'
import { assetsByMachine } from '../../utils/machinePosition'
import { assetLayoutId, matchesZoneNormalized, normalize, rowsForLayout } from '../../utils/zone'
import { LoadingState } from '../common/States'
import { FloorMap, MACHINE_COLORS, type MapMachine, type MapZone } from './FloorMap'
import { MachineDetailPanel } from './MachineDetailPanel'
import { MachineListPanel } from './MachineListPanel'
import { ZoneDetailPanel } from './ZoneDetailPanel'
import { density } from '../../theme/density'
import { glassFilterControls, glassFilterReset, glassPopover, glassTabs } from '../../theme/liquidGlass'

/** Only section PE IT opens it. */
const MapEditor = lazy(() => import('./MapEditor'))
const AddLayoutDialog = lazy(() => import('./LayoutDialogs').then((m) => ({ default: m.AddLayoutDialog })))
const RenameLayoutDialog = lazy(() => import('./LayoutDialogs').then((m) => ({ default: m.RenameLayoutDialog })))
const DeleteLayoutDialog = lazy(() => import('./LayoutDialogs').then((m) => ({ default: m.DeleteLayoutDialog })))

function LegendDot({ color, label, ring = false }: { color: string; label: string; ring?: boolean }) {
  return (
    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
      <Box aria-hidden sx={{ width: 12, height: 12, borderRadius: '50%', bgcolor: color, border: '2px solid #fff', boxShadow: ring ? '0 0 0 2px rgba(37,99,235,.35)' : '0 0 0 1px rgba(0,0,0,.15)' }} />
      <Typography variant="caption" color="text.secondary">{label}</Typography>
    </Stack>
  )
}

/** Page padding under the map (AppLayout's main), and the least height the map is still usable at. */
const BOTTOM_GAP = 12
const MIN_HEIGHT = 420

export default function MapTab(props: { rows: FixedAsset[]; lang: Lang }) {
  const { status } = useMapLayouts()
  // Until the saved map is known: the one built into the app could show machines at an old place.
  if (status === 'idle' || status === 'loading') return <LoadingState label={props.lang === 'vi' ? 'Đang tải sơ đồ...' : 'Loading the map...'} />
  return <MapWorkspace {...props} />
}

function MapWorkspace({ rows, lang }: { rows: FixedAsset[]; lang: Lang }) {
  const vi = lang === 'vi'
  const [floorId, setFloorId] = useState<string>(FLOORS[0].id)
  const [pic, setPic] = useState('')
  const [zone, setZone] = useState('')
  const [machine, setMachine] = useState('')
  const [showMachines, setShowMachines] = useState(true)
  const [showZones, setShowZones] = useState(true)
  const [legendAnchor, setLegendAnchor] = useState<HTMLElement | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
  const [editing, setEditing] = useState(false)
  const [layoutDialog, setLayoutDialog] = useState<'add' | 'rename' | 'delete' | null>(null)
  const [layoutMenu, setLayoutMenu] = useState<HTMLElement | null>(null)
  const { status: savedStatus, canEdit, byId, load } = useMapLayouts()
  const { allLayouts, machinesOf } = useCurrentLayouts()
  const gridRef = useRef<HTMLDivElement>(null)
  const fillHeight = useFillHeight(gridRef, BOTTOM_GAP, MIN_HEIGHT)
  // Full screen: Esc leaves it (menus and popovers stop their own Esc first); the page behind does not scroll.
  useEffect(() => {
    if (!fullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) setFullscreen(false)
    }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [fullscreen])
  const base = useMemo(
    () => rows.filter((r) => normalize(r.factory) === normalize(MAP_FACTORY) && normalize(r.div) === normalize(MAP_DIV)),
    [rows],
  )
  const pics = useMemo(() => uniq(base.map((r) => r.pic)), [base])
  const floor = allLayouts.find((l) => l.id === floorId) ?? allLayouts[0] // deleted meanwhile: the first one
  const drawn = machinesOf(floor.id)
  // Matched against every filtered row (not only this layout's), so a machine recorded in another zone is still found.
  const machineAssets = useMemo(() => assetsByMachine(pic ? rows.filter((r) => r.pic === pic) : rows), [rows, pic])
  // Place assets by zone (ZONE_INDEX), not by `floor`, so rows whose floor disagrees with the drawing still show up.
  const { visible, mismatched } = useMemo((): { visible: FixedAsset[]; mismatched: FixedAsset[] } => {
    // Added in the app: no zones, so its assets are those of the machines drawn on it.
    if (floor.custom) return { visible: drawn.flatMap((m) => machineAssets.get(m.code) ?? []), mismatched: [] }
    const scoped = rowsForLayout<FixedAsset, string>(base, floor, ZONE_INDEX)
    return pic
      ? { visible: scoped.rows.filter((r) => r.pic === pic), mismatched: scoped.mismatched.filter((r) => r.pic === pic) }
      : { visible: scoped.rows, mismatched: scoped.mismatched }
  }, [base, floor, pic, drawn, machineAssets])
  const selectedRows = useMemo(() => (zone ? visible.filter((r) => matchesZoneNormalized(r, zone)) : []), [visible, zone])
  const zones: MapZone[] = useMemo(
    () => floor.zones.map((z) => ({ code: z.code, x: z.x, y: z.y, count: visible.filter((r) => matchesZoneNormalized(r, z.code)).length })),
    [floor, visible],
  )
  const lastEdit = byId.get(floor.id)
  const machines: MapMachine[] = useMemo(
    () => drawn.map((m) => ({ ...m, name: machineAssets.get(m.code)?.[0].name, matched: machineAssets.has(m.code) })),
    [drawn, machineAssets],
  )
  /** Main machine codes of the data (accessories share the machine's spot), offered by the editor. */
  const assetCodes = useMemo(() => (editing ? [...assetsByMachine(floor.custom ? rows : base).keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) : []), [editing, base, rows, floor.custom])
  const drawnCodes = useMemo(() => new Set(drawn.map((m) => m.code)), [drawn])
  const matchedCount = machines.filter((m) => m.matched).length
  const machineRows = machineAssets.get(machine) ?? []
  const recordedLayout = machineRows.length ? assetLayoutId(machineRows[0], ZONE_INDEX) : null
  const showLayout = (id: string) => { setFloorId(id); setZone(''); setMachine('') }
  const selectZone = (code: string) => { setZone(code); setMachine('') }
  const locateMachine = (code: string) => { setMachine(code); setShowMachines(true) }

  const fullscreenLabel = fullscreen ? (vi ? 'Thoát toàn màn hình (Esc)' : 'Exit full screen (Esc)') : (vi ? 'Toàn màn hình' : 'Full screen')
  /** Map beside the list (lg): both end at the window's bottom edge, so the whole tab is one page without scrolling. */
  const cardHeight = fullscreen ? '100%' : { xs: 480, lg: fillHeight ?? 640 }

  return (
    <Stack
      spacing={1}
      data-testid="map-tab"
      data-fullscreen={fullscreen}
      sx={fullscreen ? { position: 'fixed', inset: 0, zIndex: (theme) => theme.zIndex.modal - 1, p: 1, bgcolor: 'background.default' } : undefined}
    >
      {/* One floating row: layout, PIC, counts, layer switches, legend. It only wraps when the window is narrow. */}
      <Stack direction="row" useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.75 }}>
        <Tabs
          sx={(theme) => ({ ...glassTabs(theme), padding: '3px', maxWidth: '100%', width: 'fit-content', '&& .MuiTab-root': { minHeight: 30, height: 30, paddingInline: '10px' } })}
          value={floor.id}
          onChange={(_, id: string) => showLayout(id)}
          variant="scrollable"
          scrollButtons="auto"
          aria-label={vi ? 'Chọn tầng / khu vực' : 'Select floor / area'}
        >
          {allLayouts.map((f) => <Tab key={f.id} value={f.id} label={f.title} />)}
        </Tabs>
        {canEdit && (
          <Button size="small" startIcon={<AddRounded />} sx={{ whiteSpace: 'nowrap' }} onClick={() => setLayoutDialog('add')}>{vi ? 'Thêm layout' : 'Add layout'}</Button>
        )}
        <Autocomplete
          options={pics}
          value={pic || null}
          onChange={(_, next) => { setPic(next ?? ''); selectZone('') }}
          isOptionEqualToValue={(opt, val) => opt === val}
          autoHighlight
          sx={(theme) => ({ ...glassFilterControls(theme), width: { xs: '100%', sm: 190 } })}
          noOptionsText={vi ? 'Không có giá trị' : 'No options'}
          renderInput={(params) => <TextField {...params} label="PIC Checked" placeholder={vi ? 'Tất cả PIC' : 'All PIC'} />}
        />
        <Typography variant="body2" color="text.secondary" aria-live="polite">
          <Box component="strong" sx={{ color: 'text.primary' }}>{visible.length.toLocaleString()}</Box> {vi ? 'tài sản' : 'assets'}
          {zone ? ` · ${zone}: ${selectedRows.length}` : ''}
          {drawn.length > 0 && (vi ? ` · ${matchedCount}/${drawn.length} máy khớp dữ liệu` : ` · ${matchedCount}/${drawn.length} machines matched`)}
        </Typography>
        {mismatched.length > 0 && (
          <Tooltip title={vi ? `${mismatched.length} tài sản có tầng (Floor) lệch với zone, hiển thị theo zone.` : `${mismatched.length} asset(s) have a floor that disagrees with their zone; shown by zone.`}>
            <Chip size="small" color="info" variant="outlined" tabIndex={0} label={vi ? `${mismatched.length} lệch tầng` : `${mismatched.length} floor mismatch`} />
          </Tooltip>
        )}
        {savedStatus === 'error' && (
          <Tooltip title={vi ? 'Không tải được các thay đổi mới nhất từ server; đang hiện sơ đồ có sẵn trong app. Bấm để tải lại.' : 'The latest changes could not be loaded from the server; showing the map built into the app. Click to retry.'}>
            <Chip size="small" color="warning" variant="outlined" onClick={() => { load().catch(() => {}) }} label={vi ? 'Sơ đồ gốc' : 'Built-in map'} />
          </Tooltip>
        )}
        <Box sx={{ flex: 1 }} />
        {canEdit && (
          <Button size="small" variant="outlined" startIcon={<EditOutlined />} onClick={() => { setMachine(''); setEditing(true) }}>{vi ? 'Chỉnh sửa' : 'Edit'}</Button>
        )}
        {canEdit && floor.custom && (
          <>
            <Tooltip title={vi ? 'Đổi tên / xoá layout' : 'Rename / delete layout'}>
              <IconButton size="small" aria-label={vi ? 'Đổi tên / xoá layout' : 'Rename / delete layout'} aria-haspopup="menu" aria-expanded={layoutMenu !== null} onClick={(e) => setLayoutMenu(e.currentTarget)}>
                <MoreVertRounded fontSize="small" />
              </IconButton>
            </Tooltip>
            <Menu anchorEl={layoutMenu} open={layoutMenu !== null} onClose={() => setLayoutMenu(null)}>
              <MenuItem dense onClick={() => { setLayoutMenu(null); setLayoutDialog('rename') }}>{vi ? 'Đổi tên' : 'Rename'}</MenuItem>
              <MenuItem dense sx={{ color: 'error.main' }} onClick={() => { setLayoutMenu(null); setLayoutDialog('delete') }}>{vi ? 'Xoá layout' : 'Delete layout'}</MenuItem>
            </Menu>
          </>
        )}
        {drawn.length > 0 && (
          <Stack direction="row" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.8125rem' }, '& .MuiFormControlLabel-root:last-of-type': { mr: 0 } }}>
            <FormControlLabel control={<Switch size="small" checked={showMachines} onChange={(_, on) => { setShowMachines(on); if (!on) setMachine('') }} />} label={vi ? 'Vị trí máy' : 'Machines'} />
            {!floor.custom && <FormControlLabel control={<Switch size="small" checked={showZones} onChange={(_, on) => setShowZones(on)} />} label={vi ? 'Nhãn khu vực' : 'Zone badges'} />}
          </Stack>
        )}
        <Button
          size="small"
          color="inherit"
          startIcon={<InfoOutlined />}
          aria-haspopup="dialog"
          aria-expanded={legendAnchor !== null}
          onClick={(e) => setLegendAnchor(e.currentTarget)}
          sx={(theme) => ({ ...glassFilterReset(theme), whiteSpace: 'nowrap' })}
        >
          {vi ? 'Chú giải' : 'Legend'}
        </Button>
        <Popover
          open={legendAnchor !== null}
          anchorEl={legendAnchor}
          onClose={() => setLegendAnchor(null)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
          transformOrigin={{ vertical: 'top', horizontal: 'right' }}
          slotProps={{ paper: { role: 'dialog', 'aria-label': vi ? 'Chú giải' : 'Legend', sx: (theme) => ({ ...glassPopover(theme), p: 1.5, maxWidth: 300 }) } }}
        >
          <Stack spacing={1}>
            <LegendDot color="#2563eb" label={vi ? 'Có tài sản (số lượng)' : 'Has assets (count)'} />
            <LegendDot color="#64748b" label={vi ? 'Không có tài sản' : 'No assets'} />
            <LegendDot color="#1d4ed8" label={vi ? 'Đang chọn' : 'Selected'} ring />
            {drawn.length > 0 && (
              <>
                <LegendDot color={MACHINE_COLORS.matched} label={vi ? 'Máy' : 'Machine'} />
                <LegendDot color={MACHINE_COLORS.unmatched} label={vi ? 'Máy ngoài dữ liệu / bộ lọc' : 'Machine not in data / filter'} />
              </>
            )}
            <Typography variant="caption" color="text.secondary">
              {vi ? 'Sơ đồ layout chỉ áp dụng cho Factory 2 (KVH).' : 'Layout map applies to Factory 2 (KVH) only.'}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {vi ? 'Lăn chuột để zoom, giữ chuột kéo để di chuyển.' : 'Scroll to zoom, drag to pan.'}
            </Typography>
            {lastEdit?.updatedAt && (
              <Typography variant="caption" color="text.secondary">
                {vi ? 'Sơ đồ sửa lần cuối' : 'Map last edited'}: {lastEdit.updatedByName ?? lastEdit.updatedBy}, {new Date(lastEdit.updatedAt).toLocaleString(vi ? 'vi-VN' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })}
              </Typography>
            )}
          </Stack>
        </Popover>
      </Stack>

      <Box
        ref={gridRef}
        sx={{
          display: 'grid',
          gap: fullscreen ? 1 : density.gap,
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 300px' },
          ...(fullscreen ? { flex: 1, minHeight: 0, gridTemplateRows: { xs: 'minmax(0, 2fr) minmax(0, 1fr)', lg: 'minmax(0, 1fr)' } } : {}),
        }}
      >
        <Card sx={{ height: cardHeight }}>
          <FloorMap
            lang={lang}
            key={floor.id}
            title={floor.title}
            imageData={floor.imageData}
            imgW={floor.imgW}
            imgH={floor.imgH}
            zones={drawn.length > 0 && !showZones ? [] : zones}
            areas={floor.areas}
            rotationDeg={floor.rotationDeg}
            selectedZone={zone}
            onSelectZone={selectZone}
            machines={showMachines ? machines : undefined}
            selectedMachine={machine}
            onSelectMachine={setMachine}
            zoomActions={
              <Tooltip title={fullscreenLabel}>
                <IconButton size="small" aria-label={fullscreenLabel} aria-pressed={fullscreen} onClick={() => setFullscreen((on) => !on)}>
                  {fullscreen ? <FullscreenExitRounded fontSize="small" /> : <FullscreenRounded fontSize="small" />}
                </IconButton>
              </Tooltip>
            }
          />
        </Card>
        <Card sx={{ height: cardHeight }}>
          {machine ? (
            <MachineDetailPanel
              lang={lang}
              code={machine}
              uncertain={drawn.some((m) => m.code === machine && m.uncertain)}
              rows={machineRows}
              otherLayout={!floor.custom && recordedLayout !== null && recordedLayout !== floor.id ? FLOORS.find((f) => f.id === recordedLayout)?.title : undefined}
              onClose={() => setMachine('')}
            />
          ) : floor.custom ? (
            <MachineListPanel lang={lang} machines={machines} canEdit={canEdit} onLocateMachine={locateMachine} />
          ) : (
            <ZoneDetailPanel lang={lang} zone={zone} rows={selectedRows} zones={zones} onSelectZone={selectZone} drawnCodes={drawnCodes} onLocateMachine={locateMachine} />
          )}
        </Card>
      </Box>
      {editing && (
        <Suspense fallback={null}>
          <MapEditor lang={lang} layoutId={floor.id} assetCodes={assetCodes} onClose={() => setEditing(false)} />
        </Suspense>
      )}
      {layoutDialog && (
        <Suspense fallback={null}>
          {layoutDialog === 'add' ? (
            <AddLayoutDialog lang={lang} titles={allLayouts.map((l) => l.title)} onDone={(id) => { setLayoutDialog(null); if (id) { showLayout(id); setEditing(true) } }} onClose={() => setLayoutDialog(null)} />
          ) : layoutDialog === 'rename' ? (
            <RenameLayoutDialog lang={lang} layout={floor} titles={allLayouts.filter((l) => l !== floor).map((l) => l.title)} onDone={() => setLayoutDialog(null)} onClose={() => setLayoutDialog(null)} />
          ) : (
            <DeleteLayoutDialog lang={lang} layout={floor} machineCount={drawn.length} onDone={() => { setLayoutDialog(null); showLayout(FLOORS[0].id) }} onClose={() => setLayoutDialog(null)} />
          )}
        </Suspense>
      )}
    </Stack>
  )
}
