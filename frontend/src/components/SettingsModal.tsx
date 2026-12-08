import { useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Compass,
  Download,
  FolderOpen,
  KeyRound,
  LogOut,
  MessageSquareWarning,
  Moon,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { ApiClientError, api, getFriendlyErrorMessage } from '../api/client';
import type { BackupSummary, MapConfig } from '../api/types';
import { formatTimestamp } from '../utils/format';
import { LiquidSegmented } from './LiquidSegmented';
import type { LibrarySection } from './LibraryPanel';

interface SettingsModalProps {
  theme: 'akari' | 'yoru';
  onThemeChange: (next: 'akari' | 'yoru') => void;
  mapConfig: MapConfig | null;
  onRestored: () => Promise<void>;
  onOpenLibrary: (section: LibrarySection) => void;
  onGeoJsonImported: () => Promise<void>;
  onOpenKeyGuide?: () => void;
  onOpenFeedback?: () => void;
  onLogout: () => Promise<void>;
  onClose: () => void;
}

export function SettingsModal({
  theme,
  onThemeChange,
  mapConfig,
  onRestored,
  onOpenLibrary,
  onGeoJsonImported,
  onOpenKeyGuide,
  onOpenFeedback,
  onLogout,
  onClose,
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const geoJsonInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [geoJsonFeedback, setGeoJsonFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<BackupSummary | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSelectedFile(file);
    setValidation(null);
    setBackupError(null);
    setConfirmOverwrite(false);
    setRestoreSuccess(null);
    setValidating(true);

    try {
      const summary = await api.validateBackup(file);
      setValidation(summary);
    } catch (err) {
      setBackupError(getFriendlyErrorMessage(err, '备份包校验失败'));
    } finally {
      setValidating(false);
    }
  };

  const handleRestore = async () => {
    if (!selectedFile || !validation || !confirmOverwrite || restoring) return;
    setRestoring(true);
    setBackupError(null);
    try {
      const result = await api.restoreBackup(selectedFile, validation.sha256);
      await onRestored();
      setRestoreSuccess(
        `已恢复 ${result.places} 个地点、${result.images} 张图片、${result.basketItems} 个清单项、${result.savedRoutes} 条路线、${result.collections} 个合集和 ${result.departurePoints} 个常用出发点`,
      );
      setValidation(null);
      setSelectedFile(null);
      setConfirmOverwrite(false);
    } catch (err) {
      setBackupError(getFriendlyErrorMessage(err, '恢复备份失败'));
    } finally {
      setRestoring(false);
    }
  };

  const handleGeoJsonExport = async () => {
    setExporting(true);
    setGeoJsonFeedback(null);
    try {
      const blob = await api.exportGeoJson();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'urbex-places.geojson';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      const message = err instanceof ApiClientError && err.status === 413
        ? '地点资料超过 GeoJSON 导出上限，可导出完整 ZIP'
        : getFriendlyErrorMessage(err, 'GeoJSON 导出失败');
      setGeoJsonFeedback({ message, error: true });
    } finally {
      setExporting(false);
    }
  };

  const handleGeoJsonImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setGeoJsonFeedback(null);
    if (file.size > 16 * 1024 * 1024) {
      setGeoJsonFeedback({ message: 'GeoJSON 文件上限为 16 MiB', error: true });
      return;
    }

    setImporting(true);
    try {
      const document: unknown = JSON.parse(await file.text());
      const result = await api.importGeoJson(document);
      setGeoJsonFeedback({ message: `已导入 ${result.created} 个地点，跳过 ${result.skipped} 个重复地点`, error: false });
      await onGeoJsonImported();
    } catch (err) {
      setGeoJsonFeedback({
        message: err instanceof SyntaxError ? '文件内容不是有效的 JSON' : getFriendlyErrorMessage(err, 'GeoJSON 导入失败'),
        error: true,
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="modal-scrim center" onClick={onClose}>
      <div className="settings-modal ya-surface" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="settings-head">
          <div>
            <h2 className="settings-title">设置与数据安全</h2>
            <p className="settings-sub">外观、地点管理、数据和地图服务</p>
          </div>
          <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭设置">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="settings-scroll">
          {/* Theme */}
          <section className="settings-block">
            <div className="settings-block-title">外观主题</div>
            <LiquidSegmented
              className="ya-sunken"
              ariaLabel="外观主题"
              value={theme}
              onChange={onThemeChange}
              options={[
                {
                  value: 'akari',
                  label: (
                    <>
                      <Sun size={15} strokeWidth={1.75} />
                      <span>akari · 浅色</span>
                    </>
                  ),
                },
                {
                  value: 'yoru',
                  label: (
                    <>
                      <Moon size={15} strokeWidth={1.75} />
                      <span>yoru · 深色</span>
                    </>
                  ),
                },
              ]}
            />
          </section>

          <section className="settings-block">
            <div className="settings-block-title">地点管理</div>
            <div className="backup-well ya-sunken settings-nav-list">
              <button
                type="button"
                className="settings-nav-row"
                onClick={() => onOpenLibrary('collections')}
              >
                <span className="settings-nav-ico">
                  <FolderOpen size={15} strokeWidth={1.85} />
                </span>
                <div className="route-grow">
                  <div className="backup-row-title">地点合集</div>
                  <div className="backup-row-sub">按专题或片区分组整理收藏，地图一键切换</div>
                </div>
                <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
              </button>
              <div className="backup-divider" />
              <button
                type="button"
                className="settings-nav-row"
                onClick={() => onOpenLibrary('departures')}
              >
                <span className="settings-nav-ico">
                  <Compass size={15} strokeWidth={1.85} />
                </span>
                <div className="route-grow">
                  <div className="backup-row-title">常用出发点</div>
                  <div className="backup-row-sub">保存家、公司或常住酒店，排路线时快捷选用</div>
                </div>
                <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
              </button>
            </div>
          </section>

          <section className="settings-block">
            <div className="settings-block-title">GeoJSON 地点数据</div>
            <div className="backup-well ya-sunken">
              <div className="backup-row">
                <div>
                  <div className="backup-row-title">地点导入与导出</div>
                  <div className="backup-row-sub">WGS84 点位及属性。导入会跳过重复地点。</div>
                </div>
              </div>
              <div className="route-toolbar">
                <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm"
                  disabled={exporting || importing || restoring} onClick={() => void handleGeoJsonExport()}>
                  <Download size={14} strokeWidth={1.85} /> {exporting ? '导出中…' : '导出 GeoJSON'}
                </button>
                <button type="button" className="ya-btn ya-btn-secondary ya-btn-sm"
                  disabled={importing || exporting || restoring} onClick={() => geoJsonInputRef.current?.click()}>
                  <Upload size={14} strokeWidth={1.85} /> {importing ? '导入中…' : '导入 GeoJSON'}
                </button>
                <input ref={geoJsonInputRef} type="file" accept=".geojson,.json,application/geo+json,application/json"
                  aria-label="选择 GeoJSON 文件" hidden onChange={handleGeoJsonImport} />
              </div>
              {geoJsonFeedback && (
                <div role="status" className={`backup-feedback ${geoJsonFeedback.error ? 'error' : 'ok'}`}>{geoJsonFeedback.message}</div>
              )}
            </div>
          </section>

          {/* Backup & Restore */}
          <section className="settings-block">
            <div className="settings-block-title">完整备份与恢复</div>
            <div className="backup-well ya-sunken">
              <div className="backup-row">
                <div>
                  <div className="backup-row-title">导出数据快照</div>
                  <div className="backup-row-sub">
                    打包地点、图片、路线、合集、常用出发点和软删除记录为 ZIP
                  </div>
                </div>
                <a
                  href={api.exportBackupUrl()}
                  download="urbex-backup.zip"
                  className="ya-btn ya-btn-secondary ya-btn-sm"
                >
                  <Download size={14} strokeWidth={1.85} />
                  <span>导出 ZIP</span>
                </a>
              </div>

              <div className="backup-divider" />

              <div className="backup-row">
                <div>
                  <div className="backup-row-title">从备份恢复</div>
                  <div className="backup-row-sub">
                    先校验结构与哈希，确认预览计数后才会覆盖当前资料库
                  </div>
                </div>
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary ya-btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={validating || restoring}
                >
                  <Upload size={14} strokeWidth={1.85} />
                  <span>{validating ? '校验中…' : '选择 ZIP'}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".zip,application/zip"
                  hidden
                  onChange={handleFileChange}
                />
              </div>

              {backupError && (
                <div className="backup-feedback error">
                  <AlertTriangle size={14} strokeWidth={2} />
                  <span>{backupError}</span>
                </div>
              )}

              {restoreSuccess && (
                <div className="backup-feedback ok">
                  <CheckCircle2 size={14} strokeWidth={2} />
                  <span>{restoreSuccess}</span>
                </div>
              )}

              {validation && selectedFile && (
                <div className="backup-preview">
                  <div className="backup-preview-head">
                    校验通过 · {selectedFile.name}
                  </div>
                  <div className="backup-stats">
                    <span className="ya-badge primary">地点 {validation.places}</span>
                    <span className="ya-badge primary">图片 {validation.images}</span>
                    <span className="ya-badge neutral">路线清单 {validation.basketItems}</span>
                    <span className="ya-badge neutral">已保存路线 {validation.savedRoutes}</span>
                    <span className="ya-badge neutral">地点合集 {validation.collections}</span>
                    <span className="ya-badge neutral">常用出发点 {validation.departurePoints}</span>
                  </div>
                  <div className="backup-meta ya-mono">
                    备份时间：{formatTimestamp(validation.createdAt)}
                    <br />
                    SHA-256：{validation.sha256.slice(0, 12)}…{validation.sha256.slice(-8)}
                  </div>
                  <label className="backup-confirm-check">
                    <input
                      type="checkbox"
                      checked={confirmOverwrite}
                      onChange={(e) => setConfirmOverwrite(e.target.checked)}
                    />
                    <span>我确认用这份备份整体覆盖当前资料库，包括地点、图片、路线、合集和常用出发点</span>
                  </label>
                  <div className="backup-preview-actions">
                    <button
                      type="button"
                      className="ya-btn ya-btn-ghost ya-btn-sm"
                      onClick={() => {
                        setValidation(null);
                        setSelectedFile(null);
                        setConfirmOverwrite(false);
                      }}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="ya-btn ya-btn-danger ya-btn-sm"
                      disabled={!confirmOverwrite || restoring || importing}
                      onClick={handleRestore}
                    >
                      {restoring ? '恢复中…' : '确认覆盖恢复'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Service status */}
          <section className="settings-block">
            <div className="settings-block-title">地图服务状态</div>
            <div className="status-well ya-sunken">
              <div className="status-kv">
                <span>运行模式</span>
                <span className="ya-mono">{mapConfig?.mode || '未知'}</span>
              </div>
              <div className="status-kv">
                <span>高德 JS 底图</span>
                <span className="status-flag">
                  <span className={`ya-dot ${mapConfig?.sdk ? 'success' : 'warning'}`} />
                  <span>{mapConfig?.sdk ? '已配置' : '未配置（使用示意底图）'}</span>
                </span>
              </div>
              <div className="status-kv">
                <span>高德 POI / 逆地理</span>
                <span className="status-flag">
                  <span
                    className={`ya-dot ${
                      mapConfig?.placeSearchAvailable ? 'success' : 'warning'
                    }`}
                  />
                  <span>{mapConfig?.placeSearchAvailable ? '可用' : '未配置'}</span>
                </span>
              </div>
              <div className="status-kv">
                <span>重复收藏提醒半径</span>
                <span className="ya-mono">{mapConfig?.duplicateRadiusMeters ?? 250} m</span>
              </div>
            </div>
            {(onOpenKeyGuide || onOpenFeedback) && (
              <div className="route-toolbar" style={{ marginTop: 10 }}>
                {onOpenKeyGuide && (
                  <button
                    type="button"
                    className="ya-btn ya-btn-secondary ya-btn-sm"
                    onClick={() => {
                      onClose();
                      onOpenKeyGuide();
                    }}
                  >
                    <KeyRound size={14} strokeWidth={1.85} />
                    <span>高德 Key 配置指引</span>
                  </button>
                )}
                {onOpenFeedback && (
                  <button
                    type="button"
                    className="ya-btn ya-btn-secondary ya-btn-sm"
                    onClick={() => {
                      onClose();
                      onOpenFeedback();
                    }}
                  >
                    <MessageSquareWarning size={14} strokeWidth={1.85} />
                    <span>报告问题</span>
                  </button>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="settings-footer">
          <button
            type="button"
            className="ya-btn ya-btn-ghost"
            onClick={() => void onLogout()}
          >
            <LogOut size={15} strokeWidth={1.75} />
            <span>退出登录</span>
          </button>
          <button type="button" className="ya-btn ya-btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
