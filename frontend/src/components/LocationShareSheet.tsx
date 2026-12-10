import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, Moon, Share2, Sun, X } from 'lucide-react';
import { LiquidGlassSegmented } from './glass/LiquidGlassSegmented';
import { GLASS_SPRING } from '../utils/glassOptics';
import {
  buildLocationCardFileName,
  renderLocationCardBlob,
  type LocationCardData,
} from '../utils/locationCardCanvas';
import {
  getActiveCardTheme,
  type RouteCardFormat,
  type RouteCardTheme,
} from '../utils/routeCardCanvas';
import { canNativeShareFiles, downloadBlob, shareImageFile } from '../utils/sharing';

interface LocationShareSheetProps {
  isMobile: boolean;
  data: LocationCardData | null;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onClose: () => void;
}

interface RenderedState {
  blob: Blob;
  url: string;
  format: RouteCardFormat;
  theme: RouteCardTheme;
}

export function LocationShareSheet({
  isMobile,
  data,
  onNotify,
  onClose,
}: LocationShareSheetProps) {
  const [format, setFormat] = useState<RouteCardFormat>('png');
  const [cardTheme, setCardTheme] = useState<RouteCardTheme>(() => getActiveCardTheme());
  const [rendered, setRendered] = useState<RenderedState | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const activeUrlRef = useRef<string | null>(null);

  const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const fileShareSupported = useMemo(() => canNativeShareFiles(mimeType), [mimeType]);

  useEffect(() => {
    if (data) {
      setCardTheme(getActiveCardTheme());
    }
  }, [data]);

  useEffect(() => {
    return () => {
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!data) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [data, onClose]);

  useEffect(() => {
    if (!data) {
      setRendered(null);
      return;
    }
    let cancelled = false;
    setRendering(true);
    setRenderError('');

    renderLocationCardBlob(data, { format, theme: cardTheme })
      .then(({ blob }) => {
        if (cancelled) return;
        const nextUrl = URL.createObjectURL(blob);
        if (activeUrlRef.current) {
          URL.revokeObjectURL(activeUrlRef.current);
        }
        activeUrlRef.current = nextUrl;
        setRendered({ blob, url: nextUrl, format, theme: cardTheme });
      })
      .catch(() => {
        if (!cancelled) setRenderError('位置卡片生成失败，请重试');
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [data, format, cardTheme]);

  const ensureBlob = async (): Promise<Blob | null> => {
    if (!data) return null;
    if (rendered && rendered.format === format && rendered.theme === cardTheme) {
      return rendered.blob;
    }
    const fresh = await renderLocationCardBlob(data, { format, theme: cardTheme });
    return fresh.blob;
  };

  const handleSave = async () => {
    if (!data || busyAction) return;
    setBusyAction(true);
    try {
      const blob = await ensureBlob();
      if (!blob) return;
      downloadBlob(blob, buildLocationCardFileName(data, format));
      onNotify?.(`已保存 ${format.toUpperCase()} 位置卡片`, 'ok');
    } catch {
      onNotify?.('保存图片失败，请重试', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleShare = async () => {
    if (!data || busyAction) return;
    setBusyAction(true);
    try {
      const blob = await ensureBlob();
      if (!blob) return;
      const msg = await shareImageFile(blob, buildLocationCardFileName(data, format), data.title);
      if (msg) onNotify?.(msg, 'ok');
    } catch {
      onNotify?.('系统分享不可用，可点击「保存图片」导出', 'info');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <AnimatePresence>
      {data && (
        <motion.div
          className={`modal-scrim ${isMobile ? 'bottom' : 'center'}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.section
            className={`am-loc-share-sheet ${isMobile ? 'mobile' : 'desktop'}`}
            role="dialog"
            aria-modal="true"
            aria-label="分享位置图片"
            initial={isMobile ? { y: 48, opacity: 0 } : { scale: 0.96, opacity: 0 }}
            animate={isMobile ? { y: 0, opacity: 1 } : { scale: 1, opacity: 1 }}
            exit={isMobile ? { y: 40, opacity: 0 } : { scale: 0.96, opacity: 0 }}
            transition={GLASS_SPRING}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="am-sheet-modal-head">
              <div className="am-sheet-modal-title">
                <h3>分享位置图片</h3>
              </div>
              <button
                type="button"
                className="am-circle-close"
                data-glass-tier="dew"
                onClick={onClose}
                aria-label="关闭位置卡片预览"
              >
                <X size={17} strokeWidth={2.2} />
              </button>
            </div>

            <div className="am-loc-share-scroll">
              <div className="am-loc-share-controls">
                <LiquidGlassSegmented<RouteCardTheme>
                  ariaLabel="卡片主题"
                  value={cardTheme}
                  onChange={setCardTheme}
                  options={[
                    {
                      value: 'akari',
                      label: (
                        <>
                          <Sun size={13} strokeWidth={2.1} />
                          <span>浅色</span>
                        </>
                      ),
                    },
                    {
                      value: 'yoru',
                      label: (
                        <>
                          <Moon size={13} strokeWidth={2.1} />
                          <span>深色</span>
                        </>
                      ),
                    },
                  ]}
                />

                <LiquidGlassSegmented<RouteCardFormat>
                  ariaLabel="图片格式"
                  value={format}
                  onChange={setFormat}
                  options={[
                    { value: 'png', label: 'PNG' },
                    { value: 'jpg', label: 'JPG' },
                  ]}
                />
              </div>

              <div className="am-loc-share-preview">
                {renderError ? (
                  <p className="form-error-banner" role="alert">
                    {renderError}
                  </p>
                ) : rendered ? (
                  <img
                    src={rendered.url}
                    alt={`${data.title} 位置卡片预览`}
                    className="am-loc-share-img"
                  />
                ) : (
                  <div className="am-loc-share-loading" role="status">
                    <span className="ya-breathe" />
                    <span>正在生成高清位置卡片…</span>
                  </div>
                )}
              </div>
            </div>

            <div className="am-loc-share-actions">
              {fileShareSupported ? (
                <>
                  <button
                    type="button"
                    className="am-loc-share-btn secondary"
                    disabled={rendering || busyAction || !rendered}
                    onClick={() => void handleSave()}
                  >
                    <Download size={16} strokeWidth={2.1} />
                    <span>保存图片</span>
                  </button>
                  <button
                    type="button"
                    className="am-loc-share-btn primary"
                    disabled={rendering || busyAction || !rendered}
                    onClick={() => void handleShare()}
                  >
                    <Share2 size={16} strokeWidth={2.1} />
                    <span>分享图片</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="am-loc-share-btn primary"
                  disabled={rendering || busyAction || !rendered}
                  onClick={() => void handleSave()}
                >
                  <Download size={16} strokeWidth={2.1} />
                  <span>保存位置卡片 ({format.toUpperCase()})</span>
                </button>
              )}
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
