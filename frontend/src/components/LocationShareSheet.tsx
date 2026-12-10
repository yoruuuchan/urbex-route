import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Share2 } from 'lucide-react';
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
import { glassHaptics } from '../utils/glassHaptics';
import { ShareCardImageOptions, ShareCardSheet } from './ShareCardSheet';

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
      glassHaptics.confirm();
      onNotify?.(`已保存 ${format.toUpperCase()} 位置卡片`, 'ok');
    } catch {
      glassHaptics.reject();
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
      if (msg) {
        glassHaptics.confirm();
        onNotify?.(msg, 'ok');
      }
    } catch {
      glassHaptics.reject();
      onNotify?.('系统分享不可用，可点击「保存图片」导出', 'info');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <ShareCardSheet
      open={data !== null}
      isMobile={isMobile}
      title="分享位置图片"
      closeLabel="关闭位置卡片预览"
      onClose={onClose}
    >
      {data && (
        <>
          <div className="am-share-card-body">
            <ShareCardImageOptions
              theme={cardTheme}
              format={format}
              onThemeChange={setCardTheme}
              onFormatChange={setFormat}
            />
            <div className="am-share-card-preview">
              {renderError ? (
                <p className="form-error-banner" role="alert">{renderError}</p>
              ) : rendered ? (
                <img
                  src={rendered.url}
                  alt={`${data.title} 位置卡片预览`}
                  className="am-share-card-image"
                />
              ) : (
                <div className="am-share-card-placeholder" role="status">
                  <span className="ya-breathe" />
                  <span>正在生成高清位置卡片…</span>
                </div>
              )}
            </div>
          </div>

          <div className="am-share-card-actions">
            <button
              type="button"
              className={`am-share-card-button ${fileShareSupported ? 'secondary' : 'primary'}`}
              disabled={rendering || busyAction || !rendered}
              onClick={() => void handleSave()}
            >
              <Download size={16} strokeWidth={2.1} />
              <span>{fileShareSupported ? '保存图片' : `保存位置卡片 (${format.toUpperCase()})`}</span>
            </button>
            {fileShareSupported && (
              <button
                type="button"
                className="am-share-card-button primary"
                disabled={rendering || busyAction || !rendered}
                onClick={() => void handleShare()}
              >
                <Share2 size={16} strokeWidth={2.1} />
                <span>分享图片</span>
              </button>
            )}
          </div>
        </>
      )}
    </ShareCardSheet>
  );
}
