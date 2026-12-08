import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronRight,
  Crosshair,
  Link2,
  MapPin,
  PenLine,
  Search,
  Sparkles,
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

/**
 * Apple Maps iOS 26 "添加地点" sheet (图5):
 * Replaces Siri Suggestions with Xiaohongshu / social-platform link parsing & auto-fill,
 * plus one-tap map pin pick, current-location mark, and manual form entry.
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

  const trimmed = inputText.trim();
  const looksLikeLinkOrShare = /https?:\/\/|xhslink|xiaohongshu|douyin|dianping|【|】/i.test(
    trimmed,
  );

  const handleParse = async () => {
    if (!trimmed || parsing) return;
    setParsing(true);
    setParseError('');
    try {
      const result = await api.parseLink(trimmed);
      setParsed(result);
    } catch (error) {
      setParseError(getFriendlyErrorMessage(error, '链接识别失败，可直接带入完整表单手动填写'));
    } finally {
      setParsing(false);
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
      setInputText('');
      setParsed(null);
      setParseError('');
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
    setInputText('');
    setParsed(null);
    setParseError('');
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
                aria-label="关闭添加地点"
              >
                <X size={18} strokeWidth={2.2} />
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
                  type="text"
                  className="am-add-search-input"
                  placeholder="输入地点名，或粘贴小红书/分享链接…"
                  value={inputText}
                  onChange={(e) => {
                    setInputText(e.target.value);
                    if (parsed) setParsed(null);
                    if (parseError) setParseError('');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      if (looksLikeLinkOrShare) {
                        void handleParse();
                      } else {
                        handleConfirm();
                      }
                    }
                  }}
                />
                {inputText && (
                  <button
                    type="button"
                    className="am-input-clear"
                    onClick={() => {
                      setInputText('');
                      setParsed(null);
                      setParseError('');
                    }}
                    aria-label="清空输入"
                  >
                    <X size={13} strokeWidth={2.2} />
                  </button>
                )}
              </div>

              {trimmed && (
                <button
                  type="button"
                  className="am-parse-trigger-btn"
                  disabled={parsing}
                  onClick={() => void handleParse()}
                >
                  {parsing ? <span className="ya-breathe" /> : <Sparkles size={15} strokeWidth={2} />}
                  <span>{parsing ? '正在读取并拆解链接…' : '读取链接并拆分字段'}</span>
                </button>
              )}
            </div>

            <div className="am-add-scroll">
              {/* Link extraction & AI auto-fill preview card */}
              <div className="am-section-kicker">小红书 / 社媒链接自动拆解</div>

              {parseError && (
                <p className="form-error-banner" role="alert">
                  {parseError}
                </p>
              )}

              {parsed ? (
                <div className="am-card am-parsed-card">
                  <div className="am-parsed-head">
                    <span className="am-parsed-badge">
                      <Link2 size={13} strokeWidth={2} />
                      <span>{parsed.aiEnhanced ? '已智能拆分字段' : '已提取链接与标题'}</span>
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
                      当前为规则提取；Codex 接入 AI 解析接口后会自动补全地名、地址、分类和备注。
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
              ) : (
                <div className="am-card am-link-guide-card">
                  <span className="am-action-icon-circle">
                    <Sparkles size={18} strokeWidth={1.9} />
                  </span>
                  <div className="am-link-guide-body">
                    <div className="am-list-title">粘贴整段小红书 / 抖音 / 网页分享文案</div>
                    <div className="am-list-sub am-wrap-sub">
                      自动提取链接、标题与地点信息，一步带入收藏表单。
                    </div>
                  </div>
                </div>
              )}

              {/* Quick creation methods aligned to Mobile Design Spec v1 (single-tone blue icons + muted chevron) */}
              <div className="am-section-kicker">快捷落点方式</div>
              <div className="am-card am-grouped-list">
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
                      <span className="am-list-sub">支持搜索高德 POI、上传参考图、打标签</span>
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
