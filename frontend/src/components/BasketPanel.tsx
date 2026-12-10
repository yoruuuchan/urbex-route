import { BookmarkCheck, Map as MapIcon, MapPin, Route, Trash2, X } from 'lucide-react';
import { PLACE_STATUS_LABELS, type Basket } from '../api/types';

interface BasketPanelProps {
  isMobile: boolean;
  basket: Basket;
  onSelectPlace: (placeId: string) => void;
  onRemovePlace: (placeId: string) => void;
  onPlan: () => void;
  onSavedRoutes: () => void;
  onClose: () => void;
}

export function BasketPanel({
  isMobile,
  basket,
  onSelectPlace,
  onRemovePlace,
  onPlan,
  onSavedRoutes,
  onClose,
}: BasketPanelProps) {
  const inner = (
    <div className={`basket-panel ${isMobile ? 'mobile-sheet-body' : 'desktop-side-panel'}`}>
      {isMobile && <div className="sheet-handle" />}
      <div className="basket-head">
        <div>
          <h2 className="basket-title">待规划</h2>
          <p className="basket-sub">
            已选 {basket.count} 个地点 · 按加入顺序排列
          </p>
        </div>
        <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭待规划">
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>

      <div className="basket-scroll">
        {basket.items.length === 0 ? (
          <div className="basket-empty ya-sunken">
            <MapIcon size={24} strokeWidth={1.6} />
            <div className="basket-empty-title">待规划还是空的</div>
            <div className="basket-empty-sub">
              点开地图上的地点先加入待规划，凑齐后再统一排路线。
            </div>
          </div>
        ) : (
          <ol className="basket-list ya-sunken">
            {basket.items.map((item, idx) => (
              <li key={item.id} className="basket-item">
                <span className="basket-index ya-mono">{idx + 1}</span>
                <button
                  type="button"
                  className="basket-item-main"
                  onClick={() => onSelectPlace(item.id)}
                >
                  <div className="basket-thumb">
                    {item.coverImageUrl ? (
                      <img src={item.coverImageUrl} alt={item.name} />
                    ) : (
                      <MapPin size={15} strokeWidth={1.75} />
                    )}
                  </div>
                  <div className="basket-item-info">
                    <div className="basket-item-name">{item.name}</div>
                    <div className="basket-item-sub">
                      {item.category || '未分类'} · {PLACE_STATUS_LABELS[item.status]}
                      {item.address ? ` · ${item.address}` : ''}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  className="ya-icon-btn"
                  onClick={() => onRemovePlace(item.id)}
                  title="移出待规划"
                  aria-label={`将 ${item.name} 移出待规划`}
                >
                  <Trash2 size={15} strokeWidth={1.75} />
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="panel-footer-bar">
        <button
          type="button"
          className="ya-btn ya-btn-primary panel-footer-main"
          onClick={onPlan}
          disabled={!basket.count}
        >
          <Route size={15} strokeWidth={1.85} />
          <span>规划路线</span>
        </button>
        <button type="button" className="ya-btn ya-btn-secondary" onClick={onSavedRoutes}>
          <BookmarkCheck size={15} strokeWidth={1.85} />
          <span>已保存路线</span>
        </button>
      </div>
    </div>
  );

  if (isMobile) {
    return (
      <div className="modal-scrim bottom" onClick={onClose}>
        <div className="mobile-overlay-sheet" onClick={(e) => e.stopPropagation()}>
          {inner}
        </div>
      </div>
    );
  }

  return inner;
}
