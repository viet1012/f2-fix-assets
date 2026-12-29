import { Autocomplete, Box, Button, Card, Chip, FormControlLabel, IconButton, Popover, Stack, Switch, Tab, Tabs, TextField, Tooltip, Typography } from '@mui/material'
import FullscreenExitRounded from '@mui/icons-material/FullscreenExitRounded'
import FullscreenRounded from '@mui/icons-material/FullscreenRounded'
import InfoOutlined from '@mui/icons-material/InfoOutlined'
import { useEffect, useMemo, useRef, useState } from 'react'
import { machinesOnLayout } from '../../data/machinePositions'
import { FLOORS, MAP_DIV, MAP_FACTORY, ZONE_INDEX } from '../../data/mapData'
import { useFillHeight } from '../../hooks/useFillHeight'
import type { FixedAsset, Lang } from '../../types/fixedAsset'
import { uniq } from '../../utils/fixedAsset'
import { assetsByMachine } from '../../utils/machinePosition'
import { assetLayoutId, matchesZoneNormalized, normalize, rowsForLayout } from '../../utils/zone'
import { FloorMap, MACHINE_COLORS, type MapMachine, type MapZone } from './FloorMap'
import { MachineDetailPanel } from './MachineDetailPanel'
import { ZoneDetailPanel } from './ZoneDetailPanel'
import { density } from '../../theme/density'
import { glassFilterControls, glassFilterReset, glassPopover, glassTabs } from '../../theme/liquidGlass'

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

export default function MapTab({ rows, lang }: { rows: FixedAsset[]; lang: Lang }) {
  const vi = lang === 'vi'
  const [floorIndex, setFloorIndex] = useState(0)
  const [pic, setPic] = useState('')
  const [zone, setZone] = useState('')
  const [machine, setMachine] = useState('')
  const [showMachines, setShowMachines] = useState(true)
  const [showZones, setShowZones] = useState(true)
  const [legendAnchor, setLegendAnchor] = useState<HTMLElement | null>(null)
  const [fullscreen, setFullscreen] = useState(false)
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
  const floor = FLOORS[floorIndex]
  // Place assets by zone (ZONE_INDEX), not by `floor`, so rows whose floor disagrees with the drawing still show up.
  const { visible, mismatched } = useMemo(() => {
    const scoped = rowsForLayout(base, floor, ZONE_INDEX)
    return pic
      ? { visible: scoped.rows.filter((r) => r.pic === pic), mismatched: scoped.mismatched.filter((r) => r.pic === pic) }
      : { visible: scoped.rows, mismatched: scoped.mismatched }
  }, [base, floor, pic])
  const selectedRows = useMemo(() => (zone ? visible.filter((r) => matchesZoneNormalized(r, zone)) : []), [visible, zone])
  const zones: MapZone[] = useMemo(
    () => floor.zones.map((z) => ({ code: z.code, x: z.x, y: z.y, count: visible.filter((r) => matchesZoneNormalized(r, z.code)).length })),
    [floor, visible],
  )
  // Matched against every filtered row (not only this layout's), so a machine recorded in another zone is still found.
  const machineAssets = useMemo(() => assetsByMachine(pic ? rows.filter((r) => r.pic === pic) : rows), [rows, pic])
  const drawn = machinesOnLayout(floor.id)
  const machines: MapMachine[] = useMemo(
    () => drawn.map((m) => ({ ...m, name: machineAssets.get(m.code)?.[0].name, matched: machineAssets.has(m.code) })),
    [drawn, machineAssets],
  )
  const drawnCodes = useMemo(() => new Set(drawn.map((m) => m.code)), [drawn])
  const matchedCount = machines.filter((m) => m.matched).length
  const machineRows = machineAssets.get(machine) ?? []
  const recordedLayout = machineRows.length ? assetLayoutId(machineRows[0], ZONE_INDEX) : null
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
          value={floorIndex}
          onChange={(_, i: number) => { setFloorIndex(i); selectZone('') }}
          variant="scrollable"
          scrollButtons="auto"
          aria-label={vi ? 'Chọn tầng / khu vực' : 'Select floor / area'}
        >
          {FLOORS.map((f, i) => <Tab key={f.id} value={i} label={f.title} />)}
        </Tabs>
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
        <Box sx={{ flex: 1 }} />
        {drawn.length > 0 && (
          <Stack direction="row" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.8125rem' }, '& .MuiFormControlLabel-root:last-of-type': { mr: 0 } }}>
            <FormControlLabel control={<Switch size="small" checked={showMachines} onChange={(_, on) => { setShowMachines(on); if (!on) setMachine('') }} />} label={vi ? 'Vị trí máy' : 'Machines'} />
            <FormControlLabel control={<Switch size="small" checked={showZones} onChange={(_, on) => setShowZones(on)} />} label={vi ? 'Nhãn khu vực' : 'Zone badges'} />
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
            areas={'areas' in floor ? floor.areas : undefined}
            rotationDeg={'rotationDeg' in floor ? floor.rotationDeg : undefined}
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
              otherLayout={recordedLayout !== null && recordedLayout !== floor.id ? FLOORS.find((f) => f.id === recordedLayout)?.title : undefined}
              onClose={() => setMachine('')}
            />
          ) : (
            <ZoneDetailPanel lang={lang} zone={zone} rows={selectedRows} zones={zones} onSelectZone={selectZone} drawnCodes={drawnCodes} onLocateMachine={locateMachine} />
          )}
        </Card>
      </Box>
    </Stack>
  )
}
