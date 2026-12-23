import { useEffect, useMemo, useState } from 'react';
import type { StickerContent } from '../../utils/messageContent';
import { readStickerBlob, writeStickerBlob } from '../../utils/stickerCache';
import { fetchStickerBlob, resolveStickerURL } from '../../utils/stickerApi';

/**
 * 表情气泡内容。
 *
 * 与 Android/iOS 保持一致的三点行为：
 * - 表情当作「裸素材」直接铺在气泡里，不加背景、不裁圆角，动图保持原始动效；
 * - 素材优先读本地 IndexedDB 缓存，断网也能看；
 * - 消息里只有 assetID 时先换取签名地址再下载，失败时不阻塞消息其他内容。
 */

const DEFAULT_SIZE = 128;
const MAX_SIZE = 128;

function sizeOf(sticker: StickerContent): { width: number; height: number } {
  const w = Number(sticker.width) || 0;
  const h = Number(sticker.height) || 0;
  if (w > 0 && h > 0) {
    const scale = Math.min(1, MAX_SIZE / Math.max(w, h));
    return { width: Math.round(w * scale), height: Math.round(h * scale) };
  }
  return { width: DEFAULT_SIZE, height: DEFAULT_SIZE };
}

export default function StickerImage({ sticker, alt }: { sticker: StickerContent; alt?: string }) {
  const assetID = sticker.assetID || '';
  const legacyURL = sticker.url || '';
  const version = sticker.version ?? 1;
  const stickerID = sticker.stickerID || '';
  const label = alt || sticker.altText || '表情';
  const { width, height } = sizeOf(sticker);

  const cacheKey = useMemo(() => {
    if (assetID) return `asset:${assetID}:${version}`;
    if (legacyURL) return `url:${stickerID || legacyURL}`;
    return '';
  }, [assetID, legacyURL, version, stickerID]);

  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let revoked: string | null = null;

    const showBlob = (blob: Blob) => {
      if (cancelled) return;
      const objectURL = URL.createObjectURL(blob);
      revoked = objectURL;
      setSrc(objectURL);
      setFailed(false);
    };

    const run = async () => {
      if (!cacheKey) {
        setFailed(true);
        return;
      }
      const cached = await readStickerBlob(cacheKey);
      if (cancelled) return;
      if (cached) {
        showBlob(cached);
        return;
      }
      // 新协议只有 assetID：先用当前登录 Token 换签名地址；旧协议直接用消息里的 url
      const remote = assetID ? await resolveStickerURL(assetID, false) : '';
      const target = remote || legacyURL;
      if (!target) {
        setFailed(true);
        return;
      }
      const blob = await fetchStickerBlob(target);
      if (cancelled) return;
      if (blob) {
        void writeStickerBlob(cacheKey, blob);
        showBlob(blob);
        return;
      }
      if (!assetID) {
        // 直连地址仍可用时先显示，下次联网再落缓存
        setSrc(target);
        setFailed(false);
      } else {
        setFailed(true);
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (revoked) URL.revokeObjectURL(revoked);
    };
  }, [assetID, legacyURL, cacheKey]);

  if (failed && !src) {
    return (
      <span
        role="img"
        aria-label={label}
        style={{
          display: 'inline-flex',
          width,
          height,
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 12,
          color: 'rgba(0,0,0,0.45)',
          border: '1px dashed rgba(0,0,0,0.15)',
          borderRadius: 6,
        }}
      >
        表情
      </span>
    );
  }

  // 还在解析/下载时不要渲染空 src（浏览器会重新请求当前页面），留一个等尺寸透明占位避免布局跳动
  if (!src) return <span aria-hidden style={{ display: 'inline-block', width, height }} />;

  return (
    <img
      src={src}
      alt={label}
      width={width}
      height={height}
      draggable={false}
      style={{ display: 'block', width, height, objectFit: 'contain', background: 'transparent' }}
      onError={() => setFailed(true)}
    />
  );
}