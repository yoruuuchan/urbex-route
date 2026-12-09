import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  Crosshair,
  ImagePlus,
  Link2,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../api/client';
import {
  ACCESS_STATUS_LABELS,
  ACCESS_STATUS_ORDER,
  DEFAULT_CATEGORIES,
  PLACE_STATUS_LABELS,
  PLACE_STATUS_ORDER,
  type AccessStatus,
  type CoordinateInput,
  type LinkItem,
  type MapConfig,
  type NearbyPlace,
  type PlaceCreatePayload,
  type PlaceDetail,
  type PlacePatchPayload,
  type PlaceStatus,
  type Poi,
} from '../api/types';
import { formatCoordPair, formatDistance } from '../utils/format';
import type { MobileAddDraftPrefill } from './mobile/MobileAddPlaceSheet';

export interface PlaceFormInitialCoord {
  coordinate: CoordinateInput;
  amapDisplay?: { lng: number; lat: number };
  triggerReverseGeocode?: boolean;
}

interface PendingImage {
  id: string;
  file: File;
  previewUrl: string;
  status: 'queued' | 'uploading' | 'done' | 'error';
  error?: string;
}

interface PlaceFormSheetProps {
  mode: 'create' | 'edit';
  editingPlace: PlaceDetail | null;
  isMobile: boolean;
  mapConfig: MapConfig | null;
  availableCategories: string[];
  availableTags: string[];
  pickedCoordinate: PlaceFormInitialCoord | null;
  initialPrefill?: MobileAddDraftPrefill | null;
  pickMode: boolean;
  onStartPickMode: () => void;
  onStopPickMode: () => void;
  onPreviewPoiCoord: (amapLng: number, amapLat: number) => void;
  onInspectExistingPlace: (placeId: string) => void;
  onSaved: (
    place: PlaceDetail,
    options: { imageSummary?: string; isNew: boolean },
  ) => void;
  onClose: () => void;
}

export function PlaceFormSheet({
  mode,
  editingPlace,
  isMobile,
  mapConfig,
  availableCategories,
  availableTags,
  pickedCoordinate,
  initialPrefill,
  pickMode,
  onStartPickMode,
  onStopPickMode,
  onPreviewPoiCoord,
  onInspectExistingPlace,
  onSaved,
  onClose,
}: PlaceFormSheetProps) {
  const [locateTab, setLocateTab] = useState<'poi' | 'pin'>(
    mode === 'edit' || pickedCoordinate ? 'pin' : 'poi',
  );

  // Core fields
  const [name, setName] = useState(editingPlace?.name ?? initialPrefill?.name ?? '');
  const [coordinate, setCoordinate] = useState<CoordinateInput | null>(
    editingPlace
      ? editingPlace.coordinate
      : pickedCoordinate?.coordinate ?? null,
  );
  const [address, setAddress] = useState(editingPlace?.address ?? initialPrefill?.address ?? '');
  const [province, setProvince] = useState<string | null>(editingPlace?.province ?? null);
  const [city, setCity] = useState<string | null>(editingPlace?.city ?? null);
  const [district, setDistrict] = useState<string | null>(editingPlace?.district ?? null);
  const [adcode, setAdcode] = useState<string | null>(editingPlace?.adcode ?? null);
  const [category, setCategory] = useState(editingPlace?.category ?? initialPrefill?.category ?? '');
  const [customCategoryMode, setCustomCategoryMode] = useState(false);
  const [additionalCategories, setAdditionalCategories] = useState(editingPlace?.additionalCategories ?? []);
  const [categoryInput, setCategoryInput] = useState('');
  const [tags, setTags] = useState<string[]>(editingPlace?.tags ?? initialPrefill?.tags ?? []);
  const [tagInput, setTagInput] = useState('');
  const [status, setStatus] = useState<PlaceStatus>(editingPlace?.status ?? 'want_to_go');
  const [accessStatus, setAccessStatus] = useState<AccessStatus>(
    editingPlace?.accessStatus ?? 'unknown',
  );
  const [accessInfoDate, setAccessInfoDate] = useState(editingPlace?.accessInfoDate ?? '');
  const [note, setNote] = useState(editingPlace?.note ?? initialPrefill?.note ?? '');
  const [transportNote, setTransportNote] = useState(editingPlace?.transportNote ?? '');
  const [links, setLinks] = useState<LinkItem[]>(
    editingPlace?.links ??
      (initialPrefill?.linkUrl
        ? [{ url: initialPrefill.linkUrl, title: initialPrefill.linkTitle ?? null }]
        : []),
  );

  // Share text extraction
  const [shareText, setShareText] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractFallback, setExtractFallback] = useState<string | null>(null);
  const [extractMessage, setExtractMessage] = useState<string | null>(null);
  const [manualUrl, setManualUrl] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [showManualLink, setShowManualLink] = useState(false);

  // POI search state
  const [poiQuery, setPoiQuery] = useState('');
  const [poiRegion, setPoiRegion] = useState('');
  const [poiResults, setPoiResults] = useState<Poi[]>([]);
  const [poiPage, setPoiPage] = useState(1);
  const [poiHasMore, setPoiHasMore] = useState(false);
  const [poiLoading, setPoiLoading] = useState(false);
  const [poiError, setPoiError] = useState<string | null>(null);
  const [selectedPoiId, setSelectedPoiId] = useState<string | null>(null);
  const poiAbortRef = useRef<AbortController | null>(null);

  // Reverse geocode independent state
  const [regeoStatus, setRegeoStatus] = useState<'idle' | 'loading' | 'ok' | 'empty' | 'error'>(
    'idle',
  );
  const [regeoMessage, setRegeoMessage] = useState<string | null>(null);
  const regeoAbortRef = useRef<AbortController | null>(null);

  // Duplicates check state
  const [duplicates, setDuplicates] = useState<NearbyPlace[]>([]);
  const [duplicatesRadius, setDuplicatesRadius] = useState<number>(
    mapConfig?.duplicateRadiusMeters ?? 250,
  );
  const [duplicatesDismissed, setDuplicatesDismissed] = useState(false);
  const dupAbortRef = useRef<AbortController | null>(null);

  // Queued images for create mode (uploaded independently after place is saved)
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [savedPlaceId, setSavedPlaceId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Submit state
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  // Cleanup preview URLs on unmount
  useEffect(() => {
    return () => {
      poiAbortRef.current?.abort();
      regeoAbortRef.current?.abort();
      dupAbortRef.current?.abort();
      pendingImages.forEach((img) => URL.revokeObjectURL(img.previewUrl));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runReverseGeocode = async (coord: CoordinateInput, userTriggered = false) => {
    if (mapConfig && !mapConfig.reverseGeocodeAvailable) {
      if (userTriggered) {
        setRegeoStatus('error');
        setRegeoMessage('当前未接入高德地址反查，可手动填地址或留空直接保存');
      } else {
        setRegeoStatus('idle');
        setRegeoMessage(null);
      }
      return;
    }
    regeoAbortRef.current?.abort();
    const controller = new AbortController();
    regeoAbortRef.current = controller;
    setRegeoStatus('loading');
    setRegeoMessage('正在反查地址…');
    try {
      const res = await api.reverseGeocode(coord, controller.signal);
      if (controller.signal.aborted) return;
      if (res.address || res.city || res.district) {
        setAddress(res.address ?? '');
        setProvince(res.province);
        setCity(res.city);
        setDistrict(res.district);
        setAdcode(res.adcode);
        setRegeoStatus('ok');
        setRegeoMessage('已自动带出地址，可按需修改');
      } else {
        setRegeoStatus('empty');
        setRegeoMessage('该位置未查到标准地址，照常可直接保存');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setRegeoStatus('error');
      setRegeoMessage(`地址反查失败（${getFriendlyErrorMessage(err)}），不影响保存`);
    }
  };

  const runDuplicatesCheck = async (coord: CoordinateInput) => {
    if (mode !== 'create') return;
    dupAbortRef.current?.abort();
    const controller = new AbortController();
    dupAbortRef.current = controller;
    setDuplicatesDismissed(false);
    try {
      const res = await api.findDuplicates(coord, { limit: 5 }, controller.signal);
      if (controller.signal.aborted) return;
      setDuplicates(res.items);
      setDuplicatesRadius(res.radiusMeters);
    } catch {
      // Duplicate preview failure never blocks creation
    }
  };

  // Sync external map pin picks into form
  const lastPickedRef = useRef<PlaceFormInitialCoord | null>(null);
  useEffect(() => {
    if (!pickedCoordinate || pickedCoordinate === lastPickedRef.current) return;
    lastPickedRef.current = pickedCoordinate;
    setCoordinate(pickedCoordinate.coordinate);
    setSelectedPoiId(null);
    setLocateTab('pin');
    if (pickedCoordinate.triggerReverseGeocode !== false) {
      void runReverseGeocode(pickedCoordinate.coordinate);
    }
    if (mode === 'create') {
      void runDuplicatesCheck(pickedCoordinate.coordinate);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedCoordinate, mode]);

  // POI search executor
  const handlePoiSearch = async (nextPage = 1) => {
    const trimmed = poiQuery.trim();
    if (!trimmed) return;
    poiAbortRef.current?.abort();
    const controller = new AbortController();
    poiAbortRef.current = controller;
    setPoiLoading(true);
    setPoiError(null);
    try {
      const res = await api.searchPoi(
        {
          q: trimmed,
          region: poiRegion.trim() || undefined,
          page: nextPage,
          pageSize: 10,
        },
        controller.signal,
      );
      if (controller.signal.aborted) return;
      setPoiResults((prev) => (nextPage === 1 ? res.items : [...prev, ...res.items]));
      setPoiPage(res.page);
      setPoiHasMore(res.hasMore);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setPoiError(getFriendlyErrorMessage(err, '高德 POI 搜索失败，可改用地图落针'));
    } finally {
      setPoiLoading(false);
    }
  };

  const handleSelectPoi = (poi: Poi) => {
    setSelectedPoiId(poi.providerId);
    if (!name.trim() || mode === 'create') {
      setName(poi.name);
    }
    setCoordinate(poi.coordinate);
    setAddress(poi.address ?? '');
    setProvince(poi.province);
    setCity(poi.city);
    setDistrict(poi.district);
    setAdcode(poi.adcode);
    setRegeoStatus('ok');
    setRegeoMessage('已从高德 POI 填入地址和坐标');
    onPreviewPoiCoord(poi.amapCoordinate.lng, poi.amapCoordinate.lat);
    if (mode === 'create') {
      void runDuplicatesCheck(poi.coordinate);
    }
  };

  const addTag = (raw: string) => {
    const pieces = raw
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (pieces.length === 0) return;
    setTags((prev) => {
      const next = [...prev];
      for (const piece of pieces) {
        if (!next.includes(piece) && next.length < 50) {
          next.push(piece.slice(0, 64));
        }
      }
      return next;
    });
    setTagInput('');
  };

  const handleExtractShareText = async () => {
    const trimmed = shareText.trim();
    if (!trimmed || extracting) return;
    setExtracting(true);
    setExtractFallback(null);
    setExtractMessage(null);
    try {
      const res = await api.extractLink(trimmed);
      if (res.link) {
        setLinks((prev) => {
          if (prev.some((l) => l.url === res.link?.url)) return prev;
          return [...prev, res.link!];
        });
        setShareText('');
        setExtractMessage(
          res.link.title ? `已提取链接：${res.link.title}` : '已提取链接并加入列表',
        );
      } else {
        setExtractFallback(res.fallbackNote ?? trimmed);
        setExtractMessage('没有识别到链接');
      }
    } catch (err) {
      setExtractFallback(trimmed);
      setExtractMessage(`链接提取失败（${getFriendlyErrorMessage(err)}），可将原文放入备注`);
    } finally {
      setExtracting(false);
    }
  };

  const handlePutFallbackIntoNote = () => {
    if (!extractFallback) return;
    setNote((prev) => (prev.trim() ? `${prev.trim()}\n${extractFallback}` : extractFallback));
    setShareText('');
    setExtractFallback(null);
    setExtractMessage('已将整段分享文案放入普通备注');
  };

  const handleAddManualLink = () => {
    const url = manualUrl.trim();
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) {
      setExtractMessage('请输入以 http:// 或 https:// 开头的网址');
      return;
    }
    setLinks((prev) => [...prev, { url, title: manualTitle.trim() || null }]);
    setManualUrl('');
    setManualTitle('');
    setShowManualLink(false);
    setExtractMessage(null);
  };

  const handleQueueImages = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    const slots = Math.max(0, 5 - pendingImages.length);
    const chosen = files.slice(0, slots);
    const nextItems: PendingImage[] = chosen.map((file) => ({
      id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      status: 'queued',
    }));
    setPendingImages((prev) => [...prev, ...nextItems]);
  };

  const uploadSinglePending = async (placeId: string, itemId: string, file: File) => {
    setPendingImages((prev) =>
      prev.map((it) => (it.id === itemId ? { ...it, status: 'uploading', error: undefined } : it)),
    );
    try {
      await api.uploadPlaceImage(placeId, file);
      setPendingImages((prev) =>
        prev.map((it) => (it.id === itemId ? { ...it, status: 'done' } : it)),
      );
      return true;
    } catch (err) {
      setPendingImages((prev) =>
        prev.map((it) =>
          it.id === itemId
            ? { ...it, status: 'error', error: getFriendlyErrorMessage(err, '图片上传失败') }
            : it,
        ),
      );
      return false;
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('请先填写地点名称');
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (!coordinate) {
      setFormError('请先通过高德搜索或地图落针确定位置');
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const cleanDate = accessInfoDate.trim();
    if (accessStatus !== 'unknown' && cleanDate && !/^\d{4}-\d{2}(-\d{2})?$/.test(cleanDate)) {
      setFormError('情报时间格式请用 YYYY-MM 或 YYYY-MM-DD（如 2026-11）');
      scrollContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    setSaving(true);
    setFormError(null);
    const chosenCategories = additionalCategories.filter((item) => item !== category.trim());

    try {
      if (mode === 'create') {
        // Step 1: Save place immediately (name + coordinate + optional fields)
        const payload: PlaceCreatePayload = {
          name: trimmedName,
          coordinate,
          address: address.trim() || null,
          province: province || null,
          city: city || null,
          district: district || null,
          adcode: adcode || null,
          category: category.trim() || null,
          additionalCategories: chosenCategories,
          tags,
          status,
          accessStatus,
          accessInfoDate: accessStatus === 'unknown' ? null : cleanDate || null,
          note: note.trim() || null,
          transportNote: transportNote.trim() || null,
          links,
        };

        const created = await api.createPlace(payload);
        setSavedPlaceId(created.id);

        // Step 2: Independently upload queued images with per-image feedback
        const queued = pendingImages.filter((img) => img.status !== 'done');
        if (queued.length > 0) {
          let okCount = 0;
          let failCount = 0;
          for (const item of queued) {
            const ok = await uploadSinglePending(created.id, item.id, item.file);
            if (ok) okCount += 1;
            else failCount += 1;
          }
          const refreshed = await api.getPlace(created.id);
          if (failCount > 0) {
            // Keep sheet open briefly so user sees failed image feedback & retry button,
            // while immediately reflecting the saved place on map.
            onSaved(refreshed, {
              isNew: true,
              imageSummary: `地点已保存；图片成功 ${okCount} 张，失败 ${failCount} 张`,
            });
            setSaving(false);
            return;
          }
          onSaved(refreshed, {
            isNew: true,
            imageSummary: `地点已保存，并上传 ${okCount} 张参考图`,
          });
          onClose();
        } else {
          onSaved(created, { isNew: true });
          onClose();
        }
      } else if (editingPlace) {
        const patch: PlacePatchPayload = {};
        if (trimmedName !== editingPlace.name) patch.name = trimmedName;
        if (
          coordinate.lng !== editingPlace.coordinate.lng ||
          coordinate.lat !== editingPlace.coordinate.lat ||
          coordinate.coordinateSystem !== editingPlace.coordinate.coordinateSystem
        ) {
          patch.coordinate = coordinate;
        }
        const nextAddr = address.trim() || null;
        if (nextAddr !== editingPlace.address) patch.address = nextAddr;
        if (province !== editingPlace.province) patch.province = province;
        if (city !== editingPlace.city) patch.city = city;
        if (district !== editingPlace.district) patch.district = district;
        if (adcode !== editingPlace.adcode) patch.adcode = adcode;
        const nextCat = category.trim() || null;
        if (nextCat !== editingPlace.category) patch.category = nextCat;
        patch.additionalCategories = chosenCategories;
        patch.tags = tags;
        if (status !== editingPlace.status) patch.status = status;
        if (accessStatus !== editingPlace.accessStatus) patch.accessStatus = accessStatus;
        const nextDate = accessStatus === 'unknown' ? null : cleanDate || null;
        if (nextDate !== editingPlace.accessInfoDate) patch.accessInfoDate = nextDate;
        const nextNote = note.trim() || null;
        if (nextNote !== editingPlace.note) patch.note = nextNote;
        const nextTransport = transportNote.trim() || null;
        if (nextTransport !== editingPlace.transportNote) patch.transportNote = nextTransport;
        patch.links = links;

        const updated = await api.updatePlace(editingPlace.id, patch);
        onSaved(updated, { isNew: false });
        onClose();
      }
    } catch (err) {
      setFormError(getFriendlyErrorMessage(err, '保存地点失败，请稍后重试'));
    } finally {
      setSaving(false);
    }
  };

  const mergedCategories = Array.from(
    new Set([...DEFAULT_CATEGORIES, ...availableCategories]),
  );
  const canAddCategory =
    Boolean(categoryInput.trim()) &&
    categoryInput.trim() !== category.trim() &&
    !additionalCategories.includes(categoryInput.trim()) &&
    additionalCategories.length < 16;

  function addCategory() {
    if (!canAddCategory) return;
    setAdditionalCategories((current) => [...current, categoryInput.trim()]);
    setCategoryInput('');
  }

  // On mobile, minimize sheet while actively picking a pin on the map
  if (isMobile && pickMode) {
    return null;
  }

  return (
    <aside
      className={`form-panel ${isMobile ? 'mobile' : 'desktop'}`}
      aria-label={mode === 'create' ? '新增地点' : '编辑地点'}
    >
      <form className="form-body" onSubmit={handleSubmit}>
        {isMobile ? (
          <>
            <div className="am-grabber-bar am-form-grabber" aria-hidden="true" />
            <div className="am-form-mobile-head">
              <button
                type="button"
                className="am-circle-close"
                data-glass-tier="dew"
                onClick={onClose}
                aria-label="返回"
              >
                <ChevronLeft size={19} strokeWidth={2.2} />
              </button>
              <h2 className="am-form-mobile-title">{mode === 'create' ? '新增地点' : '编辑地点'}</h2>
              <button
                type="submit"
                className="am-circle-confirm"
                disabled={saving || Boolean(savedPlaceId)}
                aria-label={mode === 'create' ? '保存地点' : '保存修改'}
                title={mode === 'create' ? '保存地点' : '保存修改'}
              >
                {saving ? (
                  <span className="ya-breathe" style={{ background: '#ffffff' }} />
                ) : (
                  <Check size={19} strokeWidth={2.5} />
                )}
              </button>
            </div>
          </>
        ) : (
          <div className="form-head">
            <div>
              <h2 className="form-title">{mode === 'create' ? '新增地点' : '编辑地点'}</h2>
              <p className="form-sub">
                {mode === 'create'
                  ? '填名称和位置即可保存，其余资料随时补充'
                  : '修改后保存，未改动的字段保持原样'}
              </p>
            </div>
            <button type="button" className="ya-icon-btn" onClick={onClose} aria-label="关闭表单">
              <X size={18} strokeWidth={1.75} />
            </button>
          </div>
        )}

        <div className="form-scroll" ref={scrollContainerRef}>
          {isMobile && formError && (
            <div className="form-error-banner" role="alert">
              <span className="ya-dot error" />
              <span>{formError}</span>
            </div>
          )}
          {/* 1. Location picker (Amap POI search vs Map Pin drop) */}
          <div className="form-section">
            <div className="form-seg ya-sunken">
              <button
                type="button"
                className={`form-seg-btn ${locateTab === 'poi' ? 'active' : ''}`}
                onClick={() => {
                  setLocateTab('poi');
                  if (pickMode) onStopPickMode();
                }}
              >
                <Search size={14} strokeWidth={1.85} />
                <span>高德搜索</span>
              </button>
              <button
                type="button"
                className={`form-seg-btn ${locateTab === 'pin' ? 'active' : ''}`}
                onClick={() => setLocateTab('pin')}
              >
                <MapPin size={14} strokeWidth={1.85} />
                <span>地图落针</span>
              </button>
            </div>

            {locateTab === 'poi' ? (
              <div className="poi-box">
                <div className="poi-search-row">
                  <input
                    type="text"
                    className="ya-input"
                    placeholder="搜高德地点，如 白象居、废弃工厂…"
                    value={poiQuery}
                    onChange={(e) => setPoiQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handlePoiSearch(1);
                      }
                    }}
                  />
                  <button
                    type="button"
                    className="ya-btn ya-btn-secondary"
                    onClick={() => void handlePoiSearch(1)}
                    disabled={poiLoading || !poiQuery.trim()}
                  >
                    {poiLoading ? <span className="ya-breathe" /> : '搜索'}
                  </button>
                </div>

                <div className="poi-region-row">
                  <input
                    type="text"
                    className="ya-input poi-region-input"
                    placeholder="优先城市/区域（可选，如 重庆）"
                    value={poiRegion}
                    onChange={(e) => setPoiRegion(e.target.value)}
                  />
                </div>
                {mapConfig && !mapConfig.placeSearchAvailable && (
                  <p className="am-form-inline-note">
                    当前为默认地图，搜高德地点需接入高德，或切到右侧「地图落针」选位置。
                  </p>
                )}

                {poiError && <div className="field-feedback error">{poiError}</div>}

                {poiResults.length > 0 && (
                  <div className="poi-results ya-sunken">
                    {poiResults.map((poi) => {
                      const active = selectedPoiId === poi.providerId;
                      return (
                        <button
                          key={poi.providerId}
                          type="button"
                          className={`poi-item ${active ? 'selected' : ''}`}
                          onClick={() => handleSelectPoi(poi)}
                        >
                          <div className="poi-item-main">
                            <span className="poi-item-name">{poi.name}</span>
                            <span className="poi-item-addr">
                              {poi.address ||
                                [poi.city, poi.district].filter(Boolean).join(' ') ||
                                '无详细地址'}
                            </span>
                          </div>
                          {active && <Check size={15} strokeWidth={2.2} className="poi-check" />}
                        </button>
                      );
                    })}
                    {poiHasMore && (
                      <button
                        type="button"
                        className="poi-more-btn"
                        onClick={() => void handlePoiSearch(poiPage + 1)}
                        disabled={poiLoading}
                      >
                        {poiLoading ? '加载中…' : '加载更多结果'}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="pin-box ya-sunken">
                <div className="pin-box-row">
                  <div className="pin-box-text">
                    {coordinate ? (
                      <>
                        <div className="pin-coord-title">已选坐标</div>
                        <div className="ya-mono pin-coord-val">
                          {formatCoordPair(coordinate.lng, coordinate.lat)} ({coordinate.coordinateSystem})
                        </div>
                      </>
                    ) : (
                      <div className="pin-coord-empty">还没有落针，点右侧按钮去地图上点一下</div>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`ya-btn ${pickMode ? 'ya-btn-primary' : 'ya-btn-secondary'} ya-btn-sm`}
                    onClick={pickMode ? onStopPickMode : onStartPickMode}
                  >
                    <Crosshair size={14} strokeWidth={1.85} />
                    <span>{pickMode ? '选点中' : coordinate ? '重新落针' : '地图选点'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* Selected coordinate & independent reverse-geocode feedback */}
            {coordinate && (regeoStatus !== 'idle' || mapConfig?.reverseGeocodeAvailable) && (
              <div className="regeo-bar">
                <div className={`regeo-status ${regeoStatus}`}>
                  {regeoStatus === 'loading' && <span className="ya-breathe" />}
                  <span>
                    {regeoMessage ||
                      `坐标 ${formatCoordPair(coordinate.lng, coordinate.lat)}`}
                  </span>
                </div>
                {mapConfig?.reverseGeocodeAvailable && (
                  <button
                    type="button"
                    className="regeo-retry-btn"
                    onClick={() => void runReverseGeocode(coordinate, true)}
                    disabled={regeoStatus === 'loading'}
                    title="重新反查地址"
                  >
                    <RefreshCw size={12} strokeWidth={2} />
                    <span>反查地址</span>
                  </button>
                )}
              </div>
            )}

            {/* Nearby duplicate warning (non-blocking per PRD §18) */}
            {mode === 'create' && duplicates.length > 0 && !duplicatesDismissed && (
              <div className="dup-warning">
                <div className="dup-head">
                  <AlertTriangle size={15} strokeWidth={2} />
                  <span>附近 {duplicatesRadius} 米内已有收藏</span>
                </div>
                <div className="dup-list">
                  {duplicates.map((dup) => (
                    <div key={dup.id} className="dup-row">
                      <span>
                        {dup.name}（{formatDistance(dup.distanceMeters)}）
                      </span>
                      <button
                        type="button"
                        className="dup-link"
                        onClick={() => onInspectExistingPlace(dup.id)}
                      >
                        查看已有地点
                      </button>
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="ya-btn ya-btn-ghost ya-btn-sm"
                  onClick={() => setDuplicatesDismissed(true)}
                >
                  仍然创建新地点
                </button>
              </div>
            )}
          </div>

          {/* 2. Required Name + Optional Address */}
          <div className="form-section">
            <label className="form-label" htmlFor="place-name">
              地点名称 <span className="req-dot">*</span>
            </label>
            <input
              id="place-name"
              type="text"
              className="ya-input"
              placeholder="例如：重庆 XX 废弃水泥厂"
              maxLength={160}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (formError) setFormError(null);
              }}
            />

            <label className="form-label" htmlFor="place-addr" style={{ marginTop: 12 }}>
              地址（可选）
            </label>
            <input
              id="place-addr"
              type="text"
              className="ya-input"
              placeholder="可由高德带出，解析失败也可留空"
              maxLength={500}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>

          {/* 3. Status + Access Status + Conditional Access Info Date */}
          <div className="form-section">
            <div className="form-label">个人状态</div>
            <div className="chip-row">
              {PLACE_STATUS_ORDER.map((st) => (
                <button
                  key={st}
                  type="button"
                  className={`ya-chip ${status === st ? 'selected' : ''}`}
                  onClick={() => setStatus(st)}
                >
                  {PLACE_STATUS_LABELS[st]}
                </button>
              ))}
            </div>

            <div className="form-label" style={{ marginTop: 14 }}>
              能不能进
            </div>
            <div className="chip-row">
              {ACCESS_STATUS_ORDER.map((acc) => (
                <button
                  key={acc}
                  type="button"
                  className={`ya-chip ${accessStatus === acc ? 'selected' : ''}`}
                  onClick={() => {
                    setAccessStatus(acc);
                    if (acc === 'unknown') setAccessInfoDate('');
                  }}
                >
                  {ACCESS_STATUS_LABELS[acc]}
                </button>
              ))}
            </div>

            {/* Only visible when accessStatus is allowed / blocked (PRD §10) */}
            {accessStatus !== 'unknown' && (
              <div className="conditional-date">
                <label className="form-label" htmlFor="place-access-date">
                  情报时间（可选，如 2026-11 或 2026-11-03）
                </label>
                <input
                  id="place-access-date"
                  type="text"
                  className="ya-input"
                  placeholder="2026-11"
                  value={accessInfoDate}
                  onChange={(e) => setAccessInfoDate(e.target.value)}
                />
              </div>
            )}
          </div>

          {/* 4. Category (presets + inline custom) & Tags */}
          <div className="form-section">
            <div className="form-label-row">
              <span className="form-label">类型</span>
              <button
                type="button"
                className="text-act-btn"
                onClick={() => setCustomCategoryMode((v) => !v)}
              >
                {customCategoryMode ? '从已有类型选择' : '+ 自定义类型'}
              </button>
            </div>
            {customCategoryMode ? (
              <input
                type="text"
                className="ya-input"
                placeholder="输入新类型名称，如 废弃铁路"
                maxLength={64}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
            ) : (
              <div className="chip-row">
                {mergedCategories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`ya-chip ${category === cat ? 'selected' : ''}`}
                    onClick={() => setCategory((prev) => (prev === cat ? '' : cat))}
                  >
                    {cat}
                  </button>
                ))}
              </div>
            )}

            <div className="tag-editor extra-categories">
              <div className="form-label-row">
                <label className="form-label" htmlFor="place-extra-category">
                  补充分类（可选）
                </label>
                {additionalCategories.length > 0 && (
                  <span className="route-muted ya-mono">{additionalCategories.length} / 16</span>
                )}
              </div>
              {additionalCategories.length > 0 && (
                <div className="chip-row">
                  {additionalCategories.map((item) => (
                    <span key={item} className="detail-tag ya-sunken">
                      <span>{item}</span>
                      <button
                        type="button"
                        className="detail-tag-x"
                        aria-label={`移除分类 ${item}`}
                        onClick={() =>
                          setAdditionalCategories((current) =>
                            current.filter((entry) => entry !== item),
                          )
                        }
                      >
                        <X size={11} strokeWidth={2.2} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="tag-input-row">
                <input
                  id="place-extra-category"
                  className="ya-input"
                  type="text"
                  value={categoryInput}
                  placeholder="输入补充分类后回车，或点下方快速选择"
                  maxLength={64}
                  onChange={(e) => setCategoryInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      addCategory();
                    }
                  }}
                />
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary"
                  disabled={!canAddCategory}
                  onClick={addCategory}
                >
                  添加
                </button>
              </div>
              {mergedCategories.filter(
                (item) => item !== category.trim() && !additionalCategories.includes(item),
              ).length > 0 && (
                <div className="tag-suggest-row">
                  {mergedCategories
                    .filter((item) => item !== category.trim() && !additionalCategories.includes(item))
                    .slice(0, 8)
                    .map((item) => (
                      <button
                        key={`sug-cat-${item}`}
                        type="button"
                        className="tag-suggest-pill"
                        disabled={additionalCategories.length >= 16}
                        onClick={() =>
                          setAdditionalCategories((current) =>
                            current.includes(item) || current.length >= 16
                              ? current
                              : [...current, item],
                          )
                        }
                      >
                        + {item}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="form-label" style={{ marginTop: 14 }}>标签</div>
            <div className="tag-editor">
              {tags.length > 0 && (
                <div className="chip-row" style={{ marginBottom: 8 }}>
                  {tags.map((tag) => (
                    <span key={tag} className="detail-tag ya-sunken">
                      <span># {tag}</span>
                      <button
                        type="button"
                        className="detail-tag-x"
                        onClick={() => setTags((prev) => prev.filter((t) => t !== tag))}
                      >
                        <X size={11} strokeWidth={2.2} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              <div className="tag-input-row">
                <input
                  type="text"
                  className="ya-input"
                  placeholder="输入标签回车添加，如 日落、无人机"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ',') {
                      e.preventDefault();
                      addTag(tagInput);
                    }
                  }}
                />
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary"
                  onClick={() => addTag(tagInput)}
                  disabled={!tagInput.trim()}
                >
                  添加
                </button>
              </div>
              {availableTags.filter((t) => !tags.includes(t)).length > 0 && (
                <div className="tag-suggest-row">
                  {availableTags
                    .filter((t) => !tags.includes(t))
                    .slice(0, 8)
                    .map((t) => (
                      <button
                        key={t}
                        type="button"
                        className="tag-suggest-pill"
                        onClick={() => addTag(t)}
                      >
                        + {t}
                      </button>
                    ))}
                </div>
              )}
            </div>
          </div>

          {/* 5. Notes (Normal + Transport) */}
          <div className="form-section">
            <label className="form-label" htmlFor="place-note">
              普通备注
            </label>
            <textarea
              id="place-note"
              className="ya-textarea"
              placeholder="门口情况、怎么绕进去、最佳光线时间…"
              maxLength={10000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />

            <label className="form-label" htmlFor="place-transport" style={{ marginTop: 12 }}>
              交通备注（最后一公里）
            </label>
            <textarea
              id="place-transport"
              className="ya-textarea"
              style={{ minHeight: 58 }}
              placeholder="地铁出站步行距离、公交班次、好不好打车…"
              maxLength={10000}
              value={transportNote}
              onChange={(e) => setTransportNote(e.target.value)}
            />
          </div>

          {/* 6. External links + Xiaohongshu share text extractor */}
          <div className="form-section">
            <div className="form-label-row">
              <span className="form-label">外部链接 / 小红书分享文案</span>
              <button
                type="button"
                className="text-act-btn"
                onClick={() => setShowManualLink((v) => !v)}
              >
                {showManualLink ? '收起手动填网址' : '+ 手动填网址'}
              </button>
            </div>

            <div className="share-extract-box">
              <textarea
                className="ya-textarea"
                style={{ minHeight: 56 }}
                placeholder="直接粘贴小红书整段分享文案或链接…"
                value={shareText}
                onChange={(e) => {
                  setShareText(e.target.value);
                  setExtractFallback(null);
                  setExtractMessage(null);
                }}
              />
              <div className="share-extract-actions">
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary ya-btn-sm"
                  onClick={() => void handleExtractShareText()}
                  disabled={extracting || !shareText.trim()}
                >
                  <Sparkles size={13} strokeWidth={1.85} />
                  <span>{extracting ? '识别中…' : '识别链接'}</span>
                </button>
                {extractFallback && (
                  <button
                    type="button"
                    className="ya-btn ya-btn-primary ya-btn-sm"
                    onClick={handlePutFallbackIntoNote}
                  >
                    把整段文字放入备注
                  </button>
                )}
              </div>
              {extractMessage && (
                <div className={`field-feedback ${extractFallback ? 'warn' : 'ok'}`}>
                  {extractMessage}
                </div>
              )}
            </div>

            {showManualLink && (
              <div className="manual-link-box ya-sunken">
                <input
                  type="url"
                  className="ya-input"
                  placeholder="https://..."
                  value={manualUrl}
                  onChange={(e) => setManualUrl(e.target.value)}
                />
                <input
                  type="text"
                  className="ya-input"
                  placeholder="标题（可选）"
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                />
                <button
                  type="button"
                  className="ya-btn ya-btn-secondary ya-btn-sm"
                  onClick={handleAddManualLink}
                >
                  加入链接列表
                </button>
              </div>
            )}

            {links.length > 0 && (
              <div className="form-links-list">
                {links.map((lk, idx) => (
                  <div key={`${lk.url}-${idx}`} className="form-link-item ya-sunken">
                    <Link2 size={14} strokeWidth={1.75} />
                    <div className="form-link-text">
                      <div className="form-link-title">{lk.title || lk.url}</div>
                      {lk.title && <div className="form-link-url">{lk.url}</div>}
                    </div>
                    <button
                      type="button"
                      className="ya-icon-btn"
                      onClick={() => setLinks((prev) => prev.filter((_, i) => i !== idx))}
                      aria-label="删除链接"
                    >
                      <Trash2 size={14} strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 7. Queued reference images (create mode) */}
          {mode === 'create' && (
            <div className="form-section">
              <div className="form-label-row">
                <span className="form-label">参考图（最多 5 张，地点保存后自动上传）</span>
                <span className="form-count ya-mono">{pendingImages.length} / 5</span>
              </div>
              <div className="pending-images-grid">
                {pendingImages.map((img) => (
                  <div key={img.id} className={`pending-img-card ${img.status}`}>
                    <img src={img.previewUrl} alt="待上传参考图" />
                    <button
                      type="button"
                      className="pending-img-del"
                      onClick={() => {
                        URL.revokeObjectURL(img.previewUrl);
                        setPendingImages((prev) => prev.filter((x) => x.id !== img.id));
                      }}
                      aria-label="移除图片"
                    >
                      <X size={12} strokeWidth={2.2} />
                    </button>
                    {img.status === 'uploading' && (
                      <span className="pending-img-badge">上传中…</span>
                    )}
                    {img.status === 'done' && (
                      <span className="pending-img-badge ok">已上传</span>
                    )}
                    {img.status === 'error' && (
                      <div className="pending-img-error">
                        <span>{img.error || '失败'}</span>
                        {savedPlaceId && (
                          <button
                            type="button"
                            onClick={() => void uploadSinglePending(savedPlaceId, img.id, img.file)}
                          >
                            重试
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                ))}

                {pendingImages.length < 5 && (
                  <button
                    type="button"
                    className="pending-img-add ya-sunken"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <ImagePlus size={18} strokeWidth={1.75} />
                    <span>选图</span>
                  </button>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
                multiple
                hidden
                onChange={handleQueueImages}
              />
            </div>
          )}
          {/* Scrollable end-of-form save button on mobile (zero permanent sticky bottom bar) */}
          {isMobile && (
            <div className="am-form-inline-submit">
              <button
                type="submit"
                className="am-detail-primary-cta"
                disabled={saving || Boolean(savedPlaceId)}
              >
                {saving ? (
                  <>
                    <span className="ya-breathe" style={{ background: 'currentColor' }} />
                    <span>保存中…</span>
                  </>
                ) : savedPlaceId ? (
                  <span>地点已保存</span>
                ) : (
                  <span>{mode === 'create' ? '保存地点' : '保存修改'}</span>
                )}
              </button>
            </div>
          )}
        </div>

        {!isMobile && (
          <div className="form-footer">
            {formError && (
              <div className="form-error-banner" role="alert">
                <span className="ya-dot error" />
                <span>{formError}</span>
              </div>
            )}
            <div className="form-footer-btns">
              <button type="button" className="ya-btn ya-btn-secondary" onClick={onClose}>
                {savedPlaceId ? '完成' : '取消'}
              </button>
              <button
                type="submit"
                className="ya-btn ya-btn-primary form-submit-btn"
                disabled={saving || Boolean(savedPlaceId)}
              >
                {saving ? (
                  <>
                    <span className="ya-breathe" style={{ background: 'currentColor' }} />
                    <span>保存中…</span>
                  </>
                ) : savedPlaceId ? (
                  <span>地点已保存</span>
                ) : (
                  <>
                    <Plus size={16} strokeWidth={2} />
                    <span>{mode === 'create' ? '保存地点' : '保存修改'}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </form>
    </aside>
  );
}
