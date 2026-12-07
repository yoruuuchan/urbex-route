import { useEffect, useRef, useState } from 'react';
import { Bookmark, Compass, Crosshair, MapPin, Search, X } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../../api/client';
import type { RouteLocation } from '../../api/types';
import { getCurrentRouteLocation, pinRouteLocation, placeRouteLocation } from '../../utils/routes';

interface Props {
  label: string;
  stopOnly: boolean;
  excludedIds?: string[];
  allowLocation?: boolean;
  allowSavedDepartures?: boolean;
  onMap: () => void;
  onChoose: (point: RouteLocation) => void;
  onCancel: () => void;
}

export function RoutePointPicker({
  label,
  stopOnly,
  excludedIds,
  allowLocation = true,
  allowSavedDepartures = true,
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
    if (source === 'poi' && !term) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        let items: RouteLocation[];
        if (source === 'saved') {
          items = (await api.listPlaces({ q: term }, controller.signal)).items.map(placeRouteLocation);
        } else if (source === 'departures') {
          const points = await api.listDeparturePoints(controller.signal);
          items = points
            .filter((point) => point.name.toLocaleLowerCase().includes(term.toLocaleLowerCase()))
            .map((point) => pinRouteLocation(point.name, point.coordinate));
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
  }, [source, term]);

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
    <section className="route-picker ya-sunken" aria-label={label}>
      <div className="route-section-head">
        <h3>{label}</h3>
        <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={onCancel}>
          取消选择
        </button>
      </div>

      {!stopOnly && (
        <>
          <div className="route-quick-picks">
            {allowLocation && (
              <button
                type="button"
                className="ya-btn ya-btn-secondary ya-btn-sm"
                onClick={() => void locate()}
                disabled={locating}
              >
                {locating ? <span className="ya-breathe" /> : <Crosshair size={14} strokeWidth={1.85} />}
                <span>{locating ? '定位中…' : '当前位置'}</span>
              </button>
            )}
            <button
              type="button"
              className="ya-btn ya-btn-secondary ya-btn-sm"
              onClick={onMap}
              disabled={locating}
            >
              <MapPin size={14} strokeWidth={1.85} />
              <span>地图选点</span>
            </button>
          </div>

          <div className="ya-segmented surface-nested" role="group" aria-label="地点来源">
            <button
              type="button"
              className={`ya-seg-btn ${source === 'saved' ? 'active' : ''}`}
              aria-pressed={source === 'saved'}
              onClick={() => changeSource('saved')}
            >
              <Bookmark size={13} strokeWidth={1.85} />
              <span>我的收藏</span>
            </button>
            <button
              type="button"
              className={`ya-seg-btn ${source === 'poi' ? 'active' : ''}`}
              aria-pressed={source === 'poi'}
              onClick={() => changeSource('poi')}
            >
              <Search size={13} strokeWidth={1.85} />
              <span>高德搜索</span>
            </button>
            {allowSavedDepartures && (
              <button
                type="button"
                className={`ya-seg-btn ${source === 'departures' ? 'active' : ''}`}
                aria-pressed={source === 'departures'}
                onClick={() => changeSource('departures')}
              >
                <Compass size={13} strokeWidth={1.85} />
                <span>常用出发点</span>
              </button>
            )}
          </div>
        </>
      )}

      <div className="picker-search-wrap">
        <Search size={14} strokeWidth={1.75} className="picker-search-ico" />
        <input
          className="ya-input picker-search-input"
          value={query}
          aria-label={
            source === 'saved'
              ? '搜索路线中的收藏地点'
              : source === 'poi'
                ? '搜索路线的高德地点'
                : '搜索常用出发点'
          }
          placeholder={
            source === 'saved'
              ? '搜索我的收藏地点…'
              : source === 'poi'
                ? '输入高德地点名称，如 茶园地铁站'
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
            className="picker-search-clear"
            onClick={() => {
              setQuery('');
              setMatches([]);
            }}
            aria-label="清空搜索"
          >
            <X size={12} strokeWidth={2} />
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
        <ul className="route-choice-list">
          {visible.map((item, index) => (
            <li key={item.endpoint.kind === 'place' ? item.endpoint.placeId : `${item.name}-${index}`}>
              <button
                type="button"
                className="route-choice-item"
                onClick={() => onChoose(item)}
                disabled={locating}
              >
                <span className="route-choice-ico">
                  <MapPin size={14} strokeWidth={1.75} />
                </span>
                <span className="route-grow">{item.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {!loading && !error && !visible.length && (
        <p className="route-muted route-picker-empty">
          {source === 'poi' && !term
            ? '输入关键词查找高德地图地点'
            : source === 'departures'
              ? '还没有常用出发点，可在「设置 → 地点管理」添加'
              : '暂无可选地点'}
        </p>
      )}
    </section>
  );
}
