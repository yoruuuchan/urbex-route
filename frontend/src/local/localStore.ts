import { CapacitorHttp } from '@capacitor/core';
import JSZip from 'jszip';
import type {
  AccessStatus,
  BackupSummary,
  Basket,
  CollectionDraft,
  CoordinateInput,
  DepartureDraft,
  DeparturePoint,
  FeedbackPayload,
  FeedbackResponse,
  GeoJsonImportResult,
  LinkExtractResult,
  LinkItem,
  LinkParseResult,
  MapConfig,
  NearbyPlace,
  NearbyPlaces,
  PlaceCollection,
  PlaceCreatePayload,
  PlaceDetail,
  PlaceFilters,
  PlaceImage,
  PlaceList,
  PlacePatchPayload,
  PlaceQueryParams,
  PlaceStatus,
  PlaceSummary,
  PoiPage,
  ReverseGeocode,
  RouteDetail,
  RouteDraft,
  RouteLeg,
  RouteLegRequest,
  RouteLocation,
  RoutePlan,
  RouteWrite,
  SavedRoute,
} from '../api/types';
import { ApiClientError } from '../api/client';
import {
  createRouteLegEstimator,
  reverseGeocodeDirect,
  searchPoiDirect,
} from './amapDirect';
import {
  hasLocalAmapJsKey,
  hasLocalAmapWebServiceKey,
  isNativeApp,
  loadLocalAmapConfig,
  resolveGatewayBaseUrl,
} from './amapKeys';
import {
  generateUuid,
  haversineMeters,
  toAmapGcj02,
  toWgs84,
} from './coords';
import { DEMO_SEED_PLACES, generateDemoCoverBlob } from './seedDemo';

const DB_NAME = 'urbex-route-local-v1';
const DB_VERSION = 1;
const DEMO_SEED_VERSION = 2;
const MAX_IMAGES_PER_PLACE = 5;

interface StoredPlace {
  id: string;
  name: string;
  wgsLng: number;
  wgsLat: number;
  address: string | null;
  province: string | null;
  city: string | null;
  district: string | null;
  adcode: string | null;
  category: string | null;
  additionalCategories: string[];
  tags: string[];
  status: PlaceStatus;
  accessStatus: AccessStatus;
  accessInfoDate: string | null;
  note: string | null;
  transportNote: string | null;
  links: LinkItem[];
  imageIds: string[];
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface StoredImage {
  id: string;
  placeId: string;
  blob: Blob;
  width: number;
  height: number;
  byteSize: number;
  createdAt: string;
}

interface StoredCollection {
  id: string;
  name: string;
  placeIds: string[];
  updatedAt: string;
}

interface StoredDeparture {
  id: string;
  name: string;
  wgsLng: number;
  wgsLat: number;
  updatedAt: string;
}

interface StoredRoute {
  id: string;
  name: string;
  draft: RouteDraft;
  completedStopIds: string[];
  createdAt: string;
  updatedAt: string;
}

interface StoredStateDoc {
  key: 'singleton';
  basketIds: string[];
  seeded: boolean;
  seedVersion?: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;
let initPromise: Promise<void> | null = null;
const blobUrlCache = new Map<string, string>();
let serverMapConfigCache: MapConfig | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('places')) {
        db.createObjectStore('places', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('images')) {
        const imgStore = db.createObjectStore('images', { keyPath: 'id' });
        imgStore.createIndex('placeId', 'placeId', { unique: false });
      }
      if (!db.objectStoreNames.contains('collections')) {
        db.createObjectStore('collections', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('departures')) {
        db.createObjectStore('departures', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('routes')) {
        db.createObjectStore('routes', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('state')) {
        db.createObjectStore('state', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('无法打开本地 IndexedDB 数据库'));
  });
  return dbPromise;
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('本地数据库操作失败'));
  });
}

async function getAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  return idbReq<T[]>(tx.objectStore(storeName).getAll());
}

async function getOne<T>(storeName: string, key: IDBValidKey): Promise<T | undefined> {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readonly');
  return idbReq<T | undefined>(tx.objectStore(storeName).get(key));
}

async function putOne<T>(storeName: string, value: T): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readwrite');
  await idbReq(tx.objectStore(storeName).put(value));
}

async function deleteOne(storeName: string, key: IDBValidKey): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readwrite');
  await idbReq(tx.objectStore(storeName).delete(key));
}

async function clearStore(storeName: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(storeName, 'readwrite');
  await idbReq(tx.objectStore(storeName).clear());
}

function getBlobUrl(img: StoredImage): string {
  const existing = blobUrlCache.get(img.id);
  if (existing) return existing;
  const created = URL.createObjectURL(img.blob);
  blobUrlCache.set(img.id, created);
  return created;
}

function revokeBlobUrl(imageId: string): void {
  const existing = blobUrlCache.get(imageId);
  if (existing) {
    URL.revokeObjectURL(existing);
    blobUrlCache.delete(imageId);
  }
}

async function getSingletonState(): Promise<StoredStateDoc> {
  const state = await getOne<StoredStateDoc>('state', 'singleton');
  if (state) return state;
  const fresh: StoredStateDoc = { key: 'singleton', basketIds: [], seeded: false };
  await putOne('state', fresh);
  return fresh;
}

async function saveSingletonState(state: StoredStateDoc): Promise<void> {
  await putOne('state', state);
}

/**
 * Seed curated Chongqing demo places into IndexedDB.
 * - On Web Demo: auto-seeds once on first open so visitors have a rich interactive experience immediately.
 * - On Native Android APK: stays clean by default (user's private blank map), or can be triggered manually from Settings.
 */
export async function seedDemoDataset(): Promise<void> {
  for (const id of Array.from(blobUrlCache.keys())) {
    revokeBlobUrl(id);
  }
  await Promise.all([
    clearStore('places'),
    clearStore('images'),
    clearStore('collections'),
    clearStore('departures'),
    clearStore('routes'),
  ]);

  const now = new Date().toISOString();
  for (const seed of DEMO_SEED_PLACES) {
    const coverId = generateUuid();
    const cover = await generateDemoCoverBlob(seed.coverPalette, seed.name, seed.coverLabel);
    await putOne<StoredImage>('images', {
      id: coverId,
      placeId: seed.id,
      blob: cover.blob,
      width: cover.width,
      height: cover.height,
      byteSize: cover.blob.size,
      createdAt: now,
    });
    await putOne<StoredPlace>('places', {
      id: seed.id,
      name: seed.name,
      wgsLng: seed.wgsLng,
      wgsLat: seed.wgsLat,
      address: seed.address,
      province: seed.province,
      city: seed.city,
      district: seed.district,
      adcode: seed.adcode,
      category: seed.category,
      additionalCategories: [...seed.additionalCategories],
      tags: [...seed.tags],
      status: seed.status,
      accessStatus: seed.accessStatus,
      accessInfoDate: seed.accessInfoDate,
      note: seed.note,
      transportNote: seed.transportNote,
      links: [...seed.links],
      imageIds: [coverId],
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  await putOne<StoredCollection>('collections', {
    id: '22222222-2222-4222-8222-222222222201',
    name: '南岸废墟与江景漫步',
    placeIds: [DEMO_SEED_PLACES[0].id, DEMO_SEED_PLACES[1].id, DEMO_SEED_PLACES[2].id],
    updatedAt: now,
  });

  await putOne<StoredDeparture>('departures', {
    id: '33333333-3333-4333-8333-333333333301',
    name: '解放碑地铁站',
    wgsLng: 106.5772,
    wgsLat: 29.5572,
    updatedAt: now,
  });

  await putOne<StoredRoute>('routes', {
    id: '44444444-4444-4444-8444-444444444401',
    name: '周末南岸城市探索线',
    draft: {
      mode: 'transit',
      origin: {
        kind: 'pin',
        name: '解放碑地铁站',
        coordinate: { lng: 106.5772, lat: 29.5572, coordinateSystem: 'WGS84' },
      },
      stopIds: [DEMO_SEED_PLACES[0].id, DEMO_SEED_PLACES[1].id, DEMO_SEED_PLACES[2].id],
      endKind: 'last_stop',
      destination: null,
    },
    completedStopIds: [DEMO_SEED_PLACES[1].id],
    createdAt: now,
    updatedAt: now,
  });

  await saveSingletonState({
    key: 'singleton',
    basketIds: [DEMO_SEED_PLACES[0].id, DEMO_SEED_PLACES[2].id],
    seeded: true,
    seedVersion: DEMO_SEED_VERSION,
  });
}

async function appendMissingDemoPlaces(existingPlaces: StoredPlace[]): Promise<void> {
  const existingIds = new Set(existingPlaces.map((p) => p.id));
  const missing = DEMO_SEED_PLACES.filter((seed) => !existingIds.has(seed.id));
  if (missing.length === 0) return;

  const now = new Date().toISOString();
  for (const seed of missing) {
    const coverId = generateUuid();
    const cover = await generateDemoCoverBlob(seed.coverPalette, seed.name, seed.coverLabel);
    await putOne<StoredImage>('images', {
      id: coverId,
      placeId: seed.id,
      blob: cover.blob,
      width: cover.width,
      height: cover.height,
      byteSize: cover.blob.size,
      createdAt: now,
    });
    await putOne<StoredPlace>('places', {
      id: seed.id,
      name: seed.name,
      wgsLng: seed.wgsLng,
      wgsLat: seed.wgsLat,
      address: seed.address,
      province: seed.province,
      city: seed.city,
      district: seed.district,
      adcode: seed.adcode,
      category: seed.category,
      additionalCategories: [...seed.additionalCategories],
      tags: [...seed.tags],
      status: seed.status,
      accessStatus: seed.accessStatus,
      accessInfoDate: seed.accessInfoDate,
      note: seed.note,
      transportNote: seed.transportNote,
      links: [...seed.links],
      imageIds: [coverId],
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }
}

export async function clearAllLocalData(): Promise<void> {
  for (const id of Array.from(blobUrlCache.keys())) {
    revokeBlobUrl(id);
  }
  await Promise.all([
    clearStore('places'),
    clearStore('images'),
    clearStore('collections'),
    clearStore('departures'),
    clearStore('routes'),
  ]);
  await saveSingletonState({
    key: 'singleton',
    basketIds: [],
    seeded: true,
    seedVersion: DEMO_SEED_VERSION,
  });
}

export async function ensureLocalInitialized(): Promise<void> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const state = await getSingletonState();
    const existingPlaces = await getAll<StoredPlace>('places');
    if (!state.seeded && existingPlaces.length === 0) {
      if (!isNativeApp()) {
        // Web public demo: auto-seed rich Chongqing demo points on first visit
        await seedDemoDataset();
      } else {
        // Native Android APK: start clean for user's own private collection
        await saveSingletonState({
          key: 'singleton',
          basketIds: [],
          seeded: true,
          seedVersion: DEMO_SEED_VERSION,
        });
      }
    } else if (!isNativeApp() && (state.seedVersion ?? 1) < DEMO_SEED_VERSION) {
      // Incrementally top up newly added demo places without touching user edits or deletions
      await appendMissingDemoPlaces(existingPlaces);
      await saveSingletonState({
        ...state,
        seedVersion: DEMO_SEED_VERSION,
      });
    }
  })();
  return initPromise;
}

async function resolvePlaceImages(place: StoredPlace): Promise<PlaceImage[]> {
  const result: PlaceImage[] = [];
  for (const imgId of place.imageIds) {
    const img = await getOne<StoredImage>('images', imgId);
    if (!img) continue;
    result.push({
      id: img.id,
      url: getBlobUrl(img),
      mediaType: 'image/webp',
      width: img.width,
      height: img.height,
      byteSize: img.byteSize,
      createdAt: img.createdAt,
    });
  }
  return result;
}

async function toPlaceSummary(place: StoredPlace): Promise<PlaceSummary> {
  const wgs = { lng: place.wgsLng, lat: place.wgsLat, coordinateSystem: 'WGS84' as const };
  const gcj = toAmapGcj02(wgs);
  let coverImageUrl: string | null = null;
  if (place.imageIds.length > 0) {
    const first = await getOne<StoredImage>('images', place.imageIds[0]);
    if (first) coverImageUrl = getBlobUrl(first);
  }
  return {
    id: place.id,
    name: place.name,
    coordinate: wgs,
    amapCoordinate: gcj,
    address: place.address,
    category: place.category,
    additionalCategories: place.additionalCategories,
    tags: place.tags,
    status: place.status,
    accessStatus: place.accessStatus,
    coverImageUrl,
    updatedAt: place.updatedAt,
  };
}

async function toPlaceDetail(place: StoredPlace): Promise<PlaceDetail> {
  const summary = await toPlaceSummary(place);
  const images = await resolvePlaceImages(place);
  return {
    ...summary,
    province: place.province,
    city: place.city,
    district: place.district,
    adcode: place.adcode,
    accessInfoDate: place.accessInfoDate,
    note: place.note,
    transportNote: place.transportNote,
    links: place.links,
    images,
    createdAt: place.createdAt,
  };
}

async function compressImageFile(
  file: File,
): Promise<{ blob: Blob; width: number; height: number }> {
  const bitmapUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new ApiClientError(422, 'INVALID_IMAGE', '无法读取所选图片文件'));
      el.src = bitmapUrl;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 800) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 600) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, width, height };
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob>((resolve) => {
      canvas.toBlob(
        (res) => resolve(res ?? file),
        'image/webp',
        0.84,
      );
    });
    return { blob, width, height };
  } finally {
    URL.revokeObjectURL(bitmapUrl);
  }
}

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function resolveRouteEndpoint(
  endpoint: RouteDraft['origin'],
  placeMap: Map<string, StoredPlace>,
): RouteLocation {
  if (endpoint.kind === 'pin') {
    const gcj = toAmapGcj02(endpoint.coordinate);
    return {
      endpoint,
      name: endpoint.name,
      amapCoordinate: gcj,
    };
  }
  const found = placeMap.get(endpoint.placeId);
  if (!found || found.deletedAt) {
    return {
      endpoint,
      name: '已删除地点',
      amapCoordinate: null,
    };
  }
  const gcj = toAmapGcj02({
    lng: found.wgsLng,
    lat: found.wgsLat,
    coordinateSystem: 'WGS84',
  });
  return {
    endpoint,
    name: found.name,
    amapCoordinate: gcj,
  };
}

function localExtractAndParseLink(text: string): LinkParseResult {
  const urlMatch = text.match(/https?:\/\/[^\s"'<>）)】]+/i);
  const url = urlMatch ? urlMatch[0].replace(/[.,;!?，。！？]+$/, '') : null;
  const cleaned = text
    .replace(/https?:\/\/[^\s"'<>）)】]+/gi, ' ')
    .replace(/复制打开小红书|小红书|抖音|大众点评|打开看看|点击链接/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const bracketTitle = cleaned.match(/[「【《]([^」】》]{2,40})[」】》]/)?.[1]?.trim() || null;
  const firstSentence = cleaned.split(/[。！？!\n|｜]/)[0]?.trim() || '';
  const title = bracketTitle || (firstSentence.length >= 2 ? firstSentence.slice(0, 42) : null);

  const hashTags = Array.from(text.matchAll(/#([^\s#]{1,16})/g)).map((m) => m[1]);
  let suggestedCategory: string | null = null;
  if (/废墟|废弃|烂尾|荒废/.test(text)) suggestedCategory = '废墟';
  else if (/厂|工业|矿|窑|电站|仓库/.test(text)) suggestedCategory = '工业遗址';
  else if (/公园|植物园|湿地/.test(text)) suggestedCategory = '公园';
  else if (/机位|拍照|摄影|日落|蓝调/.test(text)) suggestedCategory = '摄影点';
  else if (/博物|美术馆/.test(text)) suggestedCategory = '博物馆';
  else if (/展/.test(text)) suggestedCategory = '展览';
  else if (/咖啡|小店|书店/.test(text)) suggestedCategory = '店铺';
  else if (/建筑|老街|塔|桥/.test(text)) suggestedCategory = '建筑';

  return {
    url,
    title,
    suggestedName: title,
    suggestedAddress: null,
    suggestedCategory,
    suggestedTags: Array.from(new Set(hashTags)).slice(0, 6),
    suggestedNote: cleaned && cleaned !== title ? cleaned.slice(0, 300) : null,
    aiEnhanced: false,
  };
}

async function postGatewayJson<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const base = resolveGatewayBaseUrl();
  const url = `${base}${path}`;

  if (isNativeApp()) {
    const res = await CapacitorHttp.post({
      url,
      headers: { 'Content-Type': 'application/json' },
      data: body,
      connectTimeout: 8000,
      readTimeout: 10000,
    });
    const parsed =
      typeof res.data === 'string'
        ? (() => {
            try {
              return JSON.parse(res.data);
            } catch {
              return {};
            }
          })()
        : (res.data ?? {});
    if (res.status < 200 || res.status >= 300) {
      const errObj = (parsed as { error?: { code?: string; message?: string } })?.error;
      throw new ApiClientError(
        res.status,
        (errObj?.code as ApiClientError['code']) || 'UNKNOWN_ERROR',
        errObj?.message || `HTTP ${res.status}`,
      );
    }
    return parsed as T;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', '无法连接远程网关服务');
  }
  const ct = response.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await response.json() : {};
  if (!response.ok) {
    const errObj = (data as { error?: { code?: string; message?: string } })?.error;
    throw new ApiClientError(
      response.status,
      (errObj?.code as ApiClientError['code']) || 'UNKNOWN_ERROR',
      errObj?.message || `HTTP ${response.status}`,
    );
  }
  return data as T;
}

export function setCachedServerMapConfig(cfg: MapConfig | null): void {
  serverMapConfigCache = cfg;
}

export const localStore = {
  async listPlaces(query: PlaceQueryParams = {}): Promise<PlaceList> {
    await ensureLocalInitialized();
    const all = (await getAll<StoredPlace>('places')).filter((p) => !p.deletedAt);
    let colPlaceSet: Set<string> | null = null;
    if (query.collectionId) {
      const col = await getOne<StoredCollection>('collections', query.collectionId);
      colPlaceSet = new Set(col?.placeIds ?? []);
    }

    const q = query.q?.trim().toLowerCase() ?? '';
    const cutoffMs = query.updatedWithinDays
      ? Date.now() - query.updatedWithinDays * 86400 * 1000
      : null;
    const centerWgs = query.distanceCenter ? toWgs84(query.distanceCenter) : null;

    const filtered = all.filter((p) => {
      if (q) {
        const hay = [
          p.name,
          p.address,
          p.city,
          p.district,
          p.category,
          ...p.additionalCategories,
          ...p.tags,
          p.note,
          p.transportNote,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (query.status?.length && !query.status.includes(p.status)) return false;
      if (query.accessStatus?.length && !query.accessStatus.includes(p.accessStatus)) return false;
      if (query.category?.length) {
        const cats = [p.category, ...p.additionalCategories].filter(Boolean) as string[];
        if (!query.category.some((c) => cats.includes(c))) return false;
      }
      if (query.tag?.length && !query.tag.some((t) => p.tags.includes(t))) return false;
      if (query.city?.length && (!p.city || !query.city.includes(p.city))) return false;
      if (query.district?.length && (!p.district || !query.district.includes(p.district))) return false;
      if (colPlaceSet && !colPlaceSet.has(p.id)) return false;
      if (cutoffMs !== null && Date.parse(p.updatedAt) < cutoffMs) return false;
      if (query.radiusMeters && centerWgs) {
        const dist = haversineMeters(centerWgs, { lng: p.wgsLng, lat: p.wgsLat });
        if (dist > query.radiusMeters) return false;
      }
      return true;
    });

    filtered.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    const items = await Promise.all(filtered.map(toPlaceSummary));
    return { items };
  },

  async getPlaceFilters(): Promise<PlaceFilters> {
    await ensureLocalInitialized();
    const all = (await getAll<StoredPlace>('places')).filter((p) => !p.deletedAt);
    const categories = new Set<string>();
    const tags = new Set<string>();
    const areaMap = new Map<string, { city: string | null; district: string | null }>();

    for (const p of all) {
      if (p.category) categories.add(p.category);
      p.additionalCategories.forEach((c) => c && categories.add(c));
      p.tags.forEach((t) => t && tags.add(t));
      if (p.city || p.district) {
        const key = `${p.city || ''}|${p.district || ''}`;
        if (!areaMap.has(key)) {
          areaMap.set(key, { city: p.city, district: p.district });
        }
      }
    }

    return {
      categories: Array.from(categories).sort((a, b) => a.localeCompare(b, 'zh-CN')),
      tags: Array.from(tags).sort((a, b) => a.localeCompare(b, 'zh-CN')),
      areas: Array.from(areaMap.values()),
    };
  },

  async getPlace(placeId: string): Promise<PlaceDetail> {
    await ensureLocalInitialized();
    const found = await getOne<StoredPlace>('places', placeId);
    if (!found || found.deletedAt) {
      throw new ApiClientError(404, 'NOT_FOUND', '找不到对应地点');
    }
    return toPlaceDetail(found);
  },

  async createPlace(payload: PlaceCreatePayload): Promise<PlaceDetail> {
    await ensureLocalInitialized();
    const wgs = toWgs84(payload.coordinate);
    const now = new Date().toISOString();
    const record: StoredPlace = {
      id: generateUuid(),
      name: payload.name.trim(),
      wgsLng: wgs.lng,
      wgsLat: wgs.lat,
      address: payload.address?.trim() || null,
      province: payload.province?.trim() || null,
      city: payload.city?.trim() || null,
      district: payload.district?.trim() || null,
      adcode: payload.adcode?.trim() || null,
      category: payload.category?.trim() || null,
      additionalCategories: (payload.additionalCategories ?? []).filter(Boolean),
      tags: (payload.tags ?? []).filter(Boolean),
      status: payload.status ?? 'want_to_go',
      accessStatus: payload.accessStatus ?? 'unknown',
      accessInfoDate: payload.accessInfoDate?.trim() || null,
      note: payload.note?.trim() || null,
      transportNote: payload.transportNote?.trim() || null,
      links: payload.links ?? [],
      imageIds: [],
      deletedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    await putOne('places', record);
    return toPlaceDetail(record);
  },

  async updatePlace(placeId: string, payload: PlacePatchPayload): Promise<PlaceDetail> {
    await ensureLocalInitialized();
    const existing = await getOne<StoredPlace>('places', placeId);
    if (!existing || existing.deletedAt) {
      throw new ApiClientError(404, 'NOT_FOUND', '找不到对应地点');
    }
    const next: StoredPlace = { ...existing, updatedAt: new Date().toISOString() };
    if (payload.name !== undefined) next.name = payload.name.trim();
    if (payload.coordinate !== undefined) {
      const wgs = toWgs84(payload.coordinate);
      next.wgsLng = wgs.lng;
      next.wgsLat = wgs.lat;
    }
    if (payload.address !== undefined) next.address = payload.address?.trim() || null;
    if (payload.province !== undefined) next.province = payload.province?.trim() || null;
    if (payload.city !== undefined) next.city = payload.city?.trim() || null;
    if (payload.district !== undefined) next.district = payload.district?.trim() || null;
    if (payload.adcode !== undefined) next.adcode = payload.adcode?.trim() || null;
    if (payload.category !== undefined) next.category = payload.category?.trim() || null;
    if (payload.additionalCategories !== undefined) {
      next.additionalCategories = payload.additionalCategories.filter(Boolean);
    }
    if (payload.tags !== undefined) next.tags = payload.tags.filter(Boolean);
    if (payload.status !== undefined) next.status = payload.status;
    if (payload.accessStatus !== undefined) next.accessStatus = payload.accessStatus;
    if (payload.accessInfoDate !== undefined) {
      next.accessInfoDate = payload.accessInfoDate?.trim() || null;
    }
    if (payload.note !== undefined) next.note = payload.note?.trim() || null;
    if (payload.transportNote !== undefined) {
      next.transportNote = payload.transportNote?.trim() || null;
    }
    if (payload.links !== undefined) next.links = payload.links;

    await putOne('places', next);
    return toPlaceDetail(next);
  },

  async deletePlace(placeId: string): Promise<void> {
    await ensureLocalInitialized();
    const existing = await getOne<StoredPlace>('places', placeId);
    if (!existing) return;
    existing.deletedAt = new Date().toISOString();
    existing.updatedAt = existing.deletedAt;
    await putOne('places', existing);

    const state = await getSingletonState();
    if (state.basketIds.includes(placeId)) {
      state.basketIds = state.basketIds.filter((id) => id !== placeId);
      await saveSingletonState(state);
    }
  },

  async restorePlace(placeId: string): Promise<PlaceDetail> {
    await ensureLocalInitialized();
    const existing = await getOne<StoredPlace>('places', placeId);
    if (!existing) {
      throw new ApiClientError(404, 'NOT_FOUND', '找不到可恢复的地点');
    }
    existing.deletedAt = null;
    existing.updatedAt = new Date().toISOString();
    await putOne('places', existing);
    return toPlaceDetail(existing);
  },

  async getNearbyPlaces(
    placeId: string,
    options: { radiusMeters?: number; limit?: number } = {},
  ): Promise<NearbyPlaces> {
    await ensureLocalInitialized();
    const radius = options.radiusMeters ?? 5000;
    const limit = options.limit ?? 10;
    const anchor = await getOne<StoredPlace>('places', placeId);
    if (!anchor || anchor.deletedAt) return { items: [], radiusMeters: radius };

    const all = (await getAll<StoredPlace>('places')).filter(
      (p) => !p.deletedAt && p.id !== placeId,
    );
    const ranked = all
      .map((p) => ({
        place: p,
        distanceMeters: haversineMeters(
          { lng: anchor.wgsLng, lat: anchor.wgsLat },
          { lng: p.wgsLng, lat: p.wgsLat },
        ),
      }))
      .filter((entry) => entry.distanceMeters <= radius)
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, limit);

    const items: NearbyPlace[] = await Promise.all(
      ranked.map(async ({ place, distanceMeters }) => ({
        ...(await toPlaceSummary(place)),
        distanceMeters: Math.round(distanceMeters),
      })),
    );
    return { items, radiusMeters: radius };
  },

  async findDuplicates(
    coordinate: CoordinateInput,
    options: { radiusMeters?: number; limit?: number } = {},
  ): Promise<NearbyPlaces> {
    await ensureLocalInitialized();
    const radius = options.radiusMeters ?? 250;
    const limit = options.limit ?? 5;
    const wgs = toWgs84(coordinate);
    const all = (await getAll<StoredPlace>('places')).filter((p) => !p.deletedAt);
    const ranked = all
      .map((p) => ({
        place: p,
        distanceMeters: haversineMeters(wgs, { lng: p.wgsLng, lat: p.wgsLat }),
      }))
      .filter((entry) => entry.distanceMeters <= radius)
      .sort((a, b) => a.distanceMeters - b.distanceMeters)
      .slice(0, limit);

    const items: NearbyPlace[] = await Promise.all(
      ranked.map(async ({ place, distanceMeters }) => ({
        ...(await toPlaceSummary(place)),
        distanceMeters: Math.round(distanceMeters),
      })),
    );
    return { items, radiusMeters: radius };
  },

  async uploadPlaceImage(placeId: string, file: File): Promise<PlaceImage> {
    await ensureLocalInitialized();
    const place = await getOne<StoredPlace>('places', placeId);
    if (!place || place.deletedAt) {
      throw new ApiClientError(404, 'NOT_FOUND', '找不到对应地点');
    }
    if (place.imageIds.length >= MAX_IMAGES_PER_PLACE) {
      throw new ApiClientError(409, 'IMAGE_LIMIT_REACHED', '单个地点最多上传 5 张参考图');
    }

    const { blob, width, height } = await compressImageFile(file);
    const now = new Date().toISOString();
    const record: StoredImage = {
      id: generateUuid(),
      placeId,
      blob,
      width,
      height,
      byteSize: blob.size,
      createdAt: now,
    };
    await putOne('images', record);
    place.imageIds = [...place.imageIds, record.id];
    place.updatedAt = now;
    await putOne('places', place);

    return {
      id: record.id,
      url: getBlobUrl(record),
      mediaType: 'image/webp',
      width: record.width,
      height: record.height,
      byteSize: record.byteSize,
      createdAt: record.createdAt,
    };
  },

  async deletePlaceImage(placeId: string, imageId: string): Promise<void> {
    await ensureLocalInitialized();
    const place = await getOne<StoredPlace>('places', placeId);
    if (place) {
      place.imageIds = place.imageIds.filter((id) => id !== imageId);
      place.updatedAt = new Date().toISOString();
      await putOne('places', place);
    }
    revokeBlobUrl(imageId);
    await deleteOne('images', imageId);
  },

  async extractLink(text: string): Promise<LinkExtractResult> {
    const parsed = localExtractAndParseLink(text);
    return {
      link: parsed.url ? { url: parsed.url, title: parsed.title } : null,
      fallbackNote: parsed.url ? null : text.trim() || null,
    };
  },

  async parseLink(text: string): Promise<LinkParseResult> {
    try {
      const remote = await postGatewayJson<LinkParseResult>('/api/v1/links/parse', { text });
      return { ...remote, aiEnhanced: true };
    } catch {
      return localExtractAndParseLink(text);
    }
  },

  async submitFeedback(payload: FeedbackPayload): Promise<FeedbackResponse> {
    return postGatewayJson<FeedbackResponse>('/api/v1/feedback', {
      email: payload.email,
      message: payload.message,
      _trap: payload._trap ?? '',
    });
  },

  async getBasket(): Promise<Basket> {
    await ensureLocalInitialized();
    const state = await getSingletonState();
    const items: PlaceSummary[] = [];
    const validIds: string[] = [];
    for (const id of state.basketIds) {
      const place = await getOne<StoredPlace>('places', id);
      if (place && !place.deletedAt) {
        validIds.push(id);
        items.push(await toPlaceSummary(place));
      }
    }
    if (validIds.length !== state.basketIds.length) {
      state.basketIds = validIds;
      await saveSingletonState(state);
    }
    return { items, count: items.length };
  },

  async addToBasket(placeId: string): Promise<Basket> {
    await ensureLocalInitialized();
    const state = await getSingletonState();
    if (!state.basketIds.includes(placeId)) {
      state.basketIds = [...state.basketIds, placeId];
      await saveSingletonState(state);
    }
    return this.getBasket();
  },

  async removeFromBasket(placeId: string): Promise<Basket> {
    await ensureLocalInitialized();
    const state = await getSingletonState();
    state.basketIds = state.basketIds.filter((id) => id !== placeId);
    await saveSingletonState(state);
    return this.getBasket();
  },

  async listCollections(): Promise<PlaceCollection[]> {
    await ensureLocalInitialized();
    const list = await getAll<StoredCollection>('collections');
    list.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return list;
  },

  async saveCollection(body: CollectionDraft, id?: string): Promise<PlaceCollection> {
    await ensureLocalInitialized();
    const record: StoredCollection = {
      id: id || generateUuid(),
      name: body.name.trim(),
      placeIds: Array.from(new Set(body.placeIds)),
      updatedAt: new Date().toISOString(),
    };
    await putOne('collections', record);
    return record;
  },

  async deleteCollection(id: string): Promise<void> {
    await ensureLocalInitialized();
    await deleteOne('collections', id);
  },

  async listDeparturePoints(): Promise<DeparturePoint[]> {
    await ensureLocalInitialized();
    const list = await getAll<StoredDeparture>('departures');
    list.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return list.map((d) => ({
      id: d.id,
      name: d.name,
      coordinate: { lng: d.wgsLng, lat: d.wgsLat, coordinateSystem: 'WGS84' },
      updatedAt: d.updatedAt,
    }));
  },

  async saveDeparturePoint(body: DepartureDraft, id?: string): Promise<DeparturePoint> {
    await ensureLocalInitialized();
    const wgs = toWgs84(body.coordinate);
    const record: StoredDeparture = {
      id: id || generateUuid(),
      name: body.name.trim(),
      wgsLng: wgs.lng,
      wgsLat: wgs.lat,
      updatedAt: new Date().toISOString(),
    };
    await putOne('departures', record);
    return {
      id: record.id,
      name: record.name,
      coordinate: wgs,
      updatedAt: record.updatedAt,
    };
  },

  async deleteDeparturePoint(id: string): Promise<void> {
    await ensureLocalInitialized();
    await deleteOne('departures', id);
  },

  async listSavedRoutes(): Promise<SavedRoute[]> {
    await ensureLocalInitialized();
    const list = await getAll<StoredRoute>('routes');
    list.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
    return list;
  },

  async getSavedRoute(id: string): Promise<RouteDetail> {
    await ensureLocalInitialized();
    const found = await getOne<StoredRoute>('routes', id);
    if (!found) throw new ApiClientError(404, 'NOT_FOUND', '找不到保存的路线');
    const allPlaces = await getAll<StoredPlace>('places');
    const placeMap = new Map(allPlaces.map((p) => [p.id, p]));
    const origin = resolveRouteEndpoint(found.draft.origin, placeMap);
    const stops = found.draft.stopIds.map((pid) =>
      resolveRouteEndpoint({ kind: 'place', placeId: pid }, placeMap),
    );
    const destination =
      found.draft.endKind === 'custom' && found.draft.destination
        ? resolveRouteEndpoint(found.draft.destination, placeMap)
        : found.draft.endKind === 'return_to_origin'
          ? origin
          : null;
    return {
      ...found,
      origin,
      stops,
      destination,
    };
  },

  async saveRoute(body: RouteWrite, id?: string): Promise<RouteDetail> {
    await ensureLocalInitialized();
    const existing = id ? await getOne<StoredRoute>('routes', id) : undefined;
    const now = new Date().toISOString();
    const record: StoredRoute = {
      id: id || generateUuid(),
      name: body.name.trim(),
      draft: body.draft,
      completedStopIds: existing?.completedStopIds ?? [],
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    await putOne('routes', record);
    return this.getSavedRoute(record.id);
  },

  async deleteSavedRoute(id: string): Promise<void> {
    await ensureLocalInitialized();
    await deleteOne('routes', id);
  },

  async setRouteProgress(id: string, placeId: string, completed: boolean): Promise<RouteDetail> {
    await ensureLocalInitialized();
    const existing = await getOne<StoredRoute>('routes', id);
    if (!existing) throw new ApiClientError(404, 'NOT_FOUND', '找不到保存的路线');
    const set = new Set(existing.completedStopIds);
    if (completed) set.add(placeId);
    else set.delete(placeId);
    existing.completedStopIds = Array.from(set);
    existing.updatedAt = new Date().toISOString();
    await putOne('routes', existing);
    return this.getSavedRoute(id);
  },

  async planRoute(body: RouteDraft, signal?: AbortSignal): Promise<RoutePlan> {
    await ensureLocalInitialized();
    const allPlaces = await getAll<StoredPlace>('places');
    const placeMap = new Map(allPlaces.map((p) => [p.id, p]));
    const origin = resolveRouteEndpoint(body.origin, placeMap);
    const omittedStopIds: string[] = [];
    const validStops: RouteLocation[] = [];

    for (const pid of body.stopIds) {
      const loc = resolveRouteEndpoint({ kind: 'place', placeId: pid }, placeMap);
      if (loc.amapCoordinate) {
        validStops.push(loc);
      } else {
        omittedStopIds.push(pid);
      }
    }

    const sequence: RouteLocation[] = [origin, ...validStops];
    if (body.endKind === 'return_to_origin') {
      sequence.push(origin);
    } else if (body.endKind === 'custom' && body.destination) {
      sequence.push(resolveRouteEndpoint(body.destination, placeMap));
    }

    const cityHint =
      validStops
        .map((s) => (s.endpoint.kind === 'place' ? placeMap.get(s.endpoint.placeId)?.city : null))
        .find(Boolean) ?? '重庆';
    const estimateLeg = createRouteLegEstimator(
      body.mode, cityHint, serverMapConfigCache?.sdk ?? null, signal,
    );

    const legs: RouteLeg[] = [];
    for (let i = 0; i < sequence.length - 1; i += 1) {
      const from = sequence[i];
      const to = sequence[i + 1];
      if (!from.amapCoordinate || !to.amapCoordinate) {
        legs.push({
          origin: from,
          destination: to,
          waypoints: [],
          estimate: null,
          issue: { code: 'ROUTE_POINT_UNAVAILABLE', message: '起终点缺少有效坐标' },
        });
        continue;
      }
      const estimate = await estimateLeg(from.amapCoordinate, to.amapCoordinate);
      legs.push({
        origin: from,
        destination: to,
        waypoints: [],
        estimate,
        issue: null,
      });
    }

    return { legs, omittedStopIds };
  },

  async planRouteLeg(body: RouteLegRequest, signal?: AbortSignal): Promise<RouteLeg> {
    await ensureLocalInitialized();
    const allPlaces = await getAll<StoredPlace>('places');
    const placeMap = new Map(allPlaces.map((p) => [p.id, p]));
    const origin = resolveRouteEndpoint(body.origin, placeMap);
    const destination = resolveRouteEndpoint(body.destination, placeMap);
    const waypoints = (body.waypoints ?? []).map((ep) => resolveRouteEndpoint(ep, placeMap));

    if (!origin.amapCoordinate || !destination.amapCoordinate) {
      return {
        origin,
        destination,
        waypoints,
        estimate: null,
        issue: { code: 'ROUTE_POINT_UNAVAILABLE', message: '起终点缺少有效坐标' },
      };
    }

    const cityHint =
      (destination.endpoint.kind === 'place'
        ? placeMap.get(destination.endpoint.placeId)?.city
        : null) ?? '重庆';

    const estimateLeg = createRouteLegEstimator(
      body.mode, cityHint, serverMapConfigCache?.sdk ?? null, signal,
    );
    const estimate = await estimateLeg(origin.amapCoordinate, destination.amapCoordinate);
    return {
      origin,
      destination,
      waypoints,
      estimate,
      issue: null,
    };
  },

  async getMapConfig(): Promise<MapConfig> {
    const localCfg = loadLocalAmapConfig();
    if (localCfg.preferredEngine !== 'open' && hasLocalAmapJsKey(localCfg)) {
      return {
        mode: 'live',
        baseMap: { id: 'amap-vector', name: '高德标准地图', kind: 'vector', coordinateSystem: 'GCJ02' },
        satelliteLayers: [
          { id: 'amap-satellite', name: '高德卫星影像', kind: 'satellite', coordinateSystem: 'GCJ02' },
        ],
        sdk: {
          version: '2.0',
          key: localCfg.webJsKey,
          securityProxyPath: '/_AMapService',
        },
        placeSearchAvailable: hasLocalAmapWebServiceKey(localCfg),
        reverseGeocodeAvailable: hasLocalAmapWebServiceKey(localCfg),
        duplicateRadiusMeters: 250,
      };
    }

    if (localCfg.preferredEngine !== 'open' && !isNativeApp() && serverMapConfigCache?.sdk) {
      return serverMapConfigCache;
    }

    return {
      mode: 'live',
      baseMap: { id: 'open-carto', name: '开源免费底图（WGS84）', kind: 'vector', coordinateSystem: 'WGS84' },
      satelliteLayers: [
        { id: 'open-esri-sat', name: 'Esri 免费卫星影像', kind: 'satellite', coordinateSystem: 'WGS84' },
      ],
      sdk: null,
      placeSearchAvailable: hasLocalAmapWebServiceKey(localCfg),
      reverseGeocodeAvailable: hasLocalAmapWebServiceKey(localCfg),
      duplicateRadiusMeters: 250,
    };
  },

  async searchPoi(
    params: { q: string; region?: string; page?: number; pageSize?: number },
    signal?: AbortSignal,
  ): Promise<PoiPage> {
    return searchPoiDirect(params, signal);
  },

  async reverseGeocode(coordinate: CoordinateInput, signal?: AbortSignal): Promise<ReverseGeocode> {
    return reverseGeocodeDirect(coordinate, signal);
  },

  async exportGeoJson(): Promise<Blob> {
    await ensureLocalInitialized();
    const all = (await getAll<StoredPlace>('places')).filter((p) => !p.deletedAt);
    const fc = {
      type: 'FeatureCollection',
      features: all.map((p) => ({
        type: 'Feature',
        id: p.id,
        geometry: {
          type: 'Point',
          coordinates: [p.wgsLng, p.wgsLat],
        },
        properties: {
          name: p.name,
          address: p.address,
          province: p.province,
          city: p.city,
          district: p.district,
          adcode: p.adcode,
          category: p.category,
          additionalCategories: p.additionalCategories,
          tags: p.tags,
          status: p.status,
          accessStatus: p.accessStatus,
          accessInfoDate: p.accessInfoDate,
          note: p.note,
          transportNote: p.transportNote,
          links: p.links,
        },
      })),
    };
    return new Blob([JSON.stringify(fc, null, 2)], { type: 'application/geo+json;charset=utf-8' });
  },

  async importGeoJson(body: unknown): Promise<GeoJsonImportResult> {
    await ensureLocalInitialized();
    const doc = body as { type?: string; features?: Array<Record<string, unknown>> };
    if (!doc || doc.type !== 'FeatureCollection' || !Array.isArray(doc.features)) {
      throw new ApiClientError(422, 'VALIDATION_ERROR', '需要有效的 GeoJSON FeatureCollection');
    }
    const existing = (await getAll<StoredPlace>('places')).filter((p) => !p.deletedAt);
    let created = 0;
    let skipped = 0;

    for (const feat of doc.features) {
      const geom = feat?.geometry as { type?: string; coordinates?: unknown[] } | undefined;
      if (geom?.type !== 'Point' || !Array.isArray(geom.coordinates) || geom.coordinates.length < 2) {
        skipped += 1;
        continue;
      }
      const lng = Number(geom.coordinates[0]);
      const lat = Number(geom.coordinates[1]);
      if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
        skipped += 1;
        continue;
      }
      const props = (feat.properties ?? {}) as Record<string, unknown>;
      const name = typeof props.name === 'string' && props.name.trim() ? props.name.trim() : '导入地点';
      const dup = existing.some(
        (p) =>
          p.name === name &&
          haversineMeters({ lng: p.wgsLng, lat: p.wgsLat }, { lng, lat }) < 40,
      );
      if (dup) {
        skipped += 1;
        continue;
      }

      const now = new Date().toISOString();
      const record: StoredPlace = {
        id: generateUuid(),
        name,
        wgsLng: lng,
        wgsLat: lat,
        address: typeof props.address === 'string' ? props.address : null,
        province: typeof props.province === 'string' ? props.province : null,
        city: typeof props.city === 'string' ? props.city : null,
        district: typeof props.district === 'string' ? props.district : null,
        adcode: typeof props.adcode === 'string' ? props.adcode : null,
        category: typeof props.category === 'string' ? props.category : null,
        additionalCategories: Array.isArray(props.additionalCategories)
          ? props.additionalCategories.filter((x): x is string => typeof x === 'string')
          : [],
        tags: Array.isArray(props.tags)
          ? props.tags.filter((x): x is string => typeof x === 'string')
          : [],
        status:
          props.status === 'visited' || props.status === 'on_hold' ? props.status : 'want_to_go',
        accessStatus:
          props.accessStatus === 'allowed' || props.accessStatus === 'blocked'
            ? props.accessStatus
            : 'unknown',
        accessInfoDate: typeof props.accessInfoDate === 'string' ? props.accessInfoDate : null,
        note: typeof props.note === 'string' ? props.note : null,
        transportNote: typeof props.transportNote === 'string' ? props.transportNote : null,
        links: Array.isArray(props.links) ? (props.links as LinkItem[]) : [],
        imageIds: [],
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await putOne('places', record);
      existing.push(record);
      created += 1;
    }

    return { created, skipped };
  },

  async exportBackupBlob(): Promise<Blob> {
    await ensureLocalInitialized();
    const [places, images, collections, departures, routes, state] = await Promise.all([
      getAll<StoredPlace>('places'),
      getAll<StoredImage>('images'),
      getAll<StoredCollection>('collections'),
      getAll<StoredDeparture>('departures'),
      getAll<StoredRoute>('routes'),
      getSingletonState(),
    ]);

    const zip = new JSZip();
    const createdAt = new Date().toISOString();
    const imageMeta = images.map((img) => ({
      id: img.id,
      placeId: img.placeId,
      width: img.width,
      height: img.height,
      byteSize: img.byteSize,
      mediaType: img.blob.type || 'image/webp',
      createdAt: img.createdAt,
      fileName: `images/${img.id}.bin`,
    }));

    zip.file(
      'manifest.json',
      JSON.stringify(
        {
          format: 'urbex-local-backup-v1',
          createdAt,
          counts: {
            places: places.filter((p) => !p.deletedAt).length,
            images: images.length,
            basketItems: state.basketIds.length,
            savedRoutes: routes.length,
            collections: collections.length,
            departurePoints: departures.length,
          },
        },
        null,
        2,
      ),
    );
    zip.file(
      'data.json',
      JSON.stringify(
        {
          places,
          imageMeta,
          basketIds: state.basketIds,
          collections,
          departures,
          routes,
        },
        null,
        2,
      ),
    );
    for (const img of images) {
      zip.file(`images/${img.id}.bin`, img.blob);
    }

    return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  },

  async validateBackup(file: File): Promise<BackupSummary> {
    const buffer = await file.arrayBuffer();
    const hash = await sha256Hex(buffer);
    let zip: JSZip;
    try {
      zip = await JSZip.loadAsync(buffer);
    } catch {
      throw new ApiClientError(422, 'INVALID_BACKUP', '不是有效的 ZIP 备份文件');
    }
    const manifestEntry = zip.file('manifest.json');
    const dataEntry = zip.file('data.json');
    if (!manifestEntry || !dataEntry) {
      throw new ApiClientError(422, 'INVALID_BACKUP', '备份包缺少 manifest.json 或 data.json');
    }
    const manifest = JSON.parse(await manifestEntry.async('text')) as {
      format?: string;
      createdAt?: string;
    };
    if (manifest.format !== 'urbex-local-backup-v1') {
      throw new ApiClientError(422, 'BACKUP_VERSION_UNSUPPORTED', '不支持的备份包格式版本');
    }
    const data = JSON.parse(await dataEntry.async('text')) as {
      places?: StoredPlace[];
      imageMeta?: Array<unknown>;
      basketIds?: string[];
      collections?: StoredCollection[];
      departures?: StoredDeparture[];
      routes?: StoredRoute[];
    };

    return {
      formatVersion: 3,
      createdAt: manifest.createdAt || new Date().toISOString(),
      sha256: hash,
      places: (data.places ?? []).filter((p) => !p.deletedAt).length,
      images: (data.imageMeta ?? []).length,
      basketItems: (data.basketIds ?? []).length,
      savedRoutes: (data.routes ?? []).length,
      collections: (data.collections ?? []).length,
      departurePoints: (data.departures ?? []).length,
    };
  },

  async restoreBackup(file: File, expectedSha256: string): Promise<BackupSummary> {
    const summary = await this.validateBackup(file);
    if (summary.sha256 !== expectedSha256) {
      throw new ApiClientError(409, 'BACKUP_MISMATCH', '备份文件已变化，请重新校验');
    }
    const buffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const data = JSON.parse(await zip.file('data.json')!.async('text')) as {
      places: StoredPlace[];
      imageMeta: Array<{
        id: string;
        placeId: string;
        width: number;
        height: number;
        byteSize: number;
        mediaType?: string;
        createdAt: string;
        fileName: string;
      }>;
      basketIds: string[];
      collections: StoredCollection[];
      departures: StoredDeparture[];
      routes: StoredRoute[];
    };

    await clearAllLocalData();

    for (const meta of data.imageMeta ?? []) {
      const binEntry = zip.file(meta.fileName);
      if (!binEntry) continue;
      const arrBuf = await binEntry.async('arraybuffer');
      const blob = new Blob([arrBuf], { type: meta.mediaType || 'image/webp' });
      await putOne<StoredImage>('images', {
        id: meta.id,
        placeId: meta.placeId,
        blob,
        width: meta.width,
        height: meta.height,
        byteSize: blob.size,
        createdAt: meta.createdAt,
      });
    }
    for (const p of data.places ?? []) await putOne('places', p);
    for (const c of data.collections ?? []) await putOne('collections', c);
    for (const d of data.departures ?? []) await putOne('departures', d);
    for (const r of data.routes ?? []) await putOne('routes', r);
    await saveSingletonState({
      key: 'singleton',
      basketIds: data.basketIds ?? [],
      seeded: true,
    });

    return summary;
  },
};
