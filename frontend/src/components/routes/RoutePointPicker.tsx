import { useEffect, useRef, useState } from 'react';
import { Crosshair, MapPin } from 'lucide-react';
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
  label, stopOnly, excludedIds, allowLocation = true, allowSavedDepartures = true, onMap, onChoose, onCancel,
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
          items = points.filter((point) => point.name.toLocaleLowerCase().includes(term.toLocaleLowerCase()))
            .map((point) => pinRouteLocation(point.name, point.coordinate));
        } else {
          items = (await api.searchPoi({ q: term }, controller.signal)).items.map((poi) =>
            pinRouteLocation(poi.name, poi.coordinate));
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

  const visible = matches.filter((item) =>
    item.endpoint.kind !== 'place' || !excludedIds?.includes(item.endpoint.placeId)).slice(0, 10);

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
        <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={onCancel}>取消选择</button>
      </div>
      {!stopOnly && (
        <>
          <div className="route-toolbar">
            {allowLocation && (
              <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm"
                onClick={() => void locate()} disabled={locating}>
                <Crosshair size={15} strokeWidth={1.75} /> {locating ? '定位中' : '当前位置'}
              </button>
            )}
            <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm" onClick={onMap} disabled={locating}>
              <MapPin size={15} strokeWidth={1.75} /> 地图选点
            </button>
          </div>
          <div className="route-options" aria-label="地点来源">
            <button type="button" aria-pressed={source === 'saved'} onClick={() => changeSource('saved')}>我的收藏</button>
            <button type="button" aria-pressed={source === 'poi'} onClick={() => changeSource('poi')}>搜高德地点</button>
            {allowSavedDepartures && (
              <button type="button" aria-pressed={source === 'departures'}
                onClick={() => changeSource('departures')}>常用出发点</button>
            )}
          </div>
        </>
      )}
      <input className="ya-input route-input" value={query}
        aria-label={source === 'saved' ? '搜索路线中的收藏地点' :
          source === 'poi' ? '搜索路线的高德地点' : '搜索常用出发点'}
        placeholder={source === 'saved' ? '搜索我的收藏' :
          source === 'poi' ? '输入高德地点名称' : '查找常用出发点'}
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
      {error && <p className="form-error-banner" role="alert">{error}</p>}
      {loading && <p className="route-muted" role="status">搜索中…</p>}
      {visible.length > 0 && (
        <ul className="route-choice-list">
          {visible.map((item, index) => (
            <li key={item.endpoint.kind === 'place' ? item.endpoint.placeId : index}>
              <button type="button" className="ya-btn ya-btn-ghost"
                onClick={() => onChoose(item)} disabled={locating}>
                <MapPin size={14} strokeWidth={1.75} /> {item.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!loading && !error && !visible.length && (source !== 'poi' || term) &&
        <p className="route-muted">暂无可选地点</p>}
    </section>
  );
}
