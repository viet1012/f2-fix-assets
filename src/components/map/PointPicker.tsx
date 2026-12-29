import { Box } from '@mui/material'
import type { Lang } from '../../types/fixedAsset'
import { sceneToImage, type Point } from '../../utils/mapEditing'
import { MapScene, uprightTransform } from './MapScene'

interface Props {
  lang: Lang
  title: string
  imageData: string
  width: number
  height: number
  rotationDeg?: number
  /** In px of the image. */
  points: readonly Point[]
  onPick: (at: Point) => void
}

/** Zoomable drawing on which reference points are clicked; the points are numbered in click order. */
export function PointPicker({ lang, title, imageData, width, height, rotationDeg = 0, points, onPick }: Props) {
  return (
    <MapScene
      lang={lang}
      title={title}
      imageData={imageData}
      imgW={width}
      imgH={height}
      rotationDeg={rotationDeg}
      fit="contain"
      explore
      sceneSx={{
        '& .pick-layer': { fill: 'transparent', pointerEvents: 'all', cursor: 'crosshair' },
        '& .pick-pin': {
          position: 'absolute',
          transform: `translate(-50%, -50%)${uprightTransform(rotationDeg)}`,
          width: 22,
          height: 22,
          borderRadius: '50%',
          display: 'grid',
          placeItems: 'center',
          fontSize: 12,
          fontWeight: 800,
          color: '#fff',
          bgcolor: 'rgba(234,88,12,.55)',
          border: '2px solid #ea580c',
          pointerEvents: 'none',
        },
      }}
      svg={
        <rect
          className="pick-layer"
          x={0}
          y={0}
          width={100}
          height={100}
          onClick={(e) => {
            const r = e.currentTarget.closest('.map-scene')!.getBoundingClientRect()
            const [x, y] = sceneToImage((e.clientX - r.left) / (r.width || 1), (e.clientY - r.top) / (r.height || 1), rotationDeg)
            onPick([(x * width) / 100, (y * height) / 100])
          }}
        >
          <title>{title}</title>
        </rect>
      }
    >
      {points.map(([x, y], i) => (
        <Box key={i} className="pick-pin" style={{ left: `${(x / width) * 100}%`, top: `${(y / height) * 100}%` }}>{i + 1}</Box>
      ))}
    </MapScene>
  )
}
