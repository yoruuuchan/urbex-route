import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileText,
  Image as ImageIcon,
  Moon,
  Share2,
  Sun,
  X,
} from 'lucide-react';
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
import { LiquidSegmented } from '../LiquidSegmented';
import { glassHaptics } from '../../utils/glassHaptics';

interface RouteExportSheetProps {
  isMobile: boolean;
  data: RouteExportData;
  onNotify?: (message: string, tone?: 'ok' | 'info' | 'error') => void;
  onClose: () => void;
}

type ExportTab = 'image' | 'text';

interface RenderedImageState {
  blob: Blob;
  url: string;
  width: number;
  height: number;
  format: RouteCardFormat;
  theme: RouteCardTheme;
}

export function RouteExportSheet({
  isMobile,
  data,
  onNotify,
  onClose,
}: RouteExportSheetProps) {
  const [tab, setTab] = useState<ExportTab>('image');
  const [format, setFormat] = useState<RouteCardFormat>('png');
  const [cardTheme, setCardTheme] = useState<RouteCardTheme>(() => getActiveCardTheme());
  const [rendered, setRendered] = useState<RenderedImageState | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState('');
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [busyAction, setBusyAction] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  const formattedText = useMemo(() => formatRouteExportText(data), [data]);
  const mimeType = format === 'jpg' ? 'image/jpeg' : 'image/png';
  const fileShareSupported = useMemo(() => canNativeShareFiles(mimeType), [mimeType]);
  const textShareSupported = useMemo(() => canNativeShareText(), []);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        window.clearTimeout(copiedTimerRef.current);
      }
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    let cancelled = false;
    setRendering(true);
    setRenderError('');

    renderRouteCardBlob(data, { format, theme: cardTheme })
      .then(({ blob, width, height }) => {
        if (cancelled) return;
        const nextUrl = URL.createObjectURL(blob);
        if (activeUrlRef.current) {
          URL.revokeObjectURL(activeUrlRef.current);
        }
        activeUrlRef.current = nextUrl;
        setRendered({
          blob,
          url: nextUrl,
          width,
          height,
          format,
          theme: cardTheme,
        });
      })
      .catch(() => {
        if (!cancelled) {
          setRenderError('行程卡片生成失败，请重试');
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [data, format, cardTheme]);

  const ensureCurrentBlob = async (): Promise<Blob> => {
    if (rendered && rendered.format === format && rendered.theme === cardTheme) {
      return rendered.blob;
    }
    const fresh = await renderRouteCardBlob(data, { format, theme: cardTheme });
    return fresh.blob;
  };

  const handleCopyText = async () => {
    setBusyAction(true);
    try {
      const ok = await copyTextToClipboard(formattedText);
      if (ok) {
        setCopied(true);
        glassHaptics.confirm();
        setFeedback('已复制行程文字到剪贴板');
        onNotify?.('已复制行程文字', 'ok');
        if (copiedTimerRef.current !== null) {
          window.clearTimeout(copiedTimerRef.current);
        }
        copiedTimerRef.current = window.setTimeout(() => setCopied(false), 2000);
      } else {
        glassHaptics.reject();
        setFeedback('复制失败，请手动选中上方文字复制');
        onNotify?.('无法写入剪贴板，请手动复制', 'error');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleNativeShareText = async () => {
    setBusyAction(true);
    try {
      const msg = await shareTextNative(
        data.title,
        formattedText,
        buildRouteExportFileName(data, 'txt'),
      );
      if (msg) {
        glassHaptics.confirm();
        setFeedback(msg);
        onNotify?.(msg, 'ok');
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveImage = async () => {
    setBusyAction(true);
    try {
      const blob = await ensureCurrentBlob();
      const fileName = buildRouteExportFileName(data, format);
      downloadBlob(blob, fileName);
      glassHaptics.confirm();
      const msg = `已保存 ${format.toUpperCase()} 行程卡片`;
      setFeedback(msg);
      onNotify?.(msg, 'ok');
    } catch {
      glassHaptics.reject();
      setFeedback('图片保存失败，请重试');
      onNotify?.('图片保存失败', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const handleShareImage = async () => {
    setBusyAction(true);
    try {
      const blob = await ensureCurrentBlob();
      const fileName = buildRouteExportFileName(data, format);
      const msg = await shareImageFile(blob, fileName, data.title);
      if (msg) {
        glassHaptics.confirm();
        setFeedback(msg);
        onNotify?.(msg, 'ok');
      }
    } catch {
      glassHaptics.reject();
      setFeedback('图片分享失败，已改用保存下载');
      onNotify?.('图片分享失败，请改用保存图片', 'error');
    } finally {
      setBusyAction(false);
    }
  };

  const subtitleParts = [
    data.title,
    data.modeLabel,
    `共 ${data.stops.length} 站`,
    data.summary ? data.summary.durationText : '未算路草稿',
  ];

  const sheetBody = (
    <div
      className={`route-export-sheet ya-surface ${isMobile ? 'mobile' : 'desktop'}`}
      role="dialog"
      aria-label="导出路线清单"
      aria-modal="true"
      onClick={(event) => event.stopPropagation()}
    >
      {isMobile && <div className="sheet-handle" />}

      <div className="route-export-head">
        <div className="route-export-titles">
          <h3 className="route-export-title">导出路线清单</h3>
          <p className="route-export-sub">{subtitleParts.join(' · ')}</p>
        </div>
        <button
          type="button"
          className="ya-icon-btn"
          onClick={onClose}
          aria-label="关闭导出窗口"
        >
          <X size={18} strokeWidth={1.75} />
        </button>
      </div>

      <div className="route-export-tabs">
        <LiquidSegmented
          className="ya-sunken"
          ariaLabel="导出格式"
          value={tab}
          onChange={setTab}
          options={[
            {
              value: 'image',
              label: (
                <>
                  <ImageIcon size={14} strokeWidth={1.85} />
                  <span>行程图片</span>
                </>
              ),
            },
            {
              value: 'text',
              label: (
                <>
                  <FileText size={14} strokeWidth={1.85} />
                  <span>文字清单</span>
                </>
              ),
            },
          ]}
        />
      </div>

      <div className="route-export-body">
        {tab === 'image' ? (
          <>
            <div className="route-export-options">
              <div className="route-export-opt-group" role="group" aria-label="图片格式">
                <button
                  type="button"
                  className={`ya-chip ${format === 'png' ? 'active' : ''}`}
                  aria-pressed={format === 'png'}
                  onClick={() => setFormat('png')}
                >
                  PNG
                </button>
                <button
                  type="button"
                  className={`ya-chip ${format === 'jpg' ? 'active' : ''}`}
                  aria-pressed={format === 'jpg'}
                  onClick={() => setFormat('jpg')}
                >
                  JPG
                </button>
              </div>

              <div className="route-export-opt-group" role="group" aria-label="卡片主题">
                <button
                  type="button"
                  className={`ya-chip ${cardTheme === 'akari' ? 'active' : ''}`}
                  aria-pressed={cardTheme === 'akari'}
                  onClick={() => setCardTheme('akari')}
                >
                  <Sun size={12} strokeWidth={1.9} />
                  <span>浅色</span>
                </button>
                <button
                  type="button"
                  className={`ya-chip ${cardTheme === 'yoru' ? 'active' : ''}`}
                  aria-pressed={cardTheme === 'yoru'}
                  onClick={() => setCardTheme('yoru')}
                >
                  <Moon size={12} strokeWidth={1.9} />
                  <span>深色</span>
                </button>
              </div>
            </div>

            <div className="route-export-preview-well ya-sunken">
              {renderError ? (
                <div className="route-export-placeholder">{renderError}</div>
              ) : rendered ? (
                <img
                  className="route-export-preview-img"
                  src={rendered.url}
                  alt={`${data.title} 竖版行程卡片预览`}
                />
              ) : (
                <div className="route-export-placeholder" role="status">
                  <span className="ya-breathe" />
                  <span>正在生成行程卡片…</span>
                </div>
              )}
            </div>

            <div className="route-export-meta-row">
              <span className="route-export-hint">
                仅包含站序与交通估算，不含私人备注和定位历史
              </span>
              {rendered && (
                <span className="route-export-dims ya-mono">
                  {rendered.width} × {rendered.height} · {rendered.format.toUpperCase()}
                </span>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="route-export-text-well ya-sunken">
              <pre className="route-export-text-pre">{formattedText}</pre>
            </div>
            <p className="route-export-hint">
              已附各站高德地图链接，对方点击即可在地图查看位置
            </p>
          </>
        )}

        {feedback && (
          <p className="route-export-feedback" role="status">
            {feedback}
          </p>
        )}
      </div>

      <div className="route-export-footer">
        {tab === 'image' ? (
          <>
            <button
              type="button"
              className="ya-btn ya-btn-primary route-export-main-btn"
              disabled={rendering || busyAction || !rendered}
              onClick={() => void handleSaveImage()}
            >
              <Download size={15} strokeWidth={1.85} />
              <span>保存 {format.toUpperCase()}</span>
            </button>
            {fileShareSupported && (
              <button
                type="button"
                className="ya-btn ya-btn-secondary"
                disabled={rendering || busyAction || !rendered}
                onClick={() => void handleShareImage()}
              >
                <Share2 size={15} strokeWidth={1.85} />
                <span>转发</span>
              </button>
            )}
            <button
              type="button"
              className="ya-btn ya-btn-secondary"
              disabled={busyAction}
              onClick={() => void handleCopyText()}
            >
              {copied ? <Check size={15} strokeWidth={2.2} /> : <Copy size={15} strokeWidth={1.85} />}
              <span>{copied ? '已复制' : '复制文字'}</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className="ya-btn ya-btn-primary route-export-main-btn"
              disabled={busyAction}
              onClick={() => void handleCopyText()}
            >
              {copied ? <Check size={15} strokeWidth={2.2} /> : <Copy size={15} strokeWidth={1.85} />}
              <span>{copied ? '复制成功' : '复制文字'}</span>
            </button>
            {textShareSupported && (
              <button
                type="button"
                className="ya-btn ya-btn-secondary"
                disabled={busyAction}
                onClick={() => void handleNativeShareText()}
              >
                <Share2 size={15} strokeWidth={1.85} />
                <span>系统分享</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <div
      className={`modal-scrim export-modal-scrim ${isMobile ? 'bottom' : 'center'}`}
      onClick={onClose}
    >
      {sheetBody}
    </div>
  );
}
