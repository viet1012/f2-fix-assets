import type { MachinePosition } from '../data/machinePositions'
import { API_BASE_URL, apiFetch, notifyUnauthorized } from './fixedAssetApi'

/** A layout edited in the app at least once. */
export interface ServerLayout {
  layoutId: string
  /** Goes up by 1 on every save; a save must name the version it started from (0 = never edited). */
  version: number
  /** null: the positions built into the app. */
  machines: MachinePosition[] | null
  /** Background image; null: the one built into the app. */
  imageId: number | null
  updatedBy: string | null
  updatedByName: string | null
  updatedAt: string | null
}

/** A layout added in the app (its machines and background are a ServerLayout like any other). */
export interface CustomLayout {
  layoutId: string
  title: string
  /** Frame the machine positions (in %) refer to. */
  imgW: number
  imgH: number
}

export interface ServerLayouts {
  /** Decided by the server (section PE IT); every save is checked there again. */
  canEdit: boolean
  layouts: ServerLayout[]
  /** Missing from a backend that cannot add layouts yet. */
  custom?: CustomLayout[]
}

export class MapLayoutError extends Error {
  /** 409: someone else saved this layout in the meantime. */
  constructor(readonly status: number, message: string) {
    super(message)
    this.name = 'MapLayoutError'
  }
}

const URL_BASE = `${API_BASE_URL}/api/map-layouts`

async function read<T>(response: Response): Promise<T> {
  if (response.status === 401) notifyUnauthorized()
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new MapLayoutError(response.status, typeof data?.error === 'string' ? data.error : `HTTP ${response.status}`)
  return data as T
}

const post = (path: string, body: unknown) =>
  apiFetch(`${URL_BASE}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

export const mapImageUrl = (imageId: number) => `${URL_BASE}/images/${imageId}`

export async function fetchMapLayouts(): Promise<ServerLayouts> {
  return read(await apiFetch(URL_BASE))
}

export async function createMapLayout(title: string, { imgW, imgH }: { imgW: number; imgH: number }, png: Blob): Promise<CustomLayout> {
  const body = new FormData()
  body.append('title', title)
  body.append('imgW', String(imgW))
  body.append('imgH', String(imgH))
  body.append('file', png, 'background.png')
  return read(await apiFetch(URL_BASE, { method: 'POST', body }))
}

export async function renameMapLayout(layoutId: string, title: string): Promise<CustomLayout> {
  return read(await post(`${layoutId}/rename`, { title }))
}

export async function deleteMapLayout(layoutId: string): Promise<void> {
  await read(await post(`${layoutId}/delete`, {}))
}

export async function saveMapMachines(layoutId: string, baseVersion: number, machines: MachinePosition[]): Promise<ServerLayout> {
  return read(await post(`${layoutId}/machines`, { baseVersion, machines }))
}

export async function saveMapImage(layoutId: string, baseVersion: number, png: Blob): Promise<ServerLayout> {
  const body = new FormData()
  body.append('baseVersion', String(baseVersion))
  body.append('file', png, 'background.png')
  return read(await apiFetch(`${URL_BASE}/${layoutId}/image`, { method: 'POST', body }))
}

export async function resetMapImage(layoutId: string, baseVersion: number): Promise<ServerLayout> {
  return read(await post(`${layoutId}/image/reset`, { baseVersion }))
}
