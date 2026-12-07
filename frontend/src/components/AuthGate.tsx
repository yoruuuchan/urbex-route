import { useState, type FormEvent } from 'react';
import { Lock, ArrowRight } from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../api/client';

interface AuthGateProps {
  onAuthenticated: () => void;
}

export function AuthGate({ onAuthenticated }: AuthGateProps) {
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!password.trim() || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.login(password);
      onAuthenticated();
    } catch (err) {
      setError(getFriendlyErrorMessage(err, '验证失败，请重试'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-gate">
      <div className="auth-card ya-surface">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true" />
          <div className="auth-brand-text">
            <span className="auth-wordmark">yoru·akari</span>
            <span className="auth-sub">私人地点地图</span>
          </div>
        </div>

        <p className="auth-lead">输入站点密码，打开你的私人地图与收藏。</p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label className="auth-field-wrap" htmlFor="site-password">
            <Lock size={16} strokeWidth={1.75} className="auth-field-icon" />
            <input
              id="site-password"
              type="password"
              className={`ya-input auth-input ${error ? 'error' : ''}`}
              placeholder="输入站点密码"
              autoComplete="current-password"
              autoFocus
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              disabled={submitting}
            />
          </label>

          {error && (
            <div className="auth-error" role="alert">
              <span className="ya-dot error" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            className="ya-btn ya-btn-primary auth-submit"
            disabled={submitting || !password.trim()}
          >
            {submitting ? (
              <>
                <span className="ya-breathe" style={{ background: 'currentColor' }} />
                <span>验证中</span>
              </>
            ) : (
              <>
                <span>进入地图</span>
                <ArrowRight size={16} strokeWidth={1.75} />
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
