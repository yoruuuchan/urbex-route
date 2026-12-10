import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Compass,
  FolderOpen,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../api/client';
import {
  PLACE_STATUS_LABELS,
  type CoordinateInput,
  type DeparturePoint,
  type PlaceCollection,
  type PlaceSummary,
  type RouteLocation,
} from '../api/types';
import { formatCoordPair, wgs84ToGcj02Display } from '../utils/format';
import { pinRouteLocation } from '../utils/routes';
import { RoutePointPicker } from './routes/RoutePointPicker';

export type LibrarySection = 'collections' | 'departures';

type MapPicker = (accept: (coordinate: CoordinateInput) => void) => void;

interface Props {
  section: LibrarySection;
  isMobile: boolean;
  pickingOnMap: boolean;
  allowPoiSearch?: boolean;
  collections: PlaceCollection[];
  onSectionChange: (section: LibrarySection) => void;
  onCollectionsChange: (collections: PlaceCollection[]) => void;
  onBrowseCollection: (id: string) => void;
  onFocusCoordinate?: (lng: number, lat: number) => void;
  onPickOnMap: MapPicker;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onClose: () => void;
}

/**
 * Unified Place Library (图5 / 图6):
 * - Merges 「地点合集」 and 「常用出发点」 onto ONE clean scrollable page (no redundant tabs)
 * - Full 92dvh Apple Maps sheet on mobile with zero nested rounded containers
 */
export function LibraryPanel({
  isMobile,
  pickingOnMap,
  allowPoiSearch = true,
  collections,
  onCollectionsChange,
  onBrowseCollection,
  onFocusCoordinate,
  onPickOnMap,
  onNotify,
  onClose,
}: Props) {
  const body = (
    <div className="am-library-sections">
      <CollectionsSection
        collections={collections}
        onChange={onCollectionsChange}
        onBrowse={onBrowseCollection}
        onNotify={onNotify}
      />
      <DeparturePointsSection
        allowPoiSearch={allowPoiSearch}
        onPickOnMap={onPickOnMap}
        onFocusCoordinate={onFocusCoordinate}
        onNotify={onNotify}
      />
    </div>
  );

  if (isMobile) {
    return (
      <div hidden={pickingOnMap}>
        <div className="modal-scrim bottom" onClick={onClose}>
          <section
            className="am-sheet-full am-library-sheet"
            role="dialog"
            aria-label="地点管理"
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="am-full-sheet-head">
              <div className="am-grabber-bar" onClick={onClose} aria-hidden="true" />
              <div className="am-subview-header">
                <div>
                  <h2>合集与出发点</h2>
                  <p className="am-sheet-subtitle">统一管理地点合集与常用路线起点</p>
                </div>
                <button
                  type="button"
                  className="am-circle-close"
                  data-glass-tier="dew"
                  onClick={onClose}
                  aria-label="关闭合集与出发点"
                >
                  <X size={18} strokeWidth={2.2} />
                </button>
              </div>
            </div>

            <div className="am-full-sheet-scroll">{body}</div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div hidden={pickingOnMap}>
      <div className="basket-panel route-panel desktop-side-panel">
        <div className="basket-head">
          <div>
            <h2 className="basket-title">合集与出发点</h2>
            <p className="basket-sub">地点合集与常用路线起点同页管理</p>
          </div>
          <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭资料库">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <div className="basket-scroll">{body}</div>
      </div>
    </div>
  );
}

function CollectionsSection({
  collections,
  onChange,
  onBrowse,
  onNotify,
}: {
  collections: PlaceCollection[];
  onChange: (collections: PlaceCollection[]) => void;
  onBrowse: (id: string) => void;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
}) {
  const [draft, setDraft] = useState<{ id?: string; name: string; placeIds: string[] } | null>(null);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<PlaceCollection | null>(null);
  const editing = draft !== null;

  useEffect(() => {
    if (!editing) return;
    const controller = new AbortController();
    setLoading(true);
    api
      .listPlaces({}, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPlaces(result.items);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          setError(getFriendlyErrorMessage(failure, '无法读取收藏地点'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [editing]);

  function begin(collection?: PlaceCollection) {
    setError('');
    setQuery('');
    setDraft(
      collection
        ? { id: collection.id, name: collection.name, placeIds: collection.placeIds }
        : { name: '', placeIds: [] },
    );
  }

  async function save() {
    if (!draft?.name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api.saveCollection(
        { name: draft.name, placeIds: draft.placeIds },
        draft.id,
      );
      onChange([saved, ...collections.filter((item) => item.id !== saved.id)]);
      setDraft(null);
      onNotify?.(`已保存合集「${saved.name}」`, 'ok');
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法保存合集'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setBusy(true);
    setError('');
    try {
      await api.deleteCollection(target.id);
      onChange(collections.filter((collection) => collection.id !== target.id));
      setConfirmDelete(null);
      onNotify?.(`已删除合集「${target.name}」`, 'info');
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法删除合集'));
    } finally {
      setBusy(false);
    }
  }

  const term = query.trim().toLocaleLowerCase();
  const visible = places
    .filter((place) =>
      [place.name, place.address, place.category, ...place.tags].some((value) =>
        value?.toLocaleLowerCase().includes(term),
      ),
    )
    .slice(0, 60);
  const placeNames = new Map(places.map((place) => [place.id, place.name]));

  return (
    <section className="am-section">
      <div className="am-detail-sec-head">
        <h3>地点合集 ({collections.length})</h3>
        {!draft && (
          <button
            type="button"
            className="am-link-blue-btn am-inline-add-btn"
            disabled={busy}
            onClick={() => begin()}
          >
            <Plus size={15} strokeWidth={2.2} />
            <span>新建合集</span>
          </button>
        )}
      </div>

      {error && (
        <p className="form-error-banner" role="alert">
          <AlertTriangle size={14} strokeWidth={2} />
          <span>{error}</span>
        </p>
      )}

      {draft ? (
        <fieldset className="am-card am-flat-editor" disabled={busy}>
          <div className="am-feedback-field">
            <span>合集名称</span>
            <input
              id="collection-name-input"
              className="am-flat-input"
              value={draft.name}
              maxLength={160}
              placeholder="如：重庆废墟清单、海边摄影点"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>

          <div className="am-filter-block-head">
            <span className="am-filter-block-title">选择收藏地点</span>
            <span className="am-detail-sec-meta ya-mono">已选 {draft.placeIds.length} 个</span>
          </div>

          {draft.placeIds.length > 0 && (
            <div className="am-chip-flow" aria-label="已加入的地点">
              {draft.placeIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="am-chip selected"
                  aria-label={`移出${placeNames.get(id) ?? '已删除的地点'}`}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      placeIds: draft.placeIds.filter((value) => value !== id),
                    })
                  }
                >
                  <span>{placeNames.get(id) ?? '已删除的地点'}</span>
                  <X size={12} strokeWidth={2.2} />
                </button>
              ))}
            </div>
          )}

          <div className="am-flat-search-pill">
            <Search size={15} strokeWidth={2} className="am-search-ico" />
            <input
              className="am-search-input"
              placeholder="按名称、类型或地址筛选收藏…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>

          {loading && (
            <div className="route-status-row" role="status">
              <span className="ya-breathe" />
              <span>正在读取地点…</span>
            </div>
          )}

          {visible.length > 0 && (
            <div className="am-flat-check-list">
              {visible.map((place) => {
                const checked = draft.placeIds.includes(place.id);
                return (
                  <label className="am-flat-check-row" key={place.id}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) => {
                        const placeIds = event.target.checked
                          ? [...draft.placeIds, place.id]
                          : draft.placeIds.filter((id) => id !== place.id);
                        setDraft({ ...draft, placeIds });
                      }}
                    />
                    <span className="am-list-main">
                      <span className="am-list-title">{place.name}</span>
                      <span className="am-list-sub">
                        {place.category || '未分类'} · {PLACE_STATUS_LABELS[place.status]}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}

          {!loading && !visible.length && <p className="am-muted-caption">没有匹配的收藏地点</p>}

          <div className="am-split-pill-row">
            <button
              type="button"
              className="am-soft-pill-btn half compact"
              onClick={() => setDraft(null)}
            >
              取消
            </button>
            <button
              type="button"
              className="am-detail-primary-cta compact"
              disabled={!draft.name.trim()}
              onClick={() => void save()}
            >
              {busy ? (
                <>
                  <span className="ya-breathe" />
                  <span>保存中…</span>
                </>
              ) : (
                '保存合集'
              )}
            </button>
          </div>
        </fieldset>
      ) : collections.length === 0 ? (
        <div className="am-card am-empty-card">
          <p>还没有地点合集，点右上角「+ 新建合集」按专题整理收藏。</p>
        </div>
      ) : (
        <div className="am-card am-grouped-list">
          {collections.map((item) => (
            <div className="am-list-row-wrap" key={item.id}>
              <button
                type="button"
                className="am-list-row"
                onClick={() => onBrowse(item.id)}
              >
                <span className="am-action-icon-circle">
                  <FolderOpen size={18} strokeWidth={1.9} />
                </span>
                <span className="am-list-main">
                  <span className="am-list-title">{item.name}</span>
                  <span className="am-list-sub">{item.placeIds.length} 个地点 · 点击筛选地图</span>
                </span>
              </button>
              <div className="am-row-icon-actions">
                <button
                  type="button"
                  className="am-row-more-btn"
                  aria-label={`编辑合集「${item.name}」`}
                  disabled={busy}
                  onClick={() => begin(item)}
                >
                  <Pencil size={16} strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  className="am-row-more-btn danger"
                  aria-label={`删除合集「${item.name}」`}
                  disabled={busy}
                  onClick={() => setConfirmDelete(item)}
                >
                  <Trash2 size={16} strokeWidth={1.9} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmDelete && (
        <div className="modal-scrim center" onClick={() => !busy && setConfirmDelete(null)}>
          <div className="confirm-dialog ya-surface" onClick={(e) => e.stopPropagation()}>
            <h3>删除合集「{confirmDelete.name}」？</h3>
            <p>仅删除合集分组本身，里面的收藏地点和图片都会保留。</p>
            <div className="confirm-actions">
              <button
                type="button"
                className="ya-btn ya-btn-secondary"
                disabled={busy}
                onClick={() => setConfirmDelete(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="ya-btn ya-btn-danger"
                disabled={busy}
                onClick={() => void confirmRemove()}
              >
                {busy ? (
                  <span className="ya-breathe" />
                ) : (
                  <Trash2 size={14} strokeWidth={1.85} />
                )}
                <span>{busy ? '删除中…' : '确认删除'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function DeparturePointsSection({
  allowPoiSearch,
  onPickOnMap,
  onFocusCoordinate,
  onNotify,
}: {
  allowPoiSearch: boolean;
  onPickOnMap: MapPicker;
  onFocusCoordinate?: (lng: number, lat: number) => void;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
}) {
  const [points, setPoints] = useState<DeparturePoint[]>([]);
  const [draft, setDraft] = useState<{
    id?: string;
    name: string;
    coordinate: CoordinateInput | null;
  } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState<DeparturePoint | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .listDeparturePoints(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPoints(result);
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          setError(getFriendlyErrorMessage(failure, '无法读取常用出发点'));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  function select(point: RouteLocation) {
    const coordinate =
      point.endpoint.kind === 'pin' ? point.endpoint.coordinate : point.amapCoordinate;
    if (coordinate) {
      setDraft((current) => current && { ...current, name: current.name || point.name, coordinate });
      if (point.amapCoordinate) {
        onFocusCoordinate?.(point.amapCoordinate.lng, point.amapCoordinate.lat);
      }
    }
    setChoosing(false);
  }

  async function save() {
    if (!draft?.name.trim() || !draft.coordinate) return;
    setBusy(true);
    setError('');
    try {
      const point = await api.saveDeparturePoint(
        { name: draft.name, coordinate: draft.coordinate },
        draft.id,
      );
      setPoints((current) => [point, ...current.filter((item) => item.id !== point.id)]);
      setDraft(null);
      onNotify?.(`已保存常用出发点「${point.name}」`, 'ok');
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法保存出发点'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmRemove() {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setBusy(true);
    setError('');
    try {
      await api.deleteDeparturePoint(target.id);
      setPoints((current) => current.filter((item) => item.id !== target.id));
      setConfirmDelete(null);
      onNotify?.(`已删除出发点「${target.name}」`, 'info');
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法删除出发点'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="am-section">
      <div className="am-detail-sec-head">
        <h3>常用出发点 ({points.length})</h3>
        {!draft && (
          <button
            type="button"
            className="am-link-blue-btn am-inline-add-btn"
            disabled={busy}
            onClick={() => {
              setError('');
              setDraft({ name: '', coordinate: null });
            }}
          >
            <Plus size={15} strokeWidth={2.2} />
            <span>新建出发点</span>
          </button>
        )}
      </div>

      {error && (
        <p className="form-error-banner" role="alert">
          <AlertTriangle size={14} strokeWidth={2} />
          <span>{error}</span>
        </p>
      )}

      {draft ? (
        choosing ? (
          <RoutePointPicker
            label="选择出发点位置"
            stopOnly={false}
            allowSavedDepartures={false}
            allowPoiSearch={allowPoiSearch}
            onChoose={select}
            onCancel={() => setChoosing(false)}
            onMap={() =>
              onPickOnMap((coordinate) => select(pinRouteLocation('地图选点', coordinate)))
            }
          />
        ) : (
          <fieldset className="am-card am-flat-editor" disabled={busy}>
            <div className="am-feedback-field">
              <span>出发点名称</span>
              <input
                id="departure-name-input"
                className="am-flat-input"
                value={draft.name}
                maxLength={160}
                placeholder="如：家、公司、茶园地铁站、酒店"
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </div>

            <div className="am-feedback-field">
              <span>坐标位置</span>
              <button
                type="button"
                className="am-flat-select-row"
                onClick={() => setChoosing(true)}
              >
                <MapPin size={17} strokeWidth={1.9} className="am-dir-icon" />
                <span className="am-flat-select-val">
                  {draft.coordinate
                    ? formatCoordPair(draft.coordinate.lng, draft.coordinate.lat)
                    : '点击通过定位、搜索或地图选点'}
                </span>
                <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
              </button>
            </div>

            <div className="am-split-pill-row">
              <button
                type="button"
                className="am-soft-pill-btn half compact"
                onClick={() => setDraft(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="am-detail-primary-cta compact"
                disabled={!draft.name.trim() || !draft.coordinate}
                onClick={() => void save()}
              >
                {busy ? (
                <>
                  <span className="ya-breathe" />
                  <span>保存中…</span>
                </>
              ) : (
                '保存出发点'
              )}
              </button>
            </div>
          </fieldset>
        )
      ) : loading ? (
        <div className="am-card am-empty-card is-loading" role="status">
          <span className="ya-breathe" />
          <span>正在读取常用出发点…</span>
        </div>
      ) : points.length === 0 ? (
        <div className="am-card am-empty-card">
          <p>把家、公司或常住酒店存下来，排路线选起点时不用每次重复找。</p>
        </div>
      ) : (
        <div className="am-card am-grouped-list">
          {points.map((point) => (
            <div className="am-list-row-wrap" key={point.id}>
              <button
                type="button"
                className="am-list-row"
                onClick={() => {
                  const [lng, lat] = wgs84ToGcj02Display(
                    point.coordinate.lng,
                    point.coordinate.lat,
                  );
                  onFocusCoordinate?.(lng, lat);
                }}
              >
                <span className="am-action-icon-circle">
                  <Compass size={18} strokeWidth={1.9} />
                </span>
                <span className="am-list-main">
                  <span className="am-list-title">{point.name}</span>
                  <span className="am-list-sub ya-mono">
                    {formatCoordPair(point.coordinate.lng, point.coordinate.lat)}
                  </span>
                </span>
              </button>
              <div className="am-row-icon-actions">
                <button
                  type="button"
                  className="am-row-more-btn"
                  aria-label={`编辑出发点「${point.name}」`}
                  disabled={busy}
                  onClick={() => setDraft(point)}
                >
                  <Pencil size={16} strokeWidth={1.9} />
                </button>
                <button
                  type="button"
                  className="am-row-more-btn danger"
                  aria-label={`删除出发点「${point.name}」`}
                  disabled={busy}
                  onClick={() => setConfirmDelete(point)}
                >
                  <Trash2 size={16} strokeWidth={1.9} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {confirmDelete && (
        <div className="modal-scrim center" onClick={() => !busy && setConfirmDelete(null)}>
          <div className="confirm-dialog ya-surface" onClick={(e) => e.stopPropagation()}>
            <h3>删除常用出发点「{confirmDelete.name}」？</h3>
            <p>已保存的路线里使用的出发点快照不受影响。</p>
            <div className="confirm-actions">
              <button
                type="button"
                className="ya-btn ya-btn-secondary"
                disabled={busy}
                onClick={() => setConfirmDelete(null)}
              >
                取消
              </button>
              <button
                type="button"
                className="ya-btn ya-btn-danger"
                disabled={busy}
                onClick={() => void confirmRemove()}
              >
                {busy ? (
                  <span className="ya-breathe" />
                ) : (
                  <Trash2 size={14} strokeWidth={1.85} />
                )}
                <span>{busy ? '删除中…' : '确认删除'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
