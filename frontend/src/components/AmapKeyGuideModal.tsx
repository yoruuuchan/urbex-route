import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Check, Copy, ExternalLink, KeyRound, X } from 'lucide-react';
import { GITHUB_REPO_URL, type MapConfig } from '../api/types';
import { GLASS_SPRING } from '../utils/glassOptics';
import { copyTextToClipboard } from '../utils/sharing';

interface AmapKeyGuideModalProps {
  open: boolean;
  isMobile: boolean;
  mapConfig: MapConfig | null;
  onClose: () => void;
}

const ENV_SNIPPET = `URBEX_AMAP_WEB_JS_KEY=你的_Web端_JS_API_Key
URBEX_AMAP_WEB_JS_SECURITY_CODE=你的_Web端_安全密钥_jscode
URBEX_AMAP_WEB_SERVICE_KEY=你的_Web服务_Key`;

export function AmapKeyGuideModal({
  open,
  isMobile,
  mapConfig,
  onClose,
}: AmapKeyGuideModalProps) {
  const [copied, setCopied] = useState(false);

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
            aria-label="高德地图 Key 配置指引"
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
                  <h2 className="am-feedback-title">高德地图 Key 配置指引</h2>
                  <p className="am-feedback-sub">自部署与安卓端用户 3 分钟免费开通</p>
                </div>
              </div>
              <button
                type="button"
                className="am-circle-close"
                data-glass-tier="dew"
                onClick={onClose}
                aria-label="关闭指引"
              >
                <X size={18} strokeWidth={2.2} />
              </button>
            </div>

            <div className="am-key-guide-scroll">
              <div className="am-key-status-row">
                <div className="am-key-status-pill">
                  <span className={`ya-dot ${mapConfig?.sdk ? 'success' : 'warning'}`} />
                  <span>JS 底图：{mapConfig?.sdk ? '已生效' : '未配置'}</span>
                </div>
                <div className="am-key-status-pill">
                  <span className={`ya-dot ${mapConfig?.placeSearchAvailable ? 'success' : 'warning'}`} />
                  <span>POI / 算路：{mapConfig?.placeSearchAvailable ? '已生效' : '未配置'}</span>
                </div>
              </div>

              <ol className="am-key-steps">
                <li>
                  <strong>注册高德开放平台</strong>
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
                  <strong>添加两把 Key</strong>
                  <p>
                    ① 平台选「<strong>Web 端（JS API）</strong>」→ 复制 <code>Key</code> 和{' '}
                    <code>安全密钥 (jscode)</code>（用于矢量、路况、卫星底图）。
                  </p>
                  <p>
                    ② 平台选「<strong>Web 服务</strong>」→ 复制 <code>Key</code>（用于 POI
                    地点搜索、逆地理编码与路线耗时计算）。
                  </p>
                </li>
                <li>
                  <strong>写入服务端 .env 并重启</strong>
                  <div className="am-code-card">
                    <div className="am-code-head">
                      <span>.env 配置模板</span>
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
                <li>
                  <strong>安卓端同步生效</strong>
                  <p>
                    安全密钥由服务端通过 <code>/_AMapService</code> 同源代理注入，不会暴露在公开代码里；只要服务端填好，手机端登录即可直接使用。
                  </p>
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
                <button
                  type="button"
                  className="am-detail-primary-cta compact"
                  onClick={onClose}
                >
                  我知道了
                </button>
              </div>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
