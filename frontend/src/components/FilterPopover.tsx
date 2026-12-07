import { RotateCcw, X } from 'lucide-react';
import {
  ACCESS_STATUS_LABELS,
  ACCESS_STATUS_ORDER,
  PLACE_STATUS_LABELS,
  PLACE_STATUS_ORDER,
  type AccessStatus,
  type PlaceFilters,
  type PlaceStatus,
} from '../api/types';

export interface ActiveFilters {
  status: PlaceStatus[];
  category: string[];
  tag: string[];
  accessStatus: AccessStatus[];
}

interface FilterPopoverProps {
  isMobile: boolean;
  filters: PlaceFilters;
  value: ActiveFilters;
  matchedCount: number;
  onChange: (next: ActiveFilters) => void;
  onReset: () => void;
  onClose: () => void;
}

function toggleItem<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

export function FilterPopover({
  isMobile,
  filters,
  value,
  matchedCount,
  onChange,
  onReset,
  onClose,
}: FilterPopoverProps) {
  const totalSelected =
    value.status.length +
    value.category.length +
    value.tag.length +
    value.accessStatus.length;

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
            <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm" onClick={onReset}>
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
