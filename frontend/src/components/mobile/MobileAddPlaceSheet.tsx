import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardPaste,
  Crosshair,
  Link2,
  MapPin,
  PenLine,
  Search,
  X,
} from 'lucide-react';
import { api, getFriendlyErrorMessage } from '../../api/client';
import type { LinkParseResult } from '../../api/types';
import { GLASS_SPRING } from '../../utils/glassOptics';

export interface MobileAddDraftPrefill {
  name?: string;
  address?: string;
  category?: string;
  tags?: string[];
  note?: string;
  linkUrl?: string;
  linkTitle?: string;
}

interface MobileAddPlaceSheetProps {
  open: boolean;
  onClose: () => void;
  onProceedToForm: (prefill?: MobileAddDraftPrefill) => void;
  onPickOnMap: () => void;
  onMarkCurrentLocation: () => void;
}

const LINK_OR_SHARE_RE = /https?:\/\/|xhslink|xiaohongshu|douyin|dianping|【|】/i;

/**
 * Mobile "添加地点" sheet:
 * Every card and row is directly actionable — pasting a social share link (via top input
 * or the one-tap clipboard row) automatically parses it and reveals the preview card.
 */
export function MobileAddPlaceSheet({
  open,
  onClose,
  onProceedToForm,
  onPickOnMap,
  onMarkCurrentLocation,
}: MobileAddPlaceSheetProps) {
  const [inputText, setInputText] = useState('');
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<LinkParseResult | null>(null);
  const [parseError, setParseError] = useState('');
  const [inlineHint, setInlineHint] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const lastParsedTextRef = useRef('');
  const parseSeqRef = useRef(0);

  const trimmed = inputText.trim();
  const looksLikeLinkOrShare = LINK_OR_SHARE_RE.test(trimmed);

  const resetState = useCallback(() => {
    parseSeqRef.current += 1;
    lastParsedTextRef.current = '';
    setInputText('');
    setParsing(false);
    setParsed(null);
    setParseError('');
    setInlineHint('');
  }, []);

  useEffect(() => {
    if (!open) {
      resetState();
    }
  }, [open, resetState]);

  const runParse = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (!text) return;
    const seq = ++parseSeqRef.current;
    lastParsedTextRef.current = text;
    setParsing(true);
    setParseError('');
    setInlineHint('');
    try {
      const result = await api.parseLink(text);
      if (parseSeqRef.current !== seq) return;
      setParsed(result);
    } catch (error) {
      if (parseSeqRef.current !== seq) return;
      setParsed(null);
      setParseError(getFriendlyErrorMessage(error, '链接识别失败，可直接点右上角 ✓ 进入表单填写'));
    } finally {
      if (parseSeqRef.current === seq) {
        setParsing(false);
      }
    }
  }, []);

  // Automatically trigger link parsing shortly after a link or share snippet enters the box
  useEffect(() => {
    if (!open || !trimmed || !looksLikeLinkOrShare) return;
    if (lastParsedTextRef.current === trimmed) return;
    const timer = window.setTimeout(() => {
      void runParse(trimmed);
    }, 320);
    return () => window.clearTimeout(timer);
  }, [open, trimmed, looksLikeLinkOrShare, runParse]);

  const handleClipboardPaste = async () => {
    setInlineHint('');
    setParseError('');
    try {
      if (!navigator.clipboard?.readText) {
        throw new Error('clipboard_unavailable');
      }
      const clipText = (await navigator.clipboard.readText()).trim();
      if (!clipText) {
        setInlineHint('剪贴板目前是空的，复制分享链接后再点一次即可');
        inputRef.current?.focus();
        return;
      }
      setInputText(clipText);
      setParsed(null);
      if (LINK_OR_SHARE_RE.test(clipText)) {
        void runParse(clipText);
      } else {
        setInlineHint('已粘贴内容，点右上角 ✓ 可直接带入表单');
        inputRef.current?.focus();
      }
    } catch {
      setInlineHint('当前浏览器限制自动读取剪贴板，请直接长按上方输入框粘贴，粘完会自动识别');
      inputRef.current?.focus();
    }
  };

  const handleConfirm = () => {
    if (parsed) {
      onProceedToForm({
        name: parsed.suggestedName || parsed.title || undefined,
        address: parsed.suggestedAddress || undefined,
        category: parsed.suggestedCategory || undefined,
        tags: parsed.suggestedTags?.length ? parsed.suggestedTags : undefined,
        note: parsed.suggestedNote || undefined,
        linkUrl: parsed.url || undefined,
        linkTitle: parsed.title || undefined,
      });
      resetState();
      onClose();
      return;
    }

    onProceedToForm(
      trimmed && !looksLikeLinkOrShare
        ? { name: trimmed }
        : trimmed
          ? { note: trimmed }
          : undefined,
    );
    resetState();
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="modal-scrim bottom"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
        >
          <motion.section
            className="am-add-sheet am-sheet-full"
            aria-label="添加地点"
            initial={{ y: 64, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 56, opacity: 0 }}
            transition={GLASS_SPRING}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="am-grabber-bar" style={{ marginTop: 8, marginBottom: 0 }} aria-hidden="true" />
            <div className="am-add-head">
              <button
                type="button"
                className="am-circle-close"
                data-glass-tier="dew"
                onClick={onClose}
                aria-label="返回"
              >
                <ChevronLeft size={19} strokeWidth={2.2} />
              </button>
              <h3>添加地点</h3>
              <button
                type="button"
                className="am-circle-confirm"
                onClick={handleConfirm}
                aria-label="继续填写地点"
                title="进入完整地点表单"
              >
                <Check size={19} strokeWidth={2.5} />
              </button>
            </div>

            {/* Search or paste social link capsule */}
            <div className="am-add-input-box">
              <div className="am-add-search-pill">
                <Search size={16} strokeWidth={2} className="am-search-ico" />
                <input
                  ref={inputRef}
                  type="text"
                  className="am-add-search-input"
                  placeholder="输入地点名，或直接粘贴分享链接…"
                  value={inputText}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setInputText(nextVal);
                    if (parsed) setParsed(null);
                    if (parseError) setParseError('');
                    if (inlineHint) setInlineHint('');
                    if (!nextVal.trim()) {
                      lastParsedTextRef.current = '';
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text').trim();
                    if (pasted && LINK_OR_SHARE_RE.test(pasted)) {
                      // Parse immediately on paste without waiting for debounce
                      window.setTimeout(() => void runParse(pasted), 0);
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (looksLikeLinkOrShare && !parsed && !parsing) {
                        void runParse(trimmed);
                      } else {
                        handleConfirm();
                      }
                    }
                  }}
                />
                {parsing ? (
                  <span className="ya-breathe" aria-label="正在识别链接" />
                ) : inputText ? (
                  <button
                    type="button"
                    className="am-input-clear"
                    onClick={resetState}
                    aria-label="清空输入"
                  >
                    <X size={13} strokeWidth={2.2} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="am-inline-paste-btn"
                    onClick={() => void handleClipboardPaste()}
                  >
                    粘贴
                  </button>
                )}
              </div>

              {inlineHint && <p className="am-add-inline-hint">{inlineHint}</p>}
            </div>

            <div className="am-add-scroll">
              {parseError && (
                <p className="form-error-banner" role="alert">
                  {parseError}
                </p>
              )}

              {parsing && (
                <div className="am-card am-parsing-card">
                  <span className="ya-breathe" />
                  <span>正在拆解链接里的地点信息…</span>
                </div>
              )}

              {parsed && !parsing && (
                <div className="am-card am-parsed-card">
                  <div className="am-parsed-head">
                    <span className="am-parsed-badge">
                      <Link2 size={13} strokeWidth={2} />
                      <span>{parsed.aiEnhanced ? '已自动拆分字段' : '已提取链接信息'}</span>
                    </span>
                    {parsed.suggestedCategory && (
                      <span className="ya-badge primary">{parsed.suggestedCategory}</span>
                    )}
                  </div>
                  <div className="am-parsed-title">
                    {parsed.suggestedName || parsed.title || '未提取到地名（可在下一步补填）'}
                  </div>
                  {parsed.suggestedAddress && (
                    <div className="am-parsed-sub">地址：{parsed.suggestedAddress}</div>
                  )}
                  {parsed.url && <div className="am-parsed-url">{parsed.url}</div>}
                  {parsed.suggestedTags.length > 0 && (
                    <div className="am-parsed-tags">
                      {parsed.suggestedTags.map((tag) => (
                        <span key={tag} className="ya-badge neutral">
                          # {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {!parsed.aiEnhanced && (
                    <div className="am-parsed-hint">
                      已提取基础信息，进入表单后可继续补充坐标和标签。
                    </div>
                  )}
                  <button
                    type="button"
                    className="ya-btn ya-btn-primary am-full-btn"
                    onClick={handleConfirm}
                  >
                    带入表单并落针保存
                  </button>
                </div>
              )}

              {/* All directly actionable creation methods in one clean grouped card */}
              <div className="am-section-kicker">快捷落点方式</div>
              <div className="am-card am-grouped-list">
                <div className="am-list-row-wrap">
                  <button
                    type="button"
                    className="am-list-row"
                    onClick={() => void handleClipboardPaste()}
                  >
                    <span className="am-action-icon-circle">
                      <ClipboardPaste size={18} strokeWidth={1.9} />
                    </span>
                    <span className="am-list-main">
                      <span className="am-list-title">粘贴剪贴板链接自动识别</span>
                      <span className="am-list-sub">支持小红书、抖音、网页分享文案</span>
                    </span>
                    <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                  </button>
                </div>

                <div className="am-list-row-wrap">
                  <button
                    type="button"
                    className="am-list-row"
                    onClick={() => {
                      onClose();
                      onPickOnMap();
                    }}
                  >
                    <span className="am-action-icon-circle">
                      <MapPin size={18} strokeWidth={1.9} />
                    </span>
                    <span className="am-list-main">
                      <span className="am-list-title">在地图上点选落针</span>
                      <span className="am-list-sub">回到地图点击任意位置精准定坐标</span>
                    </span>
                    <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                  </button>
                </div>

                <div className="am-list-row-wrap">
                  <button
                    type="button"
                    className="am-list-row"
                    onClick={() => {
                      onClose();
                      onMarkCurrentLocation();
                    }}
                  >
                    <span className="am-action-icon-circle">
                      <Crosshair size={18} strokeWidth={1.9} />
                    </span>
                    <span className="am-list-main">
                      <span className="am-list-title">标记我当前的位置</span>
                      <span className="am-list-sub">读取当前 GPS 坐标并立刻创建地点</span>
                    </span>
                    <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                  </button>
                </div>

                <div className="am-list-row-wrap">
                  <button
                    type="button"
                    className="am-list-row"
                    onClick={handleConfirm}
                  >
                    <span className="am-action-icon-circle">
                      <PenLine size={18} strokeWidth={1.9} />
                    </span>
                    <span className="am-list-main">
                      <span className="am-list-title">手动填写完整地点资料</span>
                      <span className="am-list-sub">支持搜索地点、上传参考图、打标签</span>
                    </span>
                    <ChevronRight size={16} strokeWidth={2} className="am-muted-chevron" />
                  </button>
                </div>
              </div>
            </div>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
