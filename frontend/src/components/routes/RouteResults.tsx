import { AlertTriangle, Clock, RotateCcw } from 'lucide-react';
import { getRouteIssueMessage } from '../../api/client';
import type { RoutePlan } from '../../api/types';
import { formatDistance } from '../../utils/format';
import { formatRouteDuration } from '../../utils/routes';

interface Props {
  plan: RoutePlan;
  retrying: number | null;
  onRetry: (index: number) => void;
  onFocusCoordinate?: (lng: number, lat: number) => void;
}

export function RouteResults({ plan, retrying, onRetry, onFocusCoordinate }: Props) {
  const estimates = plan.legs.flatMap((leg) => (leg.estimate ? [leg.estimate] : []));
  const seconds = estimates.reduce((total, estimate) => total + estimate.durationSeconds, 0);
  const meters = estimates.reduce((total, estimate) => total + estimate.distanceMeters, 0);
  const failed = plan.legs.length - estimates.length;
  const allOk = plan.legs.length > 0 && failed === 0;

  return (
    <section className="route-results" aria-label="算路结果" aria-live="polite">
      {plan.omittedStopIds.length > 0 && (
        <div className="route-omitted-banner">
          <AlertTriangle size={14} strokeWidth={2} />
          <span>已自动跳过 {plan.omittedStopIds.length} 个已删除的地点</span>
        </div>
      )}

      {plan.legs.length === 0 ? (
        <div className="route-empty-well ya-sunken">
          <span>没有可计算的路段，请添加或替换途经地点</span>
        </div>
      ) : (
        <>
          {/* Decision summary card */}
          <div className="route-result-summary ya-sunken">
            <div className="route-summary-top">
              <span className="route-summary-label">
                <Clock size={14} strokeWidth={1.85} />
                <span>{failed ? '已知路段合计' : '预计总交通时间'}</span>
              </span>
              <span className={`ya-badge ${allOk ? 'success' : 'warning'}`}>
                已计算 {estimates.length} / {plan.legs.length} 段
              </span>
            </div>

            {estimates.length > 0 ? (
              <div className="route-summary-metrics">
                <strong className="route-summary-duration">{formatRouteDuration(seconds)}</strong>
                <span className="route-summary-distance ya-mono">总程 {formatDistance(meters)}</span>
              </div>
            ) : (
              <div className="route-summary-empty">暂未算出任何路段，可单独重试下方路段</div>
            )}

            {failed > 0 && (
              <p className="route-summary-warn">
                另有 {failed} 段未算出，不影响其余路段参考
              </p>
            )}
          </div>

          {/* Real vertical timeline rail (yoru-and-akari convention) */}
          <ol className="route-leg-rail">
            {plan.legs.map((leg, index) => {
              const hasEstimate = Boolean(leg.estimate);
              const isRetrying = retrying === index;
              const destCoord = leg.destination.amapCoordinate;
              return (
                <li
                  key={`${leg.origin.name}-${leg.destination.name}-${index}`}
                  className={`route-leg-node ${hasEstimate ? 'ok' : 'failed'}`}
                >
                  <span
                    className={`route-leg-dot ${hasEstimate ? 'primary' : 'warning'}`}
                    aria-hidden="true"
                  />
                  <div className="route-leg-card">
                    <div className="route-leg-head">
                      {destCoord && onFocusCoordinate ? (
                        <button
                          type="button"
                          className="route-leg-title-btn"
                          onClick={() => onFocusCoordinate(destCoord.lng, destCoord.lat)}
                          title={`在地图定位「${leg.destination.name}」`}
                        >
                          <span>{leg.origin.name}</span>
                          <span className="route-leg-arrow">→</span>
                          <span>{leg.destination.name}</span>
                        </button>
                      ) : (
                        <div className="route-leg-title">
                          <span>{leg.origin.name}</span>
                          <span className="route-leg-arrow">→</span>
                          <span>{leg.destination.name}</span>
                        </div>
                      )}

                      {leg.estimate && (
                        <span className="route-leg-time ya-mono">
                          {formatRouteDuration(leg.estimate.durationSeconds)}
                        </span>
                      )}
                    </div>

                    {leg.waypoints.length > 0 && (
                      <div className="route-leg-waypoints">
                        经 {leg.waypoints.map((point) => point.name).join(' → ')}
                      </div>
                    )}

                    {leg.estimate ? (
                      <div className="route-leg-meta">
                        <span className="ya-mono">{formatDistance(leg.estimate.distanceMeters)}</span>
                        {leg.estimate.transitLines.length > 0 && (
                          <div className="route-transit-chips">
                            {leg.estimate.transitLines.map((line, i) => (
                              <span key={`${line}-${i}`} className="route-transit-chip">
                                {line}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="route-leg-error-row">
                        <span className="route-leg-issue">
                          <AlertTriangle size={13} strokeWidth={2} />
                          <span>
                            {leg.issue ? getRouteIssueMessage(leg.issue.code) : '暂时没有算出路线'}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="ya-btn ya-btn-secondary ya-btn-sm"
                          aria-label={`重试第 ${index + 1} 段`}
                          disabled={retrying !== null}
                          onClick={() => onRetry(index)}
                        >
                          {isRetrying ? (
                            <span className="ya-breathe" />
                          ) : (
                            <RotateCcw size={13} strokeWidth={1.85} />
                          )}
                          <span>{isRetrying ? '重试中…' : '重试'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </section>
  );
}
