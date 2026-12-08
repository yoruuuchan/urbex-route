import type {
  BackupSummary,
  Basket,
  CoordinateInput,
  CollectionDraft,
  DepartureDraft,
  DeparturePoint,
  ErrorCode,
  ErrorField,
  ErrorResponse,
  FeedbackPayload,
  FeedbackResponse,
  GeoJsonImportResult,
  LinkExtractResult,
  LinkParseResult,
  MapConfig,
  NearbyPlaces,
  PlaceCreatePayload,
  PlaceCollection,
  PlaceDetail,
  PlaceFilters,
  PlaceImage,
  PlaceList,
  PlacePatchPayload,
  PlaceQueryParams,
  PoiPage,
  ReverseGeocode,
  RouteDetail,
  RouteDraft,
  RouteLeg,
  RouteLegRequest,
  RoutePlan,
  RouteWrite,
  SavedRoute,
  Session,
} from './types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: ErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR';
  readonly fields: ErrorField[];
  readonly retryAfterSeconds: number | null;

  constructor(
    status: number,
    code: ErrorCode | 'NETWORK_ERROR' | 'UNKNOWN_ERROR',
    message: string,
    fields: ErrorField[] = [],
    retryAfterSeconds: number | null = null,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

type UnauthorizedListener = () => void;
let onUnauthorized: UnauthorizedListener | null = null;

export function setUnauthorizedListener(listener: UnauthorizedListener | null): void {
  onUnauthorized = listener;
}

const FRIENDLY_ERROR_MESSAGES: Partial<Record<ErrorCode, string>> = {
  UNAUTHENTICATED: '登录已过期，请重新输入站点密码',
  INVALID_PASSWORD: '密码不正确，请重试',
  LOGIN_RATE_LIMITED: '尝试次数过多，请稍后再试',
  ORIGIN_FORBIDDEN: '请求来源不被允许，请从同源地址访问',
  NOT_FOUND: '找不到对应记录，可能已被删除',
  IMAGE_LIMIT_REACHED: '单个地点最多上传 5 张参考图',
  INVALID_IMAGE: '图片格式不受支持或文件已损坏',
  PAYLOAD_TOO_LARGE: '上传文件超出大小上限',
  INVALID_BACKUP: '备份包无效或结构损坏，当前数据未被修改',
  BACKUP_VERSION_UNSUPPORTED: '备份格式版本不受支持',
  BACKUP_MISMATCH: '所选备份文件与校验时不一致，请重新校验',
  MAP_NOT_CONFIGURED: '服务端未配置该高德服务密钥',
  MAP_UPSTREAM_ERROR: '高德服务暂时返回异常，请稍后重试',
  MAP_QUOTA_EXCEEDED: '高德接口已达配额或频率限制',
  MAP_UPSTREAM_TIMEOUT: '高德服务响应超时，请稍后重试',
  ROUTE_NO_RESULT: '高德暂未算出可用路线',
  ROUTE_POINT_UNAVAILABLE: '起终点不可用，请检查地点或所在城市',
  VALIDATION_ERROR: '部分字段格式不符合要求，请检查后重试',
};

export function getFriendlyErrorMessage(err: unknown, fallback = '操作失败，请稍后重试'): string {
  if (err instanceof ApiClientError) {
    if (err.code === 'LOGIN_RATE_LIMITED' && err.retryAfterSeconds) {
      return `尝试次数过多，请 ${err.retryAfterSeconds} 秒后再试`;
    }
    if (err.code === 'NETWORK_ERROR') {
      return '无法连接后端服务，请确认服务正在运行';
    }
    if (err.fields.length > 0 && err.code === 'VALIDATION_ERROR') {
      const detail = err.fields[0]?.message;
      return detail ? `${FRIENDLY_ERROR_MESSAGES.VALIDATION_ERROR}（${detail}）` : err.message;
    }
    return FRIENDLY_ERROR_MESSAGES[err.code as ErrorCode] || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
}

export function getRouteIssueMessage(code: ErrorCode): string {
  return FRIENDLY_ERROR_MESSAGES[code] ?? '暂时没有算出路线';
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  formData?: FormData;
  signal?: AbortSignal;
  suppressUnauthorized?: boolean;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, formData, signal, suppressUnauthorized = false } = options;
  const headers: Record<string, string> = {};
  let requestBody: BodyInit | undefined;

  if (formData) {
    requestBody = formData;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    requestBody = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: requestBody,
      credentials: 'same-origin',
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiClientError(0, 'NETWORK_ERROR', 'Network request failed');
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const contentType = response.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');

  if (!response.ok) {
    let code: ErrorCode | 'UNKNOWN_ERROR' = 'UNKNOWN_ERROR';
    let message = `HTTP ${response.status}`;
    let fields: ErrorField[] = [];
    if (isJson) {
      try {
        const data = (await response.json()) as Partial<ErrorResponse>;
        if (data.error) {
          code = data.error.code;
          message = data.error.message;
          fields = data.error.fields ?? [];
        }
      } catch {
        // ignore JSON parse failure on error body
      }
    }
    const retryHeader = response.headers.get('Retry-After');
    const retryAfter = retryHeader && /^\d+$/.test(retryHeader) ? Number(retryHeader) : null;

    if (response.status === 401 && code === 'UNAUTHENTICATED' && !suppressUnauthorized) {
      onUnauthorized?.();
    }
    throw new ApiClientError(response.status, code, message, fields, retryAfter);
  }

  if (!isJson) {
    return (await response.blob()) as T;
  }
  return (await response.json()) as T;
}

function toQueryString(entries: Array<[string, string | number | undefined | null]>): string {
  const params = new URLSearchParams();
  for (const [key, value] of entries) {
    if (value !== undefined && value !== null && value !== '') {
      params.append(key, String(value));
    }
  }
  const qs = params.toString();
  return qs ? `?${qs}` : '';
}

export const api = {
  // System & Auth
  health: () => request<{ status: 'ok' }>('/api/v1/health'),

  getSession: () =>
    request<Session>('/api/v1/auth/session', {
      suppressUnauthorized: true,
    }),

  login: (password: string) =>
    request<Session>('/api/v1/auth/login', {
      method: 'POST',
      body: { password },
      suppressUnauthorized: true,
    }),

  logout: () =>
    request<void>('/api/v1/auth/logout', {
      method: 'POST',
      suppressUnauthorized: true,
    }),

  // Places
  listPlaces: (query: PlaceQueryParams = {}, signal?: AbortSignal) => {
    const entries: Array<[string, string]> = [];
    if (query.q && query.q.trim()) entries.push(['q', query.q.trim()]);
    query.status?.forEach((v) => entries.push(['status', v]));
    query.category?.forEach((v) => entries.push(['category', v]));
    query.tag?.forEach((v) => entries.push(['tag', v]));
    query.accessStatus?.forEach((v) => entries.push(['accessStatus', v]));
    query.city?.forEach((v) => entries.push(['city', v]));
    query.district?.forEach((v) => entries.push(['district', v]));
    if (query.collectionId) entries.push(['collectionId', query.collectionId]);
    if (query.updatedWithinDays) entries.push(['updatedWithinDays', String(query.updatedWithinDays)]);
    if (query.radiusMeters && query.distanceCenter) {
      entries.push(
        ['radiusMeters', String(query.radiusMeters)],
        ['centerLng', String(query.distanceCenter.lng)],
        ['centerLat', String(query.distanceCenter.lat)],
        ['centerCoordinateSystem', query.distanceCenter.coordinateSystem],
      );
    }
    return request<PlaceList>(`/api/v1/places${toQueryString(entries)}`, { signal });
  },

  getPlaceFilters: () => request<PlaceFilters>('/api/v1/places/filters'),

  getPlace: (placeId: string, signal?: AbortSignal) =>
    request<PlaceDetail>(`/api/v1/places/${placeId}`, { signal }),

  createPlace: (payload: PlaceCreatePayload) =>
    request<PlaceDetail>('/api/v1/places', {
      method: 'POST',
      body: payload,
    }),

  updatePlace: (placeId: string, payload: PlacePatchPayload) =>
    request<PlaceDetail>(`/api/v1/places/${placeId}`, {
      method: 'PATCH',
      body: payload,
    }),

  deletePlace: (placeId: string) =>
    request<void>(`/api/v1/places/${placeId}`, {
      method: 'DELETE',
    }),

  restorePlace: (placeId: string) =>
    request<PlaceDetail>(`/api/v1/places/${placeId}/restore`, {
      method: 'POST',
    }),

  getNearbyPlaces: (
    placeId: string,
    options: { radiusMeters?: number; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const qs = toQueryString([
      ['radiusMeters', options.radiusMeters],
      ['limit', options.limit],
    ]);
    return request<NearbyPlaces>(`/api/v1/places/${placeId}/nearby${qs}`, { signal });
  },

  findDuplicates: (
    coordinate: CoordinateInput,
    options: { radiusMeters?: number; limit?: number } = {},
    signal?: AbortSignal,
  ) => {
    const qs = toQueryString([
      ['lng', coordinate.lng],
      ['lat', coordinate.lat],
      ['coordinateSystem', coordinate.coordinateSystem],
      ['radiusMeters', options.radiusMeters],
      ['limit', options.limit],
    ]);
    return request<NearbyPlaces>(`/api/v1/places/duplicates${qs}`, { signal });
  },

  // Images
  uploadPlaceImage: (placeId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<PlaceImage>(`/api/v1/places/${placeId}/images`, {
      method: 'POST',
      formData,
    });
  },

  deletePlaceImage: (placeId: string, imageId: string) =>
    request<void>(`/api/v1/places/${placeId}/images/${imageId}`, {
      method: 'DELETE',
    }),

  // Links
  extractLink: (text: string) =>
    request<LinkExtractResult>('/api/v1/links/extract', {
      method: 'POST',
      body: { text },
    }),

  parseLink: async (text: string): Promise<LinkParseResult> => {
    try {
      const parsed = await request<LinkParseResult>('/api/v1/links/parse', {
        method: 'POST',
        body: { text },
      });
      return { ...parsed, aiEnhanced: true };
    } catch (error) {
      if (error instanceof ApiClientError && (error.status === 404 || error.status === 405)) {
        const extracted = await request<LinkExtractResult>('/api/v1/links/extract', {
          method: 'POST',
          body: { text },
        });
        return {
          url: extracted.link?.url ?? null,
          title: extracted.link?.title ?? null,
          suggestedName: extracted.link?.title ?? null,
          suggestedAddress: null,
          suggestedCategory: null,
          suggestedTags: [],
          suggestedNote: extracted.fallbackNote ?? null,
          aiEnhanced: false,
        };
      }
      throw error;
    }
  },

  // Feedback (anti-abuse email reporting, mirrors yoruuuchan/is-ai-down)
  submitFeedback: (payload: FeedbackPayload) =>
    request<FeedbackResponse>('/api/v1/feedback', {
      method: 'POST',
      body: {
        email: payload.email,
        message: payload.message,
        _trap: payload._trap ?? '',
      },
    }),

  // Basket
  getBasket: () => request<Basket>('/api/v1/basket'),

  addToBasket: (placeId: string) =>
    request<Basket>(`/api/v1/basket/${placeId}`, {
      method: 'PUT',
    }),

  removeFromBasket: (placeId: string) =>
    request<Basket>(`/api/v1/basket/${placeId}`, {
      method: 'DELETE',
    }),

  listCollections: (signal?: AbortSignal) => request<PlaceCollection[]>('/api/v1/collections', { signal }),

  saveCollection: (body: CollectionDraft, id?: string) =>
    request<PlaceCollection>(id ? `/api/v1/collections/${id}` : '/api/v1/collections', {
      method: id ? 'PUT' : 'POST', body,
    }),

  deleteCollection: (id: string) =>
    request<void>(`/api/v1/collections/${id}`, { method: 'DELETE' }),

  listDeparturePoints: (signal?: AbortSignal) =>
    request<DeparturePoint[]>('/api/v1/departure-points', { signal }),

  saveDeparturePoint: (body: DepartureDraft, id?: string) =>
    request<DeparturePoint>(id ? `/api/v1/departure-points/${id}` : '/api/v1/departure-points', {
      method: id ? 'PUT' : 'POST', body,
    }),

  deleteDeparturePoint: (id: string) =>
    request<void>(`/api/v1/departure-points/${id}`, { method: 'DELETE' }),

  exportGeoJson: () => request<Blob>('/api/v1/geojson'),

  importGeoJson: (body: unknown) =>
    request<GeoJsonImportResult>('/api/v1/geojson', { method: 'POST', body }),

  // Routes
  listSavedRoutes: (signal?: AbortSignal) => request<SavedRoute[]>('/api/v1/routes', { signal }),

  getSavedRoute: (id: string, signal?: AbortSignal) =>
    request<RouteDetail>(`/api/v1/routes/${id}`, { signal }),

  saveRoute: (body: RouteWrite, id?: string) =>
    request<RouteDetail>(id ? `/api/v1/routes/${id}` : '/api/v1/routes', {
      method: id ? 'PUT' : 'POST',
      body,
    }),

  deleteSavedRoute: (id: string) =>
    request<void>(`/api/v1/routes/${id}`, { method: 'DELETE' }),

  setRouteProgress: (id: string, placeId: string, completed: boolean) =>
    request<RouteDetail>(`/api/v1/routes/${id}/stops/${placeId}`, {
      method: 'PATCH',
      body: { completed },
    }),

  planRoute: (body: RouteDraft, signal?: AbortSignal) =>
    request<RoutePlan>('/api/v1/routes/plan', { method: 'POST', body, signal }),

  planRouteLeg: (body: RouteLegRequest, signal?: AbortSignal) =>
    request<RouteLeg>('/api/v1/routes/plan/leg', { method: 'POST', body, signal }),

  // Map
  getMapConfig: () => request<MapConfig>('/api/v1/map/config'),

  searchPoi: (
    params: { q: string; region?: string; page?: number; pageSize?: number },
    signal?: AbortSignal,
  ) => {
    const qs = toQueryString([
      ['q', params.q],
      ['region', params.region],
      ['page', params.page ?? 1],
      ['pageSize', params.pageSize ?? 10],
    ]);
    return request<PoiPage>(`/api/v1/map/poi${qs}`, { signal });
  },

  reverseGeocode: (coordinate: CoordinateInput, signal?: AbortSignal) => {
    const qs = toQueryString([
      ['lng', coordinate.lng],
      ['lat', coordinate.lat],
      ['coordinateSystem', coordinate.coordinateSystem],
    ]);
    return request<ReverseGeocode>(`/api/v1/map/reverse-geocode${qs}`, { signal });
  },

  // Backups
  exportBackupUrl: () => '/api/v1/backups/export',

  validateBackup: (file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return request<BackupSummary>('/api/v1/backups/validate', {
      method: 'POST',
      formData,
    });
  },

  restoreBackup: (file: File, sha256: string) => {
    const formData = new FormData();
    formData.append('file', file);
    const qs = toQueryString([['sha256', sha256]]);
    return request<BackupSummary>(`/api/v1/backups/restore${qs}`, {
      method: 'POST',
      formData,
    });
  },
};
