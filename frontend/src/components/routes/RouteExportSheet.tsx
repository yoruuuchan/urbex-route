import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileText, Image as ImageIcon, Share2 } from 'lucide-react';
import {
  getActiveCardTheme,
  renderRouteCardBlob,
  type RouteCardFormat,
  type RouteCardTheme,
} from '../../utils/routeCardCanvas';
import {
  buildRouteExportFileName,
  formatRouteExportText,
  type RouteExportData,
} from '../../utils/routeExport';
import {
  canNativeShareFiles,
  canNativeShareText,
  copyTextToClipboard,
  downloadBlob,
  shareImageFile,
  shareTextNative,
} from '../../utils/sharing';
import { glassHaptics } from '../../utils/glassHaptics';
import { LiquidGlassSegmented } from '../glass/LiquidGlassSegmented';
import { ShareCardImageOptions, ShareCardSheet } from '../ShareCardSheet';

interface RouteExportSheetProps {
  isMobile: boolean;
  data: RouteExportData | null;
  loading?: boolean;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onClose: () => void;
}

type ExportTab = 'image' | 'text';

interface RenderedImage {
  data: RouteExportData;
  blob: Blob;
  url: string;
  format: RouteCardFormat;
  theme: RouteCardTheme;
}

export function RouteExportSheet({ isMobile, data, loading, onNotify, onClose }: RouteExportSheetProps) {
  return (
    <ShareCardSheet
      open={data !== null || Boolean(loading)}
      isMobile={isMobile}
      title="导出路线清单"
      closeLabel="关闭导出窗口"
      className="am-route-share-sheet"
      onClose={onClose}
    >
      {data ? (
        <RouteExportContent data={data} onNotify={onNotify} />
      ) : (
        <div className="am-share-card-body">
          <div className="am-share-card-placeholder" role="status">
            <span className="ya-breathe" aria-hidden="true" />
            <span>正在读取路线…</span>
          </div>
        </div>
      )}
    </ShareCardSheet>
  );
}

function RouteExportContent({
  data,
  onNotify,
}: {
  data: RouteExportData;
  onNotify: RouteExportSheetProps['onNotify'];
}) {
  const [tab, setTab] = useState<ExportTab>('image');
  const [format, setFormat] = useState<RouteCardFormat>('png');
  const [cardTheme, setCardTheme] = useState<RouteCardTheme>(getActiveCardTheme);
  const [rendered, setRendered] = useState<RenderedImage | null>(null);
  const [renderError, setRenderError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const copiedTimer = useRef<number | null>(null);
  const activeUrl = useRef<string | null>(null);

  const formattedText = useMemo(() => formatRouteExportText(data), [data]);
  const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const fileShareSupported = useMemo(() => canNativeShareFiles(mimeType), [mimeType]);
  const textShareSupported = useMemo(canNativeShareText, []);
  const currentImage =
    rendered?.data === data && rendered.format === format && rendered.theme === cardTheme
      ? rendered
      : null;

  useEffect(() => {
    return () => {
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setRenderError(false);
    renderRouteCardBlob(data, { format, theme: cardTheme })
      .then(({ blob }) => {
        if (cancelled) return;
        const url = URL.createObjectURL(blob);
        if (activeUrl.current) URL.revokeObjectURL(activeUrl.current);
        activeUrl.current = url;
        setRendered({ data, blob, url, format, theme: cardTheme });
      })
      .catch(() => {
        if (!cancelled) setRenderError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [data, format, cardTheme]);

  const handleCopyText = async () => {
    setBusyAction(true);
    try {
      const ok = await copyTextToClipboard(formattedText);
      if (!ok) {
        glassHaptics.reject();
        onNotify?.('无法写入剪贴板，可选中文字手动复制', 'error');
        return;
      }
      setCopied(true);
      glassHaptics.confirm();
      onNotify?.('已复制行程文字', 'ok');
      if (copiedTimer.current !== null) window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(false), 2000);
    } finally {
      setBusyAction(false);
    }
  };

  const handleNativeShareText = async () => {
    setBusyAction(true);
    try {
      const message = await shareTextNative(
        data.title,
        formattedText,
        buildRouteExportFileName(data, 'txt'),
      );
      if (message) {
        glassHaptics.confirm();
        onNotify?.(message, 'ok');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveImage = () => {
    if (!currentImage) return;
    try {
      downloadBlob(currentImage.blob, buildRouteExportFileName(data, format));
      glassHaptics.confirm();
      onNotify?.('已保存行程卡片', 'ok');
    } catch {
      glassHaptics.reject();
      onNotify?.('图片保存失败，请重试', 'error');
    }
  };

  const handleShareImage = async () => {
    if (!currentImage) return;
    setBusyAction(true);
    try {
      const fileName = buildRouteExportFileName(data, format);
      const message = await shareImageFile(currentImage.blob, fileName, data.title);
      if (message) {
        glassHaptics.confirm();
        onNotify?.(message, 'ok');
      }
    } catch {
      glassHaptics.reject();
      onNotify?.('图片分享失败，请改用保存图片', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <>
      <div className="am-route-share-tabs">
        <LiquidGlassSegmented<ExportTab>
          ariaLabel="导出格式"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'image',
              label: <><ImageIcon size={15} strokeWidth={2} /><span>行程图片</span></>,
            },
            {
              value: 'text',
              label: <><FileText size={15} strokeWidth={2} /><span>文字清单</span></>,
            },
          ]}
        />
      </div>

      <div className="am-share-card-body" key={tab}>
        {tab === 'image' ? (
          <>
            <ShareCardImageOptions
              theme={cardTheme}
              format={format}
              onThemeChange={setCardTheme}
              onFormatChange={setFormat}
            />
            <div className="am-share-card-preview">
              {renderError ? (
                <p className="form-error-banner" role="alert">行程卡片生成失败，请重试</p>
              ) : rendered ? (
                <img
                  className="am-share-card-image"
                  src={rendered.url}
                  alt={`${data.title} 行程卡片预览`}
                />
              ) : (
                <div className="am-share-card-placeholder" role="status">
                  <span className="ya-breathe" aria-hidden="true" />
                  <span>正在生成行程卡片…</span>
                </div>
              )}
            </div>
          </>
        ) : (
          <pre className="am-route-share-text">{formattedText}</pre>
        )}
      </div>

      <div className="am-share-card-actions">
        {tab === 'image' ? (
          <>
            <button
              type="button"
              className={`am-share-card-button ${fileShareSupported ? 'secondary' : 'primary'}`}
              disabled={!currentImage || busyAction}
              onClick={handleSaveImage}
            >
              <Download size={16} strokeWidth={2.1} />
              <span>{fileShareSupported ? '保存图片' : `保存行程卡片 (${format.toUpperCase()})`}</span>
            </button>
            {fileShareSupported && (
              <button
                type="button"
                className="am-share-card-button primary"
                disabled={!currentImage || busyAction}
                onClick={() => void handleShareImage()}
              >
                <Share2 size={16} strokeWidth={2.1} />
                <span>分享图片</span>
              </button>
            )}
          </>
        ) : (
          <>
            <button
              type="button"
              className="am-share-card-button primary"
              disabled={busyAction}
              onClick={() => void handleCopyText()}
            >
              {copied ? <Check size={16} strokeWidth={2.2} /> : <Copy size={16} strokeWidth={2.1} />}
              <span>{copied ? '已复制' : '复制文字'}</span>
            </button>
            {textShareSupported && (
              <button
                type="button"
                className="am-share-card-button secondary"
                disabled={busyAction}
                onClick={() => void handleNativeShareText()}
              >
                <Share2 size={16} strokeWidth={2.1} />
                <span>系统分享</span>
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}
