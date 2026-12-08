import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, ExternalLink, KeyRound, Save, X } from 'lucide-react';
import { GITHUB_REPO_URL, type MapConfig } from '../api/types';
import {
  isNativeApp,
  loadLocalAmapConfig,
  saveLocalAmapConfig,
  type PreferredMapEngine,
} from '../local/amapKeys';
import { GLASS_SPRING } from '../utils/glassOptics';
import { copyTextToClipboard } from '../utils/sharing';

interface AmapKeyGuideModalProps {
  open: boolean;
  isMobile: boolean;
  mapConfig: MapConfig | null;
  onConfigSaved?: () => void;
  onClose: () => void;
}

const ENV_SNIPPET = `URBEX_AMAP_WEB_JS_KEY=你的_Web端_JS_API_Key
URBEX_AMAP_WEB_JS_SECURITY_CODE=你的_Web端_安全密钥_jscode
URBEX_AMAP_WEB_SERVICE_KEY=你的_Web服务_Key`;

export function AmapKeyGuideModal({
  open,
  isMobile,
  mapConfig,
  onConfigSaved,
  onClose,
}: AmapKeyGuideModalProps) {
  const [webJsKey, setWebJsKey] = useState('');
  const [securityJsCode, setSecurityJsCode] = useState('');
  const [webServiceKey, setWebServiceKey] = useState('');
  const [preferredEngine, setPreferredEngine] = useState<PreferredMapEngine>('auto');
  const [savedNotice, setSavedNotice] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const cfg = loadLocalAmapConfig();
    setWebJsKey(cfg.webJsKey);
    setSecurityJsCode(cfg.securityJsCode);
    setWebServiceKey(cfg.webServiceKey);
    setPreferredEngine(cfg.preferredEngine);
    setSavedNotice(false);
  }, [open]);

  const handleSave = () => {
    saveLocalAmapConfig({
      webJsKey,
      securityJsCode,
      webServiceKey,
      preferredEngine,
    });
    setSavedNotice(true);
    onConfigSaved?.();
    window.setTimeout(() => {
      setSavedNotice(false);
      onClose();
    }, 650);
  };

  const handleClearKeys = () => {
    setWebJsKey('');
    setSecurityJsCode('');
    setWebServiceKey('');
    setPreferredEngine('auto');
    saveLocalAmapConfig({
      webJsKey: '',
      securityJsCode: '',
      webServiceKey: '',
      preferredEngine: 'auto',
    });
    onConfigSaved?.();
  };

  const handleCopySnippet = async () => {
    const ok = await copyTextToClipboard(ENV_SNIPPET);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={`modal-scrim ${isMobile ? 'bottom' : 'center'}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.section
            className={`am-key-guide-sheet ${isMobile ? 'mobile' : 'desktop'}`}
            aria-label="地图源与高德 Key 配置"
            role="dialog"
            aria-modal="true"
            initial={isMobile ? { y: 48, opacity: 0 } : { scale: 0.96, opacity: 0 }}
            animate={isMobile ? { y: 0, opacity: 1 } : { scale: 1, opacity: 1 }}
            exit={isMobile ? { y: 40, opacity: 0 } : { scale: 0.96, opacity: 0 }}
            transition={GLASS_SPRING}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="am-feedback-head">
              <div className="am-feedback-title-wrap">
                <span className="am-feedback-ico">
                  <KeyRound size={17} strokeWidth={2} />
                </span>
                <div>
                  <h2 className="am-feedback-title">地图源与高德 Key 配置</h2>
                  <p className="am-feedback-sub">默认免费开源真地图 · 填高德 Key 可解锁路况/POI</p>
                </div>
              </div>
              <button
                type="button"
                className="am-circle-close"
                data-glass-tier="dew"
                onClick={onClose}
                aria-label="关闭配置"
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            </div>

            <div className="am-key-guide-scroll">
              <div className="am-key-status-row">
                <div className="am-key-status-pill">
                  <span className={`ya-dot ${mapConfig?.sdk ? 'success' : 'frost'}`} />
                  <span>当前底图：{mapConfig?.sdk ? '高德 2.0' : '开源免费地图（免 Key）'}</span>
                </div>
                <div className="am-key-status-pill">
                  <span
                    className={`ya-dot ${mapConfig?.placeSearchAvailable ? 'success' : 'warning'}`}
                  />
                  <span>POI / 实时算路：{mapConfig?.placeSearchAvailable ? '已启用' : '离线估算'}</span>
                </div>
              </div>

              {/* Interactive local Amap Key form */}
              <div className="am-card am-key-form">
                <div className="am-key-form-head">
                  <strong>本机配置（仅存当前设备）</strong>
                  {(webJsKey || securityJsCode || webServiceKey) && (
                    <button
                      type="button"
                      className="am-link-blue-btn"
                      onClick={handleClearKeys}
                    >
                      清空 Key
                    </button>
                  )}
                </div>

                <label className="am-feedback-field">
                  <span>底图引擎偏好</span>
                  <div className="am-engine-pills">
                    {(
                      [
                        { id: 'auto', label: '自动优先' },
                        { id: 'open', label: '开源免 Key' },
                        { id: 'amap', label: '高德 2.0' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className={`ya-chip ${preferredEngine === opt.id ? 'selected' : ''}`}
                        onClick={() => setPreferredEngine(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </label>

                <label className="am-feedback-field">
                  <span>高德 Web 端（JS API）Key</span>
                  <input
                    type="text"
                    className="ya-input ya-mono"
                    placeholder="用于加载高德矢量 / 实时路况 / 卫星图"
                    value={webJsKey}
                    onChange={(e) => setWebJsKey(e.target.value)}
                  />
                </label>

                <label className="am-feedback-field">
                  <span>高德 Web 端安全密钥（jscode）</span>
                  <input
                    type="password"
                    className="ya-input ya-mono"
                    placeholder="与上方 JS Key 配套的安全密钥"
                    value={securityJsCode}
                    onChange={(e) => setSecurityJsCode(e.target.value)}
                  />
                </label>

                <label className="am-feedback-field">
                  <span>高德 Web 服务 Key（可选）</span>
                  <input
                    type="text"
                    className="ya-input ya-mono"
                    placeholder={
                      isNativeApp()
                        ? '用于高德 POI 搜索、逆地理与精准公交算路'
                        : '安卓 App 内直连生效；网页端无 Key 也可使用离线估算'
                    }
                    value={webServiceKey}
                    onChange={(e) => setWebServiceKey(e.target.value)}
                  />
                </label>

                <button
                  type="button"
                  className="am-detail-primary-cta compact"
                  onClick={handleSave}
                >
                  {savedNotice ? <Check size={16} strokeWidth={2.4} /> : <Save size={15} strokeWidth={2.2} />}
                  <span>{savedNotice ? '已保存，正在应用…' : '保存并立即生效'}</span>
                </button>
              </div>

              <ol className="am-key-steps">
                <li>
                  <strong>如何免费申请高德个人 Key（约 3 分钟）</strong>
                  <p>
                    前往{' '}
                    <a
                      href="https://lbs.amap.com/"
                      target="_blank"
                      rel="noreferrer"
                      className="am-inline-link"
                    >
                      lbs.amap.com <ExternalLink size={12} />
                    </a>{' '}
                    完成免费个人开发者认证，在「我的应用」里新建一个应用。
                  </p>
                </li>
                <li>
                  <strong>在该应用下添加两把 Key</strong>
                  <p>
                    ① 平台选「<strong>Web 端（JS API）</strong>」→ 复制 <code>Key</code> 和{' '}
                    <code>安全密钥 (jscode)</code> 填入上方输入框。
                  </p>
                  <p>
                    ② 平台选「<strong>Web 服务</strong>」→ 复制 <code>Key</code> 填入第三格，解锁高德
                    POI 搜索与实时公交/步行/驾车算路。
                  </p>
                </li>
                <li>
                  <strong>如果你是自部署网页服务端</strong>
                  <div className="am-code-card">
                    <div className="am-code-head">
                      <span>服务端 .env 参考模板</span>
                      <button
                        type="button"
                        className="am-code-copy"
                        onClick={() => void handleCopySnippet()}
                      >
                        {copied ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copied ? '已复制' : '复制'}</span>
                      </button>
                    </div>
                    <pre className="am-code-pre ya-mono">{ENV_SNIPPET}</pre>
                  </div>
                </li>
              </ol>

              <div className="am-key-guide-footer">
                <a
                  href={`${GITHUB_REPO_URL}/blob/main/docs/amap-key-guide.md`}
                  target="_blank"
                  rel="noreferrer"
                  className="am-soft-pill-btn"
                >
                  <span>查看完整图文文档</span>
                  <ExternalLink size={14} strokeWidth={2} />
                </a>
              </div>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
