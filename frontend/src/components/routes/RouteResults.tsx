import { getRouteIssueMessage } from '../../api/client';
import type { RoutePlan } from '../../api/types';
import { formatDistance } from '../../utils/format';
import { formatRouteDuration } from '../../utils/routes';

interface Props {
  plan: RoutePlan;
  retrying: number | null;
  onRetry: (index: number) => void;
}

export function RouteResults({ plan, retrying, onRetry }: Props) {
  const estimates = plan.legs.flatMap((leg) => leg.estimate ? [leg.estimate] : []);
  const seconds = estimates.reduce((total, estimate) => total + estimate.durationSeconds, 0);
  const meters = estimates.reduce((total, estimate) => total + estimate.distanceMeters, 0);
  const failed = plan.legs.length - estimates.length;

  return (
    <section className="route-results" aria-label="算路结果" aria-live="polite">
      {plan.omittedStopIds.length > 0 &&
        <p className="route-muted">已跳过 {plan.omittedStopIds.length} 个删除的地点</p>}
      {plan.legs.length === 0 ? <p className="route-muted">没有可计算的路段，请添加或替换途经地点</p> : (
        <>
          <div className="route-result-summary ya-sunken">
            <strong>{failed ? '已知路段合计' : '预计总交通时间'}</strong>
            {estimates.length > 0 && <span>{formatRouteDuration(seconds)} · {formatDistance(meters)}</span>}
            <span className="route-muted">已计算 {estimates.length} / {plan.legs.length} 段{failed ? `，另有 ${failed} 段未计算` : ''}</span>
          </div>
          <ol className="route-leg-list">
            {plan.legs.map((leg, index) => (
              <li key={index}>
                <div className="route-grow">
                  <strong>{leg.origin.name} → {leg.destination.name}</strong>
                  {leg.waypoints.length > 0 && (
                    <div className="route-muted">经 {leg.waypoints.map((point) => point.name).join('、')}</div>
                  )}
                  {leg.estimate ? (
                    <div className="route-muted">
                      {formatRouteDuration(leg.estimate.durationSeconds)} · {formatDistance(leg.estimate.distanceMeters)}
                      {leg.estimate.transitLines.length > 0 && ` · ${leg.estimate.transitLines.join(' + ')}`}
                    </div>
                  ) : <div className="route-muted">{leg.issue ? getRouteIssueMessage(leg.issue.code) : '暂未算出路线'}</div>}
                </div>
                {!leg.estimate && (
                  <button type="button" className="ya-btn ya-btn-ghost ya-btn-sm"
                    aria-label={`重试第 ${index + 1} 段`} disabled={retrying !== null} onClick={() => onRetry(index)}>
                    {retrying === index ? '重试中' : '重试'}
                  </button>
                )}
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
