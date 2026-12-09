import { useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  FolderOpen,
  KeyRound,
  LogOut,
  Map as MapIcon,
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
import { shareOrDownloadBlob } from '../utils/sharing';
import { useUserProfile } from '../utils/userProfile';
import { LiquidSegmented } from './LiquidSegmented';
import type { LibrarySection } from './LibraryPanel';

interface SettingsModalProps {
  theme: 'akari' | 'yoru';
  onThemeChange: (next: 'akari' | 'yoru') => void;
  mapConfig: MapConfig | null;
  onRestored: () => Promise<void>;
  onOpenLibrary?: (section: LibrarySection) => void;
  onGeoJsonImported: () => Promise<void>;
  onResetDemo?: () => Promise<void>;
  onOpenKeyGuide?: () => void;
  onOpenFeedback?: () => void;
  onLogout: () => Promise<void>;
  onClose: () => void;
}

type SettingsPage = 'root' | 'data' | 'map';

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
  const [page, setPage] = useState<SettingsPage>('root');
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

  const mapSummaryText = mapConfig?.sdk
    ? mapConfig.placeSearchAvailable
      ? '当前：高德地图 · 搜地点与算路已启用'
      : '当前：高德地图底图'
    : '当前：默认地图 · 可免费接入高德';

  const headerTitle =
    page === 'data' ? '数据与备份' : page === 'map' ? '地图与服务' : '设置';
  const headerSub =
    page === 'data'
      ? '导入导出、完整 ZIP 备份与数据重置'
      : page === 'map'
        ? '底图引擎、定位算路与运行状态'
        : onOpenLibrary
          ? '外观偏好、地点管理、地图与数据'
          : '个人外观、地图服务与数据备份';

  return (
    <div className="modal-scrim center" onClick={onClose}>
      <div className="settings-modal ya-surface" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="settings-head">
          <div className="settings-head-left">
            {page !== 'root' && (
              <button
                type="button"
                className="ya-icon-btn settings-back-btn"
                onClick={() => setPage('root')}
                aria-label="返回设置主页"
              >
                <ChevronLeft size={18} strokeWidth={2.1} />
              </button>
            )}
            <div>
              <h2 className="settings-title">{headerTitle}</h2>
              <p className="settings-sub">{headerSub}</p>
            </div>
          </div>
          <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭设置">
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <div className="settings-scroll">
          {page === 'root' && (
            <>
              {/* Appearance & Profile */}
              <section className="settings-block">
                <div className="settings-block-title">外观与资料</div>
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
                      <div className="backup-row-title">个人头像</div>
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

                  <div className="backup-divider" />

                  <div className="settings-inline-row">
                    <div className="backup-row-title">外观主题</div>
                    <LiquidSegmented
                      className="ya-sunken settings-theme-seg"
                      ariaLabel="外观主题"
                      value={theme}
                      onChange={onThemeChange}
                      options={[
                        {
                          value: 'akari',
                          label: (
                            <>
                              <Sun size={14} strokeWidth={1.9} />
                              <span>浅色</span>
                            </>
                          ),
                        },
                        {
                          value: 'yoru',
                          label: (
                            <>
                              <Moon size={14} strokeWidth={1.9} />
                              <span>深色</span>
                            </>
                          ),
                        },
                      ]}
                    />
                  </div>
                </div>
              </section>

              {/* Categorized Drill-down Navigation */}
              <section className="settings-block">
                <div className="settings-block-title">{onOpenLibrary ? '功能与数据' : '地图与数据'}</div>
                <div className="backup-well ya-sunken settings-nav-list">
                  {onOpenLibrary && (
                    <>
                      <button
                        type="button"
                        className="settings-nav-row"
                        onClick={() => onOpenLibrary('collections')}
                      >
                        <span className="settings-nav-ico">
                          <FolderOpen size={16} strokeWidth={1.85} />
                        </span>
                        <div className="route-grow">
                          <div className="backup-row-title">合集与常用出发点</div>
                          <div className="backup-row-sub">管理地点合集与路线常用起点</div>
                        </div>
                        <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
                      </button>

                      <div className="settings-nav-divider" />
                    </>
                  )}

                  <button
                    type="button"
                    className="settings-nav-row"
                    onClick={() => setPage('map')}
                  >
                    <span className="settings-nav-ico">
                      <MapIcon size={16} strokeWidth={1.85} />
                    </span>
                    <div className="route-grow">
                      <div className="backup-row-title">地图与服务</div>
                      <div className="backup-row-sub">{mapSummaryText}</div>
                    </div>
                    <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
                  </button>

                  <div className="settings-nav-divider" />

                  <button
                    type="button"
                    className="settings-nav-row"
                    onClick={() => setPage('data')}
                  >
                    <span className="settings-nav-ico">
                      <Database size={16} strokeWidth={1.85} />
                    </span>
                    <div className="route-grow">
                      <div className="backup-row-title">数据与备份</div>
                      <div className="backup-row-sub">GeoJSON 导入导出、完整 ZIP 备份与恢复</div>
                    </div>
                    <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
                  </button>
                </div>
              </section>

              {/* Support & Account */}
              {(onOpenFeedback || !localFirst) && (
                <section className="settings-block">
                  <div className="settings-block-title">{localFirst ? '支持' : '支持与账号'}</div>
                  <div className="backup-well ya-sunken settings-nav-list">
                    {onOpenFeedback && (
                      <button
                        type="button"
                        className="settings-nav-row"
                        onClick={() => {
                          onClose();
                          onOpenFeedback();
                        }}
                      >
                        <span className="settings-nav-ico">
                          <MessageSquareWarning size={16} strokeWidth={1.85} />
                        </span>
                        <div className="route-grow">
                          <div className="backup-row-title">报告问题</div>
                          <div className="backup-row-sub">反馈地图定位、空域或界面体验问题</div>
                        </div>
                        <ChevronRight size={15} strokeWidth={1.75} className="route-row-chev" />
                      </button>
                    )}
                    {!localFirst && onOpenFeedback && <div className="settings-nav-divider" />}
                    {!localFirst && (
                      <button
                        type="button"
                        className="settings-nav-row danger"
                        onClick={() => void onLogout()}
                      >
                        <span className="settings-nav-ico danger">
                          <LogOut size={16} strokeWidth={1.85} />
                        </span>
                        <div className="route-grow">
                          <div className="backup-row-title">退出登录</div>
                          <div className="backup-row-sub">清除当前浏览器的私有站点登录状态</div>
                        </div>
                      </button>
                    )}
                  </div>
                </section>
              )}
            </>
          )}

          {page === 'data' && (
            <>
              <section className="settings-block">
                <div className="settings-block-title">GeoJSON 地点数据</div>
                <div className="backup-well ya-sunken">
                  <div className="backup-row">
                    <div>
                      <div className="backup-row-title">地点导入与导出</div>
                      <div className="backup-row-sub">WGS84 点位及属性，适合跨工具迁移；导入会自动跳过重复地点。</div>
                    </div>
                  </div>
                  <div className="route-toolbar">
                    <button
                      type="button"
                      className="ya-btn ya-btn-secondary ya-btn-sm"
                      disabled={exporting || importing || restoring}
                      onClick={() => void handleGeoJsonExport()}
                    >
                      <Download size={14} strokeWidth={1.85} /> {exporting ? '导出中…' : '导出 GeoJSON'}
                    </button>
                    <button
                      type="button"
                      className="ya-btn ya-btn-secondary ya-btn-sm"
                      disabled={importing || exporting || restoring}
                      onClick={() => geoJsonInputRef.current?.click()}
                    >
                      <Upload size={14} strokeWidth={1.85} /> {importing ? '导入中…' : '导入 GeoJSON'}
                    </button>
                    <input
                      ref={geoJsonInputRef}
                      type="file"
                      accept=".geojson,.json,application/geo+json,application/json"
                      aria-label="选择 GeoJSON 文件"
                      hidden
                      onChange={handleGeoJsonImport}
                    />
                  </div>
                  {geoJsonFeedback && (
                    <div role="status" className={`backup-feedback ${geoJsonFeedback.error ? 'error' : 'ok'}`}>
                      {geoJsonFeedback.message}
                    </div>
                  )}
                </div>
              </section>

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

              {localFirst && onResetDemo && (
                <section className="settings-block">
                  <div className="settings-block-title">
                    {runtimeMode === 'web_demo' ? '演示数据' : '示例数据'}
                  </div>
                  <div className="backup-well ya-sunken">
                    <div className="backup-row">
                      <div>
                        <div className="backup-row-title">
                          {runtimeMode === 'web_demo' ? '重置为初始演示数据' : '导入示例地点'}
                        </div>
                        <div className="backup-row-sub">
                          {runtimeMode === 'web_demo'
                            ? '恢复默认重庆示例地点、路线清单与最近搜索记录'
                            : '快速写入一组示例地点，方便体验地图与路线功能'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="ya-btn ya-btn-secondary ya-btn-sm"
                        disabled={resettingDemo || restoring}
                        onClick={() => void handleResetDemo()}
                      >
                        <RotateCcw size={14} strokeWidth={1.85} />
                        <span>
                          {resettingDemo
                            ? '处理中…'
                            : runtimeMode === 'web_demo'
                              ? '重置'
                              : '导入'}
                        </span>
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}

          {page === 'map' && (
            <>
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
              </section>

              {onOpenKeyGuide && (
                <section className="settings-block">
                  <div className="settings-block-title">高德地图接入</div>
                  <div className="backup-well ya-sunken">
                    <div className="backup-row">
                      <div>
                        <div className="backup-row-title">
                          {mapConfig?.sdk ? '管理高德地图 Key' : '免费接入高德地图'}
                        </div>
                        <div className="backup-row-sub">
                          {mapConfig?.sdk
                            ? '当前已启用高德 2.0 底图，可切换引擎或补充 Web 服务 Key'
                            : '填写个人高德 Key，解锁中文高德底图、POI 搜索与精准算路'}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="ya-btn ya-btn-secondary ya-btn-sm"
                        onClick={() => {
                          onClose();
                          onOpenKeyGuide();
                        }}
                      >
                        <KeyRound size={14} strokeWidth={1.85} />
                        <span>{mapConfig?.sdk ? '配置' : '去接入'}</span>
                      </button>
                    </div>
                  </div>
                </section>
              )}
            </>
          )}
        </div>

        <div className="settings-footer">
          {page !== 'root' ? (
            <button
              type="button"
              className="ya-btn ya-btn-ghost"
              onClick={() => setPage('root')}
            >
              <ChevronLeft size={15} strokeWidth={1.9} />
              <span>返回设置</span>
            </button>
          ) : (
            <span />
          )}
          <button type="button" className="ya-btn ya-btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    </div>
  );
}
