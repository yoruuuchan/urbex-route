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
  collections: PlaceCollection[];
  onSectionChange: (section: LibrarySection) => void;
  onCollectionsChange: (collections: PlaceCollection[]) => void;
  onBrowseCollection: (id: string) => void;
  onFocusCoordinate?: (lng: number, lat: number) => void;
  onPickOnMap: MapPicker;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onClose: () => void;
}

export function LibraryPanel({
  section,
  isMobile,
  pickingOnMap,
  collections,
  onSectionChange,
  onCollectionsChange,
  onBrowseCollection,
  onFocusCoordinate,
  onPickOnMap,
  onNotify,
  onClose,
}: Props) {
  const title = section === 'collections' ? '地点合集' : '常用出发点';

  const panel = (
    <div className={`basket-panel route-panel ${isMobile ? 'mobile-sheet-body' : 'desktop-side-panel'}`}>
      {isMobile && <div className="sheet-handle" />}
      <div className="basket-head">
        <div>
          <h2 className="basket-title">地点管理</h2>
          <p className="basket-sub">
            {section === 'collections'
              ? '把专题或片区地点整理成合集，在地图一键筛选'
              : '保存家、公司或酒店位置，规划路线时一键选为起点'}
          </p>
        </div>
        <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭资料库">
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>

      <div className="library-tab-bar">
        <div className="ya-segmented ya-sunken" role="tablist" aria-label="地点管理分类">
          <button
            type="button"
            role="tab"
            aria-selected={section === 'collections'}
            className={`ya-seg-btn ${section === 'collections' ? 'active' : ''}`}
            onClick={() => onSectionChange('collections')}
          >
            <FolderOpen size={14} strokeWidth={1.85} />
            <span>地点合集 ({collections.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'departures'}
            className={`ya-seg-btn ${section === 'departures' ? 'active' : ''}`}
            onClick={() => onSectionChange('departures')}
          >
            <Compass size={14} strokeWidth={1.85} />
            <span>常用出发点</span>
          </button>
        </div>
      </div>

      <div className="basket-scroll">
        {section === 'collections' ? (
          <Collections
            collections={collections}
            onChange={onCollectionsChange}
            onBrowse={onBrowseCollection}
            onNotify={onNotify}
          />
        ) : (
          <DeparturePoints
            onPickOnMap={onPickOnMap}
            onFocusCoordinate={onFocusCoordinate}
            onNotify={onNotify}
          />
        )}
      </div>
    </div>
  );

  return (
    <div hidden={pickingOnMap}>
      {isMobile ? (
        <div className="modal-scrim bottom" onClick={onClose}>
          <div
            className="mobile-overlay-sheet"
            role="dialog"
            aria-label={title}
            aria-modal="true"
            onClick={(event) => event.stopPropagation()}
          >
            {panel}
          </div>
        </div>
      ) : (
        panel
      )}
    </div>
  );
}

function Collections({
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
    <>
      {error && (
        <p className="form-error-banner" role="alert">
          <AlertTriangle size={14} strokeWidth={2} />
          <span>{error}</span>
        </p>
      )}

      {draft ? (
        <fieldset className="route-fields" disabled={busy}>
          <div className="route-field">
            <label className="form-label" htmlFor="collection-name-input">
              合集名称
            </label>
            <input
              id="collection-name-input"
              className="ya-input"
              value={draft.name}
              maxLength={160}
              placeholder="如：重庆废墟清单、海边摄影点"
              onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            />
          </div>

          <div className="route-section-head">
            <h3>选择收藏地点</h3>
            <span className="ya-badge primary ya-mono">已选 {draft.placeIds.length} 个</span>
          </div>

          {draft.placeIds.length > 0 && (
            <div className="filter-chips" aria-label="已加入的地点">
              {draft.placeIds.map((id) => (
                <button
                  key={id}
                  type="button"
                  className="ya-chip selected"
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

          <div className="picker-search-wrap">
            <Search size={14} strokeWidth={1.75} className="picker-search-ico" />
            <input
              className="ya-input picker-search-input"
              placeholder="按名称、地址或标签筛选收藏…"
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
            <div className="basket-list ya-sunken library-members">
              {visible.map((place) => {
                const checked = draft.placeIds.includes(place.id);
                return (
                  <label
                    className={`basket-item library-member-row ${checked ? 'checked' : ''}`}
                    key={place.id}
                  >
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
                    <div className="route-grow">
                      <div className="basket-item-name">{place.name}</div>
                      <div className="basket-item-sub">
                        {place.category || '未分类'} · {PLACE_STATUS_LABELS[place.status]}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}

          {!loading && !visible.length && <p className="route-muted">没有匹配的收藏地点</p>}

          <div className="route-toolbar">
            <button
              type="button"
              className="ya-btn ya-btn-primary"
              disabled={!draft.name.trim()}
              onClick={() => void save()}
            >
              {busy ? '保存中…' : '保存合集'}
            </button>
            <button type="button" className="ya-btn ya-btn-ghost" onClick={() => setDraft(null)}>
              取消
            </button>
          </div>
        </fieldset>
      ) : (
        <>
          <button
            type="button"
            className="ya-btn ya-btn-primary"
            disabled={busy}
            onClick={() => begin()}
          >
            <Plus size={15} strokeWidth={2} />
            <span>新建合集</span>
          </button>

          {collections.length === 0 ? (
            <div className="basket-empty ya-sunken">
              <FolderOpen size={24} strokeWidth={1.6} />
              <div className="basket-empty-title">还没有地点合集</div>
              <div className="basket-empty-sub">
                可以按主题、城市或周末计划把地点分组，之后在地图上直接切换查看。
              </div>
            </div>
          ) : (
            <ul className="basket-list ya-sunken">
              {collections.map((item) => (
                <li className="basket-item" key={item.id}>
                  <button
                    type="button"
                    className="basket-item-main"
                    onClick={() => onBrowse(item.id)}
                  >
                    <span className="route-saved-icon">
                      <FolderOpen size={15} strokeWidth={1.75} />
                    </span>
                    <div className="route-grow">
                      <div className="basket-item-name">{item.name}</div>
                      <span className="basket-item-sub">
                        {item.placeIds.length} 个地点 · 点击在地图筛选查看
                      </span>
                    </div>
                    <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
                  </button>
                  <button
                    type="button"
                    className="ya-icon-btn compact"
                    aria-label={`编辑合集「${item.name}」`}
                    title="编辑合集"
                    disabled={busy}
                    onClick={() => begin(item)}
                  >
                    <Pencil size={14} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    className="ya-icon-btn compact"
                    aria-label={`删除合集「${item.name}」`}
                    title="删除合集"
                    disabled={busy}
                    onClick={() => setConfirmDelete(item)}
                  >
                    <Trash2 size={14} strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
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
                <Trash2 size={14} strokeWidth={1.85} />
                <span>{busy ? '删除中…' : '确认删除'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function DeparturePoints({
  onPickOnMap,
  onFocusCoordinate,
  onNotify,
}: {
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
    <>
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
            onChoose={select}
            onCancel={() => setChoosing(false)}
            onMap={() =>
              onPickOnMap((coordinate) => select(pinRouteLocation('地图选点', coordinate)))
            }
          />
        ) : (
          <fieldset className="route-fields" disabled={busy}>
            <div className="route-field">
              <label className="form-label" htmlFor="departure-name-input">
                出发点名称
              </label>
              <input
                id="departure-name-input"
                className="ya-input"
                value={draft.name}
                maxLength={160}
                placeholder="如：家、公司、茶园地铁站、酒店"
                onChange={(event) => setDraft({ ...draft, name: event.target.value })}
              />
            </div>

            <div className="route-field">
              <span className="form-label">坐标位置</span>
              <button
                type="button"
                className={`route-endpoint-trigger ya-sunken ${draft.coordinate ? 'filled' : ''}`}
                onClick={() => setChoosing(true)}
              >
                <span className="route-endpoint-badge origin">
                  <MapPin size={12} strokeWidth={2.2} />
                </span>
                <span className="route-grow">
                  {draft.coordinate
                    ? formatCoordPair(draft.coordinate.lng, draft.coordinate.lat)
                    : '点击通过定位、搜索或地图选点设置位置'}
                </span>
                <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
              </button>
            </div>

            <div className="route-toolbar">
              <button
                type="button"
                className="ya-btn ya-btn-primary"
                disabled={!draft.name.trim() || !draft.coordinate}
                onClick={() => void save()}
              >
                {busy ? '保存中…' : '保存出发点'}
              </button>
              <button type="button" className="ya-btn ya-btn-ghost" onClick={() => setDraft(null)}>
                取消
              </button>
            </div>
          </fieldset>
        )
      ) : (
        <>
          <button
            type="button"
            className="ya-btn ya-btn-primary"
            disabled={busy}
            onClick={() => {
              setError('');
              setDraft({ name: '', coordinate: null });
            }}
          >
            <Plus size={15} strokeWidth={2} />
            <span>新建出发点</span>
          </button>

          {loading && (
            <div className="route-status-row" role="status">
              <span className="ya-breathe" />
              <span>正在读取常用出发点…</span>
            </div>
          )}

          {!loading && !points.length && (
            <div className="basket-empty ya-sunken">
              <Compass size={24} strokeWidth={1.6} />
              <div className="basket-empty-title">还没有常用出发点</div>
              <div className="basket-empty-sub">
                把家、公司或常住酒店存下来，排路线选起点时不用每次重复搜索。
              </div>
            </div>
          )}

          {points.length > 0 && (
            <ul className="basket-list ya-sunken">
              {points.map((point) => (
                <li className="basket-item" key={point.id}>
                  <button
                    type="button"
                    className="basket-item-main"
                    onClick={() => {
                      const [lng, lat] = wgs84ToGcj02Display(
                        point.coordinate.lng,
                        point.coordinate.lat,
                      );
                      onFocusCoordinate?.(lng, lat);
                    }}
                    title="在地图预览该出发点"
                  >
                    <span className="route-saved-icon">
                      <Compass size={15} strokeWidth={1.75} />
                    </span>
                    <div className="route-grow">
                      <div className="basket-item-name">{point.name}</div>
                      <span className="basket-item-sub ya-mono">
                        {formatCoordPair(point.coordinate.lng, point.coordinate.lat)}
                      </span>
                    </div>
                  </button>
                  <button
                    type="button"
                    className="ya-icon-btn compact"
                    aria-label={`编辑出发点「${point.name}」`}
                    title="编辑出发点"
                    disabled={busy}
                    onClick={() => setDraft(point)}
                  >
                    <Pencil size={14} strokeWidth={1.75} />
                  </button>
                  <button
                    type="button"
                    className="ya-icon-btn compact"
                    aria-label={`删除出发点「${point.name}」`}
                    title="删除出发点"
                    disabled={busy}
                    onClick={() => setConfirmDelete(point)}
                  >
                    <Trash2 size={14} strokeWidth={1.75} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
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
                <Trash2 size={14} strokeWidth={1.85} />
                <span>{busy ? '删除中…' : '确认删除'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
