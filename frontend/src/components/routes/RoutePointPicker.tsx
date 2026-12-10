import { useEffect, useRef, useState } from 'react';
import { Bookmark, Compass, Crosshair, MapPin, Search, X } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../../api/client';
import type { RouteLocation } from '../../api/types';
import { getCurrentRouteLocation, pinRouteLocation, placeRouteLocation } from '../../utils/routes';

interface Props {
  label: string;
  stopOnly: boolean;
  collectionPlaceIds?: ReadonlySet<string>;
  excludedIds?: string[];
  allowLocation?: boolean;
  allowSavedDepartures?: boolean;
  allowPoiSearch?: boolean;
  hideHeader?: boolean;
  onMap: () => void;
  onChoose: (point: RouteLocation) => void;
  onCancel: () => void;
}

async function searchSavedDepartures(term: string, signal: AbortSignal): Promise<RouteLocation[]> {
  const points = await api.listDeparturePoints(signal);
  const query = term.toLocaleLowerCase();
  return points
    .filter((point) => point.name.toLocaleLowerCase().includes(query))
    .map((point) => pinRouteLocation(point.name, point.coordinate));
}

export function RoutePointPicker({
  label,
  stopOnly,
  collectionPlaceIds,
  excludedIds,
  allowLocation = true,
  allowSavedDepartures = true,
  allowPoiSearch = true,
  hideHeader = false,
  onMap,
  onChoose,
  onCancel,
}: Props) {
  const [source, setSource] = useState<'saved' | 'poi' | 'departures'>('saved');
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<RouteLocation[]>([]);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const locationAttempt = useRef(0);
  const term = query.trim();

  useEffect(() => () => { locationAttempt.current += 1; }, []);

  useEffect(() => {
    if (!allowPoiSearch && source === 'poi') {
      setSource('saved');
    }
  }, [allowPoiSearch, source]);

  useEffect(() => {
    if (source === 'poi' && (!term || !allowPoiSearch)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        let items: RouteLocation[];
        if (source === 'saved') {
          const [places, departures] = await Promise.all([
            api.listPlaces({ q: term }, controller.signal),
            collectionPlaceIds && term ? searchSavedDepartures(term, controller.signal).catch(() => []) : [],
          ]);
          const results = !term && collectionPlaceIds
            ? places.items.filter((place) => collectionPlaceIds.has(place.id))
            : places.items;
          items = [...departures, ...results.map(placeRouteLocation)];
        } else if (source === 'departures') {
          items = await searchSavedDepartures(term, controller.signal);
        } else {
          items = (await api.searchPoi({ q: term }, controller.signal)).items.map((poi) =>
            pinRouteLocation(poi.name, poi.coordinate),
          );
        }
        if (!controller.signal.aborted) setMatches(items);
      } catch (failure) {
        if (!controller.signal.aborted) setError(getFriendlyErrorMessage(failure, '地点搜索失败'));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, term ? 220 : 0);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [source, term, allowPoiSearch, collectionPlaceIds]);

  async function locate() {
    const attempt = ++locationAttempt.current;
    setLocating(true);
    setError('');
    try {
      const location = await getCurrentRouteLocation();
      if (attempt === locationAttempt.current) onChoose(location);
    } catch (failure) {
      if (attempt === locationAttempt.current) setError(getFriendlyErrorMessage(failure));
    } finally {
      if (attempt === locationAttempt.current) setLocating(false);
    }
  }

  const visible = matches
    .filter(
      (item) =>
        item.endpoint.kind !== 'place' || !excludedIds?.includes(item.endpoint.placeId),
    )
    .slice(0, 12);

  function changeSource(next: typeof source) {
    if (next === source) return;
    setMatches([]);
    setLoading(false);
    setQuery('');
    setError('');
    setSource(next);
  }

  return (
    <section className="am-card am-flat-picker" aria-label={label}>
      {!hideHeader && (
        <div className="am-filter-block-head">
          <span className="am-filter-block-title">{label}</span>
          <button type="button" className="am-link-blue-btn" onClick={onCancel}>
            取消
          </button>
        </div>
      )}

      {!stopOnly && !collectionPlaceIds && (
        <>
          <div className="am-split-pill-row">
            {allowLocation && (
              <button
                type="button"
                className="am-soft-pill-btn half compact"
                onClick={() => void locate()}
                disabled={locating}
              >
                {locating ? <span className="ya-breathe" /> : <Crosshair size={15} strokeWidth={2} />}
                <span>{locating ? '定位中…' : '当前位置'}</span>
              </button>
            )}
            <button
              type="button"
              className="am-soft-pill-btn half compact"
              onClick={onMap}
              disabled={locating}
            >
              <MapPin size={15} strokeWidth={2} />
              <span>地图选点</span>
            </button>
          </div>

          <div className="am-flat-tabs" role="tablist" aria-label="地点来源">
            <button
              type="button"
              role="tab"
              aria-selected={source === 'saved'}
              className={`am-flat-tab ${source === 'saved' ? 'active' : ''}`}
              onClick={() => changeSource('saved')}
            >
              <Bookmark size={14} strokeWidth={1.9} />
              <span>我的收藏</span>
            </button>
            {allowPoiSearch && (
              <button
                type="button"
                role="tab"
                aria-selected={source === 'poi'}
                className={`am-flat-tab ${source === 'poi' ? 'active' : ''}`}
                onClick={() => changeSource('poi')}
              >
                <Search size={14} strokeWidth={1.9} />
                <span>搜索地点</span>
              </button>
            )}
            {allowSavedDepartures && (
              <button
                type="button"
                role="tab"
                aria-selected={source === 'departures'}
                className={`am-flat-tab ${source === 'departures' ? 'active' : ''}`}
                onClick={() => changeSource('departures')}
              >
                <Compass size={14} strokeWidth={1.9} />
                <span>出发点</span>
              </button>
            )}
          </div>
        </>
      )}

      <div className="am-flat-search-pill">
        <Search size={15} strokeWidth={2} className="am-search-ico" />
        <input
          className="am-search-input"
          value={query}
          aria-label={
            collectionPlaceIds
              ? '搜索起点'
              : source === 'saved'
              ? '搜索路线中的收藏地点'
              : source === 'poi'
                ? '搜索路线的高德地点'
                : '搜索常用出发点'
          }
          placeholder={
            collectionPlaceIds
              ? '搜索收藏地点或常用出发点…'
              : source === 'saved'
              ? '搜索我的收藏地点…'
              : source === 'poi'
                ? '搜索地点名称，如 茶园地铁站'
                : '筛选已保存的常用出发点…'
          }
          onChange={(event) => {
            const value = event.target.value;
            if (value.trim() !== term) {
              setMatches([]);
              setLoading(false);
              setError('');
            }
            setQuery(value);
          }}
        />
        {query && (
          <button
            type="button"
            className="am-input-clear"
            onClick={() => {
              setQuery('');
              setMatches([]);
            }}
            aria-label="清空搜索"
          >
            <X size={12} strokeWidth={2.2} />
          </button>
        )}
      </div>

      {error && (
        <p className="form-error-banner" role="alert">
          {error}
        </p>
      )}

      {loading && (
        <div className="route-status-row" role="status">
          <span className="ya-breathe" />
          <span>搜索中…</span>
        </div>
      )}

      {visible.length > 0 && (
        <ul className="am-flat-choice-list">
          {visible.map((item, index) => (
            <li key={item.endpoint.kind === 'place' ? item.endpoint.placeId : `${item.name}-${index}`}>
              <button
                type="button"
                className="am-flat-choice-row"
                onClick={() => onChoose(item)}
                disabled={locating}
              >
                <MapPin size={16} strokeWidth={1.9} className="am-dir-icon" />
                <span className="am-list-title">{item.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && !visible.length && (
        <p className="route-muted route-picker-empty">
          {collectionPlaceIds && !term
            ? '地点合集里还没有地点，可以直接搜索收藏地点'
            : source === 'poi' && !term
            ? '输入关键词查找高德地图地点'
            : source === 'departures'
              ? '还没有常用出发点，可在「地点 → 地点合集」添加'
              : '暂无可选地点'}
        </p>
      )}
    </section>
  );
}
