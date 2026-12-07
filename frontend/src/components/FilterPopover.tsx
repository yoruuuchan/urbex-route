import { useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import {
  ACCESS_STATUS_LABELS,
  ACCESS_STATUS_ORDER,
  PLACE_STATUS_LABELS,
  PLACE_STATUS_ORDER,
  type AccessStatus,
  type CoordinateInput,
  type PlaceCollection,
  type PlaceFilters,
  type PlaceStatus,
} from '../api/types';
import { getFriendlyErrorMessage } from '../api/client';
import { getPreciseLocation } from '../utils/location';

export interface ActiveFilters {
  status: PlaceStatus[];
  category: string[];
  tag: string[];
  accessStatus: AccessStatus[];
  city: string[];
  district: string[];
  collectionId: string | null;
  updatedWithinDays: number | null;
  radiusMeters: number | null;
  distanceCenter: CoordinateInput | null;
}

export function countActiveFilters(value: ActiveFilters): number {
  return value.status.length + value.category.length + value.tag.length + value.accessStatus.length +
    value.city.length + value.district.length + Number(Boolean(value.collectionId)) +
    Number(Boolean(value.updatedWithinDays)) + Number(Boolean(value.radiusMeters && value.distanceCenter));
}

interface FilterPopoverProps {
  isMobile: boolean;
  filters: PlaceFilters;
  collections: PlaceCollection[];
  value: ActiveFilters;
  matchedCount: number;
  onChange: (next: ActiveFilters) => void;
  onReset: () => void;
  onClose: () => void;
  onChooseMapCenter: () => void;
}

function toggleItem<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function FilterPopover({
  isMobile,
  filters,
  collections,
  value,
  matchedCount,
  onChange,
  onReset,
  onClose,
  onChooseMapCenter,
}: FilterPopoverProps) {
  const totalSelected = countActiveFilters(value);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState('');
  const attempt = useRef(0);
  const latest = useRef(value);
  latest.current = value;
  useEffect(() => () => { attempt.current += 1; }, []);

  const cities = [...new Set((filters.areas ?? []).flatMap((area) => area.city ? [area.city] : []))];
  const districts = [...new Set((filters.areas ?? []).flatMap((area) => area.district ? [area.district] : []))];

  async function useDeviceCenter() {
    const id = ++attempt.current;
    setLocating(true);
    setLocationError('');
    try {
      const { coordinate } = await getPreciseLocation();
      if (id !== attempt.current) return;
      onChange({ ...latest.current, radiusMeters: latest.current.radiusMeters ?? 5000, distanceCenter: coordinate });
    } catch (error) {
      if (id === attempt.current) setLocationError(getFriendlyErrorMessage(error, '设备定位失败'));
    } finally {
      if (id === attempt.current) setLocating(false);
    }
  }

  const content = (
    <div className={`filter-panel ${isMobile ? 'mobile-sheet-body' : 'ya-glass-strong'}`}>
      {isMobile && <div className="sheet-handle" />}
      <div className="filter-header">
        <div>
          <h3 className="filter-title">筛选收藏</h3>
          <p className="filter-sub">同组条件取并集，跨组条件取交集 · 命中 {matchedCount} 个</p>
        </div>
        <div className="filter-head-actions">
          {totalSelected > 0 && (
            <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={() => {
              attempt.current += 1;
              setLocating(false);
              setLocationError('');
              onReset();
            }}>
              <RotateCcw size={13} strokeWidth={1.75} />
              <span>重置</span>
            </button>
          )}
          <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭筛选">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
      </div>

      <div className="filter-scroll">
        {collections.length > 0 && (
          <section className="filter-group">
            <div className="filter-group-label">地点合集</div>
            <div className="filter-chips">
              {collections.map((collection) => (
                <button type="button" key={collection.id}
                  className={`ya-chip ${value.collectionId === collection.id ? 'selected' : ''}`}
                  aria-pressed={value.collectionId === collection.id}
                  onClick={() => onChange({ ...value, collectionId: value.collectionId === collection.id ? null : collection.id })}>
                  {collection.name}
                </button>
              ))}
            </div>
          </section>
        )}
        {([['city', '城市', cities], ['district', '行政区', districts]] as const)
          .filter(([, , names]) => names.length > 0)
          .map(([key, label, names]) => (
            <section className="filter-group" key={key}>
              <div className="filter-group-label">{label}</div>
              <div className="filter-chips">
                {names.map((name) => (
                  <button type="button" key={name} aria-pressed={value[key].includes(name)}
                    className={`ya-chip ${value[key].includes(name) ? 'selected' : ''}`}
                    onClick={() => onChange({ ...value, [key]: toggleItem(value[key], name) })}>
                    {name}
                  </button>
                ))}
              </div>
            </section>
          ))}
        <section className="filter-group">
          <label className="route-field">
            最近更新时间
            <select className="ya-input route-input" value={value.updatedWithinDays ?? ''}
              onChange={(event) => onChange({ ...value, updatedWithinDays: Number(event.target.value) || null })}>
              <option value="">不限</option>
              {[7, 30, 90, 365].map((days) => <option key={days} value={days}>{days} 天内</option>)}
            </select>
          </label>
        </section>
        <section className="filter-group">
          <label className="route-field">
            直线距离
            <select className="ya-input route-input" value={value.radiusMeters ?? ''}
              onChange={(event) => onChange({ ...value, radiusMeters: Number(event.target.value) || null })}>
              <option value="">不限</option>
              {[1, 3, 5, 10, 30].map((km) => <option key={km} value={km * 1000}>{km} 公里内</option>)}
            </select>
          </label>
          <div className="route-toolbar">
            <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm"
              disabled={locating} onClick={() => void useDeviceCenter()}>
              {locating ? '定位中…' : '用当前位置'}
            </button>
            <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm"
              disabled={locating} onClick={onChooseMapCenter}>地图选中心</button>
          </div>
          {value.radiusMeters && (
            <p className="route-muted">{value.distanceCenter ? '已应用距离筛选' : '选择一个中心位置后生效'}</p>
          )}
          {locationError && <p className="form-error-banner" role="alert">{locationError}</p>}
        </section>
        <section className="filter-group">
          <div className="filter-group-label">个人状态</div>
          <div className="filter-chips">
            {PLACE_STATUS_ORDER.map((st) => (
              <button
                key={st}
                type="button"
                className={`ya-chip ${value.status.includes(st) ? 'selected' : ''}`}
                onClick={() => onChange({ ...value, status: toggleItem(value.status, st) })}
              >
                {PLACE_STATUS_LABELS[st]}
              </button>
            ))}
          </div>
        </section>

        <section className="filter-group">
          <div className="filter-group-label">能不能进</div>
          <div className="filter-chips">
            {ACCESS_STATUS_ORDER.map((acc) => (
              <button
                key={acc}
                type="button"
                className={`ya-chip ${value.accessStatus.includes(acc) ? 'selected' : ''}`}
                onClick={() =>
                  onChange({ ...value, accessStatus: toggleItem(value.accessStatus, acc) })
                }
              >
                {ACCESS_STATUS_LABELS[acc]}
              </button>
            ))}
          </div>
        </section>

        <section className="filter-group">
          <div className="filter-group-label">类型</div>
          <div className="filter-chips">
            {filters.categories.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`ya-chip ${value.category.includes(cat) ? 'selected' : ''}`}
                onClick={() => onChange({ ...value, category: toggleItem(value.category, cat) })}
              >
                {cat}
              </button>
            ))}
          </div>
        </section>

        <section className="filter-group">
          <div className="filter-group-label">标签</div>
          {filters.tags.length === 0 ? (
            <div className="filter-empty-note">还没有标签，添加地点后会自动汇总到这里</div>
          ) : (
            <div className="filter-chips">
              {filters.tags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`ya-chip ${value.tag.includes(tag) ? 'selected' : ''}`}
                  onClick={() => onChange({ ...value, tag: toggleItem(value.tag, tag) })}
                >
                  # {tag}
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {isMobile && (
        <div className="filter-mobile-footer">
          <button type="button" className="ya-btn ya-btn-primary" style={{ width: '100%' }} onClick={onClose}>
            查看 {matchedCount} 个结果
          </button>
        </div>
      )}
    </div>
  );

  if (isMobile) {
    return (
      <div className="modal-scrim bottom" onClick={onClose}>
        <div className="mobile-overlay-sheet" onClick={(e) => e.stopPropagation()}>
          {content}
        </div>
      </div>
    );
  }

  return <div className="filter-popover-anchor">{content}</div>;
}
