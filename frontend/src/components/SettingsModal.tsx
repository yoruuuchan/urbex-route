import { useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronRight,
  Download,
  FolderOpen,
  KeyRound,
  LogOut,
  MessageSquareWarning,
  Moon,
  RotateCcw,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import {
  ApiClientError,
  api,
  getFriendlyErrorMessage,
  getStorageRuntimeMode,
  isLocalFirstMode,
} from '../api/client';
import type { BackupSummary, MapConfig } from '../api/types';
import { formatTimestamp } from '../utils/format';
import { glassHaptics, useGlassHapticsEnabled } from '../utils/glassHaptics';
import { shareOrDownloadBlob } from '../utils/sharing';
import { useUserProfile } from '../utils/userProfile';
import { LiquidSegmented } from './LiquidSegmented';
import { LiquidGlassSwitch, type LiquidGlassSwitchHandle } from './glass/LiquidGlassSwitch';
import type { LibrarySection } from './LibraryPanel';

interface SettingsModalProps {
  theme: 'akari' | 'yoru';
  onThemeChange: (next: 'akari' | 'yoru') => void;
  mapConfig: MapConfig | null;
  onRestored: () => Promise<void>;
  onOpenLibrary: (section: LibrarySection) => void;
  onGeoJsonImported: () => Promise<void>;
  onResetDemo?: () => Promise<void>;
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
  onResetDemo,
  onOpenKeyGuide,
  onOpenFeedback,
  onLogout,
  onClose,
}: SettingsModalProps) {
  const runtimeMode = getStorageRuntimeMode();
  const localFirst = isLocalFirstMode();
  const { avatarUrl, uploadAvatar, resetAvatar } = useUserProfile();
  const hapticsEnabled = useGlassHapticsEnabled();
  const hapticsTitleId = useId();
  const hapticsDescId = `${hapticsTitleId}-desc`;
  const hapticsSwitchRef = useRef<LiquidGlassSwitchHandle | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const geoJsonInputRef = useRef<HTMLInputElement | null>(null);
  const [avatarFeedback, setAvatarFeedback] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingZip, setExportingZip] = useState(false);
  const [resettingDemo, setResettingDemo] = useState(false);
  const [geoJsonFeedback, setGeoJsonFeedback] = useState<{ message: string; error: boolean } | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validating, setValidating] = useState(false);
  const [validation, setValidation] = useState<BackupSummary | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await uploadAvatar(file);
      setAvatarFeedback('头像已更新，主页与备注同步生效');
    } catch (err) {
      setAvatarFeedback(getFriendlyErrorMessage(err, '头像处理失败'));
    }
  };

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
      const msg = await shareOrDownloadBlob(blob, 'urbex-places.geojson', '导出 GeoJSON 地点数据');
      setGeoJsonFeedback({ message: msg, error: false });
    } catch (err) {
      const message = err instanceof ApiClientError && err.status === 413
        ? '地点资料超过 GeoJSON 导出上限，可导出完整 ZIP'
        : getFriendlyErrorMessage(err, 'GeoJSON 导出失败');
      setGeoJsonFeedback({ message, error: true });
    } finally {
      setExporting(false);
    }
  };

  const handleZipExport = async () => {
    if (exportingZip) return;
    setExportingZip(true);
    setBackupError(null);
    try {
      const blob = await api.exportBackupBlob();
      const msg = await shareOrDownloadBlob(blob, 'urbex-backup.zip', '导出完整数据备份 ZIP');
      setRestoreSuccess(msg);
    } catch (err) {
      setBackupError(getFriendlyErrorMessage(err, '导出 ZIP 备份失败'));
    } finally {
      setExportingZip(false);
    }
  };

  const handleResetDemo = async () => {
    if (!onResetDemo || resettingDemo) return;
    setResettingDemo(true);
    try {
      await onResetDemo();
      setRestoreSuccess(
        runtimeMode === 'web_demo' ? '已重置为初始演示数据' : '已导入示例地点数据',
      );
    } catch (err) {
      setBackupError(getFriendlyErrorMessage(err, '操作失败'));
    } finally {
      setResettingDemo(false);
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
          {/* Custom User Avatar (图1) */}
          <section className="settings-block">
            <div className="settings-block-title">个人头像</div>
            <div className="backup-well ya-sunken am-avatar-settings-card">
              <div className="am-avatar-settings-row">
                <div className="am-avatar-preview">
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="当前头像" className="am-avatar-img" />
                  ) : (
                    <span className="brand-mark am-avatar-preview-orb" aria-hidden="true" />
                  )}
                </div>
                <div className="route-grow">
                  <div className="backup-row-title">自定义头像</div>
                  <div className="backup-row-sub">
                    同步显示在主页右下角与地点详情「个人备注」旁
                  </div>
                </div>
              </div>
              <div className="route-toolbar">
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary ya-btn-sm"
                  onClick={() => avatarInputRef.current?.click()}
                >
                  <Camera size={14} strokeWidth={1.85} />
                  <span>{avatarUrl ? '更换头像' : '上传头像'}</span>
                </button>
                {avatarUrl && (
                  <button
                    type="button"
                    className="ya-btn ya-btn-ghost ya-btn-sm"
                    onClick={() => {
                      resetAvatar();
                      setAvatarFeedback('已恢复默认头像');
                    }}
                  >
                    恢复默认
                  </button>
                )}
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={handleAvatarChange}
                />
              </div>
              {avatarFeedback && (
                <div role="status" className="backup-feedback ok">
                  {avatarFeedback}
                </div>
              )}
            </div>
          </section>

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

          {/* Haptics */}
          <section className="settings-block">
            <div className="settings-block-title">触感反馈</div>
            <div
              className="backup-well ya-sunken"
              onPointerDown={(e) => {
                if (e.button === 0) hapticsSwitchRef.current?.previewPress();
              }}
              onPointerCancel={() => hapticsSwitchRef.current?.previewRelease()}
              onPointerLeave={() => hapticsSwitchRef.current?.previewRelease()}
              onClick={() => hapticsSwitchRef.current?.triggerToggle()}
              style={{ cursor: 'pointer' }}
            >
              <div className="backup-row">
                <div>
                  <div id={hapticsTitleId} className="backup-row-title">
                    物理触感反馈
                  </div>
                  <div id={hapticsDescId} className="backup-row-sub">
                    Android App 跟随系统触感设置，开关、滑块、抽屉与地图落点提供轻触反馈
                  </div>
                </div>
                <LiquidGlassSwitch
                  ref={hapticsSwitchRef}
                  checked={hapticsEnabled}
                  disableHaptics
                  size="mobile"
                  ariaLabelledBy={hapticsTitleId}
                  ariaDescribedBy={hapticsDescId}
                  onChange={(next) => glassHaptics.setEnabled(next)}
                />
              </div>
            </div>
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
                  <div className="backup-row-title">合集与常用出发点</div>
                  <div className="backup-row-sub">同页管理地点合集与路线常用起点</div>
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
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary ya-btn-sm"
                  onClick={() => void handleZipExport()}
                  disabled={exportingZip || restoring}
                >
                  <Download size={14} strokeWidth={1.85} />
                  <span>{exportingZip ? '打包中…' : '导出 ZIP'}</span>
                </button>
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
                <span>数据存储模式</span>
                <span className="status-flag">
                  <span className="ya-dot success" />
                  <span>
                    {runtimeMode === 'native_local'
                      ? '本机离线存储（免密码）'
                      : runtimeMode === 'web_demo'
                        ? '公开 Demo（浏览器本地）'
                        : '私有服务端'}
                  </span>
                </span>
              </div>
              <div className="status-kv">
                <span>当前地图底图</span>
                <span className="status-flag">
                  <span className={`ya-dot ${mapConfig?.sdk ? 'success' : 'frost'}`} />
                  <span>{mapConfig?.sdk ? '高德地图' : '默认地图'}</span>
                </span>
              </div>
              <div className="status-kv">
                <span>搜地点 / 精准算路</span>
                <span className="status-flag">
                  <span
                    className={`ya-dot ${
                      mapConfig?.placeSearchAvailable ? 'success' : 'warning'
                    }`}
                  />
                  <span>{mapConfig?.placeSearchAvailable ? '已启用' : '离线估算（可免费接入高德）'}</span>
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
                    <span>免费接入高德地图</span>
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
          {localFirst ? (
            onResetDemo ? (
              <button
                type="button"
                className="ya-btn ya-btn-ghost"
                disabled={resettingDemo}
                onClick={() => void handleResetDemo()}
              >
                <RotateCcw size={15} strokeWidth={1.75} />
                <span>
                  {resettingDemo
                    ? '处理中…'
                    : runtimeMode === 'web_demo'
                      ? '重置演示数据'
                      : '导入示例地点'}
                </span>
              </button>
            ) : (
              <span />
            )
          ) : (
            <button
              type="button"
              className="ya-btn ya-btn-ghost"
              onClick={() => void onLogout()}
            >
              <LogOut size={15} strokeWidth={1.75} />
              <span>退出登录</span>
            </button>
          )}
          <button type="button" className="ya-btn ya-btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
