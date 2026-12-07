import type { components } from '../../../contracts/api';

export type AccessStatus = components['schemas']['AccessStatus'];
export type PlaceStatus = components['schemas']['PlaceStatus'];
export type AmapSdk = components['schemas']['AmapSdk'];
export type BackupSummary = components['schemas']['BackupSummary'];
export type Basket = components['schemas']['Basket'];
export type CoordinateInput = components['schemas']['CoordinateInput'];
export type ErrorCode = components['schemas']['ErrorCode'];
export type ErrorDetail = components['schemas']['ErrorDetail'];
export type ErrorField = components['schemas']['ErrorField'];
export type ErrorResponse = components['schemas']['ErrorResponse'];
export type Gcj02 = components['schemas']['Gcj02'];
export type Wgs84 = components['schemas']['Wgs84'];
export type LinkItem = components['schemas']['Link'];
export type LinkExtractResult = components['schemas']['LinkExtractResult'];
export type MapConfig = components['schemas']['MapConfig'];
export type MapLayer = components['schemas']['MapLayer'];
export type NearbyPlace = components['schemas']['NearbyPlace'];
export type NearbyPlaces = components['schemas']['NearbyPlaces'];
export type PlaceDetail = components['schemas']['PlaceDetail'];
export type PlaceFilters = components['schemas']['PlaceFilters'];
export type PlaceImage = components['schemas']['PlaceImage'];
export type PlaceList = components['schemas']['PlaceList'];
export type PlaceSummary = components['schemas']['PlaceSummary'];
export type Poi = components['schemas']['Poi'];
export type PoiPage = components['schemas']['PoiPage'];
export type ReverseGeocode = components['schemas']['ReverseGeocode'];
export type Session = components['schemas']['Session'];

/**
 * Contract note: backend accepts minimal { name, coordinate } on POST /places
 * and sparse partial payloads on PATCH /places/{id}.
 * We widen status/accessStatus to optional here so callers follow runtime rules
 * while keeping exact field names and value types from contracts/api.d.ts.
 */
export type PlaceCreatePayload = Omit<
  components['schemas']['PlaceCreate'],
  'status' | 'accessStatus'
> & {
  status?: PlaceStatus;
  accessStatus?: AccessStatus;
};

export type PlacePatchPayload = Omit<
  components['schemas']['PlacePatch'],
  'status' | 'accessStatus'
> & {
  status?: PlaceStatus;
  accessStatus?: AccessStatus;
};

export interface PlaceQueryParams {
  q?: string;
  status?: PlaceStatus[];
  category?: string[];
  tag?: string[];
  accessStatus?: AccessStatus[];
}

export const PLACE_STATUS_LABELS: Record<PlaceStatus, string> = {
  want_to_go: '想去',
  visited: '去过',
  on_hold: '暂时不去',
};

export const ACCESS_STATUS_LABELS: Record<AccessStatus, string> = {
  allowed: '能',
  blocked: '不能',
  unknown: '不确定',
};

export const ACCESS_STATUS_DETAIL_LABELS: Record<AccessStatus, string> = {
  allowed: '能进入',
  blocked: '不能进入',
  unknown: '不确定能否进入',
};

export const DEFAULT_CATEGORIES = [
  '废墟',
  '工业遗址',
  '建筑',
  '自然景观',
  '城市景观',
  '公园',
  '博物馆',
  '展览',
  '店铺',
  '摄影点',
  '其他',
] as const;

export const PLACE_STATUS_ORDER: PlaceStatus[] = ['want_to_go', 'visited', 'on_hold'];
export const ACCESS_STATUS_ORDER: AccessStatus[] = ['allowed', 'blocked', 'unknown'];
