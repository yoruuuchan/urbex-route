import { useEffect, useState } from 'react';
import { MapPin, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../api/client';
import type { CoordinateInput, DeparturePoint, PlaceCollection, PlaceSummary, RouteLocation } from '../api/types';
import { formatCoordPair } from '../utils/format';
import { pinRouteLocation } from '../utils/routes';
import { RoutePointPicker } from './routes/RoutePointPicker';

export type LibrarySection = 'collections' | 'departures';

type MapPicker = (accept: (coordinate: CoordinateInput) => void) => void;

interface Props {
  section: LibrarySection;
  isMobile: boolean;
  pickingOnMap: boolean;
  collections: PlaceCollection[];
  onCollectionsChange: (collections: PlaceCollection[]) => void;
  onBrowseCollection: (id: string) => void;
  onPickOnMap: MapPicker;
  onClose: () => void;
}

export function LibraryPanel({
  section, isMobile, pickingOnMap, collections, onCollectionsChange, onBrowseCollection, onPickOnMap, onClose,
}: Props) {
  const title = section === 'collections' ? '地点合集' : '常用出发点';
  const panel = (
    <div className={`basket-panel route-panel ${isMobile ? 'mobile-sheet-body' : 'desktop-side-panel'}`}>
      {isMobile && <div className="sheet-handle" />}
      <div className="basket-head">
        <h2 className="basket-title">{title}</h2>
        <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭资料库">
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>
      <div className="basket-scroll">
        {section === 'collections' ? (
          <Collections collections={collections} onChange={onCollectionsChange} onBrowse={onBrowseCollection} />
        ) : <DeparturePoints onPickOnMap={onPickOnMap} />}
      </div>
    </div>
  );
  return (
    <div hidden={pickingOnMap}>
      {isMobile ? (
        <div className="modal-scrim bottom" onClick={onClose}>
          <div className="mobile-overlay-sheet" role="dialog" aria-label={title} aria-modal="true"
            onClick={(event) => event.stopPropagation()}>{panel}</div>
        </div>
      ) : panel}
    </div>
  );
}

function Collections({ collections, onChange, onBrowse }: {
  collections: PlaceCollection[];
  onChange: (collections: PlaceCollection[]) => void;
  onBrowse: (id: string) => void;
}) {
  const [draft, setDraft] = useState<{ id?: string; name: string; placeIds: string[] } | null>(null);
  const [places, setPlaces] = useState<PlaceSummary[]>([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const editing = draft !== null;

  useEffect(() => {
    if (!editing) return;
    const controller = new AbortController();
    setLoading(true);
    api.listPlaces({}, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setPlaces(result.items); })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(getFriendlyErrorMessage(failure, '无法读取收藏地点'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [editing]);

  function begin(collection?: PlaceCollection) {
    setError('');
    setQuery('');
    setDraft(collection
      ? { id: collection.id, name: collection.name, placeIds: collection.placeIds }
      : { name: '', placeIds: [] });
  }

  async function save() {
    if (!draft?.name.trim()) return;
    setBusy(true);
    setError('');
    try {
      const saved = await api.saveCollection({ name: draft.name, placeIds: draft.placeIds }, draft.id);
      onChange([saved, ...collections.filter((item) => item.id !== saved.id)]);
      setDraft(null);
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法保存合集'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(item: PlaceCollection) {
    if (!window.confirm(`删除合集「${item.name}」？`)) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteCollection(item.id);
      onChange(collections.filter((collection) => collection.id !== item.id));
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法删除合集'));
    } finally {
      setBusy(false);
    }
  }

  const term = query.trim().toLocaleLowerCase();
  const visible = places.filter((place) =>
    [place.name, place.address, ...place.tags].some((value) => value?.toLocaleLowerCase().includes(term))
  ).slice(0, 40);
  const placeNames = new Map(places.map((place) => [place.id, place.name]));

  return (
    <>
      {error && <p className="form-error-banner" role="alert">{error}</p>}
      {draft ? (
        <fieldset className="route-fields" disabled={busy}>
          <label className="route-field">
            合集名称
            <input className="ya-input route-input" value={draft.name} maxLength={160}
              onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
          </label>
          {draft.placeIds.length > 0 && (
            <div className="filter-chips" aria-label="已加入的地点">
              {draft.placeIds.map((id) => (
                <button key={id} type="button" className="ya-chip selected"
                  aria-label={`移出${placeNames.get(id) ?? '已删除的地点'}`}
                  onClick={() => setDraft({ ...draft, placeIds: draft.placeIds.filter((value) => value !== id) })}>
                  {placeNames.get(id) ?? '已删除的地点'} <X size={13} />
                </button>
              ))}
            </div>
          )}
          <label className="route-field">
            选择收藏地点
            <input className="ya-input route-input" placeholder="搜索要加入的收藏" value={query}
              onChange={(event) => setQuery(event.target.value)} />
          </label>
          {loading && <p className="route-muted" role="status">正在读取地点…</p>}
          {visible.length > 0 && (
            <div className="basket-list ya-sunken library-members">
              {visible.map((place) => (
                <label className="basket-item" key={place.id}>
                  <input type="checkbox" checked={draft.placeIds.includes(place.id)} onChange={(event) => {
                    const placeIds = event.target.checked ? [...draft.placeIds, place.id] :
                      draft.placeIds.filter((id) => id !== place.id);
                    setDraft({ ...draft, placeIds });
                  }} />
                  <span className="route-grow">{place.name}</span>
                </label>
              ))}
            </div>
          )}
          {!loading && !visible.length && <p className="route-muted">没有匹配的收藏地点</p>}
          <div className="route-toolbar">
            <button type="button" className="ya-btn ya-btn-primary"
              disabled={!draft.name.trim()} onClick={() => void save()}>保存合集</button>
            <button type="button" className="ya-btn ya-btn-ghost" onClick={() => setDraft(null)}>取消</button>
          </div>
        </fieldset>
      ) : (
        <>
          <button type="button" className="ya-btn ya-btn-primary" disabled={busy} onClick={() => begin()}>
            <Plus size={15} strokeWidth={1.75} /> 新建合集
          </button>
          {collections.length === 0 && <p className="route-muted">还没有地点合集</p>}
          {collections.length > 0 && (
            <ul className="basket-list ya-sunken">
              {collections.map((item) => (
                <li className="basket-item" key={item.id}>
                  <button type="button" className="basket-item-main" onClick={() => onBrowse(item.id)}>
                    <div className="route-grow">
                      <div className="basket-item-name">{item.name}</div>
                      <span className="route-muted">{item.placeIds.length} 个地点 · 在地图查看</span>
                    </div>
                  </button>
                  <button type="button" className="ya-icon-btn" aria-label={`编辑合集「${item.name}」`}
                    disabled={busy} onClick={() => begin(item)}><Pencil size={15} /></button>
                  <button type="button" className="ya-icon-btn" aria-label={`删除合集「${item.name}」`}
                    disabled={busy} onClick={() => void remove(item)}><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

function DeparturePoints({ onPickOnMap }: { onPickOnMap: MapPicker }) {
  const [points, setPoints] = useState<DeparturePoint[]>([]);
  const [draft, setDraft] = useState<{ id?: string; name: string; coordinate: CoordinateInput | null } | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    api.listDeparturePoints(controller.signal)
      .then((result) => { if (!controller.signal.aborted) setPoints(result); })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(getFriendlyErrorMessage(failure, '无法读取常用出发点'));
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, []);

  function select(point: RouteLocation) {
    const coordinate = point.endpoint.kind === 'pin' ? point.endpoint.coordinate : point.amapCoordinate;
    if (coordinate) setDraft((current) => current && ({ ...current, name: current.name || point.name, coordinate }));
    setChoosing(false);
  }

  async function save() {
    if (!draft?.name.trim() || !draft.coordinate) return;
    setBusy(true);
    setError('');
    try {
      const point = await api.saveDeparturePoint({ name: draft.name, coordinate: draft.coordinate }, draft.id);
      setPoints((current) => [point, ...current.filter((item) => item.id !== point.id)]);
      setDraft(null);
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法保存出发点'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(point: DeparturePoint) {
    if (!window.confirm(`删除出发点「${point.name}」？`)) return;
    setBusy(true);
    setError('');
    try {
      await api.deleteDeparturePoint(point.id);
      setPoints((current) => current.filter((item) => item.id !== point.id));
    } catch (failure) {
      setError(getFriendlyErrorMessage(failure, '无法删除出发点'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {error && <p className="form-error-banner" role="alert">{error}</p>}
      {draft ? (
        choosing ? (
          <RoutePointPicker label="选择出发点位置" stopOnly={false} allowSavedDepartures={false}
            onChoose={select} onCancel={() => setChoosing(false)}
            onMap={() => onPickOnMap((coordinate) => select(pinRouteLocation('地图选点', coordinate)))} />
        ) : (
          <fieldset className="route-fields" disabled={busy}>
            <label className="route-field">
              出发点名称
              <input className="ya-input route-input" value={draft.name} maxLength={160}
                onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
            </label>
            {draft.coordinate && <p className="route-muted">
              {formatCoordPair(draft.coordinate.lng, draft.coordinate.lat)}
            </p>}
            <div className="route-toolbar">
              <button type="button" className="ya-btn ya-btn-secondary" onClick={() => setChoosing(true)}>
                <MapPin size={15} /> {draft.coordinate ? '更改位置' : '选择位置'}
              </button>
              <button type="button" className="ya-btn ya-btn-primary"
                disabled={!draft.name.trim() || !draft.coordinate} onClick={() => void save()}>保存出发点</button>
              <button type="button" className="ya-btn ya-btn-ghost" onClick={() => setDraft(null)}>取消</button>
            </div>
          </fieldset>
        )
      ) : (
        <>
          <button type="button" className="ya-btn ya-btn-primary" disabled={busy} onClick={() => {
            setError('');
            setDraft({ name: '', coordinate: null });
          }}><Plus size={15} /> 新建出发点</button>
          {loading && <p className="route-muted" role="status">正在读取出发点…</p>}
          {!loading && !points.length && <p className="route-muted">还没有常用出发点</p>}
          {points.length > 0 && (
            <ul className="basket-list ya-sunken">
              {points.map((point) => (
                <li className="basket-item" key={point.id}>
                  <div className="route-grow">
                    <div className="basket-item-name">{point.name}</div>
                    <span className="route-muted">{formatCoordPair(point.coordinate.lng, point.coordinate.lat)}</span>
                  </div>
                  <button type="button" className="ya-icon-btn" aria-label={`编辑出发点「${point.name}」`} disabled={busy}
                    onClick={() => setDraft(point)}><Pencil size={15} /></button>
                  <button type="button" className="ya-icon-btn" aria-label={`删除出发点「${point.name}」`} disabled={busy}
                    onClick={() => void remove(point)}><Trash2 size={15} /></button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}
