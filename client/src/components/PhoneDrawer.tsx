import React, { useEffect, useState } from 'react';
import {
  Battery,
  CheckCircle2,
  Eye,
  Radio,
  RotateCcw,
  Signal,
  Smartphone,
  Wifi,
  X,
  ZoomIn,
} from 'lucide-react';
import { requestDebrief } from '../services/api';
import { useGameStore } from '../store/gameStore';
import { ChannelCategory, NewsPost } from '../types/game';

/**
 * Generates a stylized OSINT/eyewitness photo on Canvas from the captured 3D WebGL
 * strike snapshot (or fallback satellite tile) with realistic filter & channel watermark.
 */
function useStylizedPhoto(
  baseImageUrl: string | null,
  style: NewsPost['photoStyle'],
  watermark?: string
): string | null {
  const [rendered, setRendered] = useState<string | null>(null);

  useEffect(() => {
    if (!baseImageUrl) return;
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 400;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Crop & draw image (with subtle handheld horizon tilt for civilian smartphone photos)
      const isCivilian = style === 'phone_civilian';
      const zoomPad = isCivilian ? 1.09 : 1.0;
      const scale = Math.max(canvas.width / img.width, canvas.height / img.height) * zoomPad;
      const w = img.width * scale;
      const h = img.height * scale;

      ctx.save();
      if (isCivilian) {
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(-0.042); // ~2.4 deg handheld horizon tilt
        ctx.filter = 'contrast(1.18) saturate(0.88) blur(0.6px)';
        ctx.drawImage(img, -w / 2, -h / 2, w, h);
      } else {
        const x = (canvas.width - w) / 2;
        const y = (canvas.height - h) / 2;
        ctx.filter =
          style === 'osint_drone'
            ? 'contrast(1.35) saturate(0.65) brightness(0.95)'
            : 'contrast(1.25) saturate(0.8)';
        ctx.drawImage(img, x, y, w, h);
      }
      ctx.restore();
      ctx.filter = 'none';

      // Vignette
      const grad = ctx.createRadialGradient(
        canvas.width / 2,
        canvas.height / 2,
        120,
        canvas.width / 2,
        canvas.height / 2,
        380
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, 'rgba(0,0,0,0.58)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle sensor grain / scanlines for satellite/drone or smartphone grain for civilian
      if (!isCivilian) {
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(canvas.width / 2 - 22, canvas.height / 2);
        ctx.lineTo(canvas.width / 2 + 22, canvas.height / 2);
        ctx.moveTo(canvas.width / 2, canvas.height / 2 - 22);
        ctx.lineTo(canvas.width / 2, canvas.height / 2 + 22);
        ctx.stroke();
      } else {
        // Smartphone high-ISO grain & subtle atmospheric haze
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const px = imgData.data;
        let noiseSeed = 4219;
        for (let i = 0; i < px.length; i += 4) {
          noiseSeed = (noiseSeed * 16807) % 2147483647;
          const n = ((noiseSeed % 29) - 14) * 0.9;
          px[i] = Math.max(0, Math.min(255, px[i] + n));
          px[i + 1] = Math.max(0, Math.min(255, px[i + 1] + n));
          px[i + 2] = Math.max(0, Math.min(255, px[i + 2] + n));
        }
        ctx.putImageData(imgData, 0, 0);

        ctx.fillStyle = 'rgba(239, 68, 68, 0.06)';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      // Channel Watermark
      if (watermark) {
        ctx.font = 'bold 16px monospace';
        const metrics = ctx.measureText(watermark);
        const padX = 10;
        const boxW = metrics.width + padX * 2;
        const boxH = 26;
        const bx = canvas.width - boxW - 14;
        const by = canvas.height - boxH - 14;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.62)';
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.fillText(watermark, bx + padX, by + 18);
      }

      // Timestamp stamp
      const now = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
      ctx.font = '12px monospace';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fillText(style === 'phone_civilian' ? 'LIVE • ОЧЕВИДЕЦ' : `BDA // ${now}`, 14, 24);

      setRendered(canvas.toDataURL('image/jpeg', 0.86));
    };
    img.src = baseImageUrl;
    return () => {
      cancelled = true;
    };
  }, [baseImageUrl, style, watermark]);

  return rendered;
}

const PostPhoto: React.FC<{
  post: NewsPost;
  fallbackSource: string | null;
  onExpand: (url: string, caption: string) => void;
}> = ({ post, fallbackSource, onExpand }) => {
  const rendered = useStylizedPhoto(fallbackSource, post.photoStyle, post.photoWatermark);
  if (!rendered) {
    return (
      <div className="h-36 rounded-lg bg-slate-900 border border-slate-800 animate-pulse flex items-center justify-center font-mono text-[10px] text-slate-500">
        Обработка медиафайла...
      </div>
    );
  }
  return (
    <button
      onClick={() => onExpand(rendered, post.photoCaption || post.channelName)}
      className="group relative w-full rounded-lg overflow-hidden border border-slate-700/80 block text-left"
    >
      <img src={rendered} alt={post.photoCaption || 'Фото с места'} className="w-full h-40 object-cover" />
      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition-colors flex items-center justify-center">
        <span className="opacity-0 group-hover:opacity-100 transition-opacity px-2.5 py-1 rounded-full bg-black/75 text-white font-mono text-[10px] flex items-center gap-1">
          <ZoomIn className="w-3 h-3" /> Открыть
        </span>
      </div>
      {post.photoCaption && (
        <div className="px-2 py-1 bg-slate-950/90 text-[10px] text-slate-400 truncate">
          {post.photoCaption}
        </div>
      )}
    </button>
  );
};

export const PhoneDrawer: React.FC = () => {
  const {
    phase,
    mission,
    ammo,
    strikeData,
    capturedStrikeSnapshot,
    bdaAerialSnapshot,
    eyewitnessGroundSnapshot,
    deliveredPosts,
    phoneOpen,
    pushToast,
    togglePhone,
    clearPushToast,
    returnForReattack,
    setDebrief,
    setErrorMessage,
  } = useGameStore();

  const remainingAmmo = ammo.fpv + ammo.missile;

  const [filter, setFilter] = useState<'all' | ChannelCategory>('all');
  const [lightbox, setLightbox] = useState<{ url: string; caption: string } | null>(null);
  const [debriefing, setDebriefing] = useState(false);

  // Auto-hide push toast after 5s
  useEffect(() => {
    if (!pushToast) return;
    const t = setTimeout(() => clearPushToast(), 5000);
    return () => clearTimeout(t);
  }, [pushToast, clearPushToast]);

  const fallbackSatelliteUrl = strikeData
    ? `/api/osm/satellite-tile?lat=${strikeData.impactLat}&lng=${strikeData.impactLng}&span=500`
    : null;

  const aerialPhotoSource = bdaAerialSnapshot || capturedStrikeSnapshot || fallbackSatelliteUrl;
  const civilianPhotoSource = eyewitnessGroundSnapshot || aerialPhotoSource;

  const filteredPosts =
    filter === 'all'
      ? deliveredPosts
      : deliveredPosts.filter((p) => p.channelCategory === filter);

  const nowStr = new Date().toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
  });

  const handleDebrief = async () => {
    if (!mission) return;
    setDebriefing(true);
    try {
      const data = await requestDebrief(mission.missionId);
      setDebrief(data);
    } catch (err) {
      setErrorMessage(`Ошибка завершения разбора: ${(err as Error).message}`);
    } finally {
      setDebriefing(false);
    }
  };

  return (
    <>
      {/* Floating Push Notification Toast (when phone is closed) */}
      {!phoneOpen && pushToast && (
        <button
          onClick={() => togglePhone(true)}
          className="fixed top-16 right-4 z-[1100] w-80 bg-[#151c26]/95 backdrop-blur-md border border-emerald-500/60 rounded-2xl p-3 shadow-2xl text-left hover:bg-[#1a2230] transition-all animate-bounce"
          style={{ animationIterationCount: 1 }}
        >
          <div className="flex items-center justify-between gap-2 mb-1">
            <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-emerald-400">
              <Smartphone className="w-3.5 h-3.5" />
              <span className="truncate">{pushToast.channelName}</span>
            </div>
            <span className="font-mono text-[10px] text-slate-400">сейчас</span>
          </div>
          <p className="text-xs text-slate-200 line-clamp-2 leading-snug">{pushToast.preview}</p>
        </button>
      )}

      {/* Slide-out Realistic Smartphone Drawer */}
      <div
        className={`fixed top-14 right-3 bottom-3 z-[1050] w-[355px] max-w-[calc(100vw-24px)] transition-transform duration-300 ease-out ${
          phoneOpen ? 'translate-x-0' : 'translate-x-[120%] pointer-events-none'
        }`}
      >
        <div className="w-full h-full rounded-[32px] bg-[#0b0f14] border-[5px] border-slate-800 shadow-[0_20px_70px_rgba(0,0,0,0.85)] flex flex-col overflow-hidden ring-1 ring-slate-600/40">
          {/* Phone Status Bar + Notch */}
          <div className="px-5 pt-2.5 pb-1.5 bg-[#0f141c] flex items-center justify-between text-[11px] font-mono text-slate-300">
            <span>{nowStr}</span>
            <div className="w-20 h-4 rounded-full bg-black border border-slate-800" />
            <div className="flex items-center gap-1.5 text-slate-300">
              <Signal className="w-3 h-3" />
              <Wifi className="w-3 h-3" />
              <Battery className="w-3.5 h-3.5 text-emerald-400" />
            </div>
          </div>

          {/* Messenger Header */}
          <div className="px-4 py-2.5 bg-[#111822] border-b border-slate-800 flex items-center justify-between">
            <div>
              <div className="text-sm font-bold text-white flex items-center gap-1.5">
                <Radio className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                <span>OSINT Мессенджер</span>
              </div>
              <div className="font-mono text-[10px] text-slate-400">
                {deliveredPosts.length > 0
                  ? `${deliveredPosts.length} сообщ. в каналах`
                  : 'Ожидание публикаций...'}
              </div>
            </div>
            <button
              onClick={() => togglePhone(false)}
              className="p-1.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300"
              title="Свернуть телефон (P)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Channel Category Tabs */}
          <div className="px-2.5 py-2 bg-[#0f141c] border-b border-slate-800/80 flex items-center gap-1 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'Все' },
                { id: 'military', label: 'Военные' },
                { id: 'civilian', label: 'Гражданские' },
                { id: 'intel', label: 'Сводки' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                onClick={() => setFilter(tab.id)}
                className={`px-2.5 py-1 rounded-full font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  filter === tab.id
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-900 text-slate-400 hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Feed List */}
          <div className="flex-1 overflow-y-auto p-3 space-y-3 bg-[#090d12]">
            {filteredPosts.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 space-y-2">
                <Smartphone className="w-8 h-8 text-slate-700" />
                <div className="font-mono text-xs text-slate-400">
                  {strikeData
                    ? 'Мониторинг локальных и OSINT-каналов...'
                    : 'В каналах пока тихо'}
                </div>
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  {strikeData
                    ? 'Первые сообщения очевидцев и спутникового мониторинга появятся в течение нескольких секунд после удара.'
                    : 'После нанесения удара здесь появятся сводки из военных и городских пабликов по реальной географии точки попадания.'}
                </p>
              </div>
            ) : (
              filteredPosts.map((post) => (
                <article
                  key={post.id}
                  className="bg-[#121923] border border-slate-800 rounded-2xl p-3 space-y-2 shadow"
                >
                  {/* Channel Author */}
                  <div className="flex items-center gap-2.5">
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center font-mono text-xs font-bold text-white shrink-0"
                      style={{ backgroundColor: post.avatarColor }}
                    >
                      {post.avatarText}
                    </div>
                    <div className="min-w-0 flex-1 leading-tight">
                      <div className="text-xs font-bold text-slate-100 truncate">
                        {post.channelName}
                      </div>
                      <div className="font-mono text-[10px] text-slate-400 truncate">
                        {post.channelHandle}
                      </div>
                    </div>
                    <span className="font-mono text-[10px] text-slate-500">
                      {post.deliveredAt || nowStr}
                    </span>
                  </div>

                  {/* Attached Strike Photo */}
                  {post.hasPhoto && (
                    <PostPhoto
                      post={post}
                      fallbackSource={
                        post.photoStyle === 'phone_civilian'
                          ? civilianPhotoSource
                          : aerialPhotoSource
                      }
                      onExpand={(url, caption) => setLightbox({ url, caption })}
                    />
                  )}

                  {/* Text */}
                  <p className="text-xs text-slate-200 whitespace-pre-line leading-relaxed">
                    {post.text}
                  </p>

                  {/* Reactions & Views */}
                  <div className="flex items-center justify-between pt-1 border-t border-slate-800/70">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {post.reactions.map((r, i) => (
                        <span
                          key={i}
                          className="px-1.5 py-0.5 rounded-full bg-slate-900 border border-slate-800 text-[10px] text-slate-300"
                        >
                          {r.emoji} {r.count}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1 font-mono text-[10px] text-slate-500">
                      <Eye className="w-3 h-3" />
                      <span>{post.views}</span>
                    </div>
                  </div>
                </article>
              ))
            )}
          </div>

          {/* Bottom Action inside Phone when in Fog of War */}
          {phase === 'fog_of_war' && (
            <div className="p-3 bg-[#111822] border-t border-slate-800 space-y-2">
              {remainingAmmo > 0 && (
                <button
                  onClick={returnForReattack}
                  className="w-full py-2 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 font-mono text-[11px] font-bold text-white flex items-center justify-center gap-2 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>ДОРАЗВЕДКА И ПОВТОРНЫЙ УДАР (БК: {remainingAmmo})</span>
                </button>
              )}
              <button
                disabled={debriefing}
                onClick={handleDebrief}
                className="w-full py-2.5 px-3 rounded-xl bg-amber-500 hover:bg-amber-400 font-mono text-xs font-bold text-slate-950 flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{debriefing ? 'ПОДГОТОВКА...' : 'ЗАВЕРШИТЬ РАЗБОР (DEBRIEF)'}</span>
              </button>
            </div>
          )}

          {/* Home Indicator Bar */}
          <div className="py-2 bg-[#0b0f14] flex justify-center">
            <div className="w-28 h-1 rounded-full bg-slate-700" />
          </div>
        </div>
      </div>

      {/* Fullscreen Photo Lightbox */}
      {lightbox && (
        <div
          onClick={() => setLightbox(null)}
          className="fixed inset-0 z-[1200] bg-black/90 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-3xl w-full bg-[#11161d] border border-slate-700 rounded-xl overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-2.5 bg-slate-900 border-b border-slate-800 flex items-center justify-between">
              <span className="font-mono text-xs text-slate-200">{lightbox.caption}</span>
              <button
                onClick={() => setLightbox(null)}
                className="p-1 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <img src={lightbox.url} alt={lightbox.caption} className="w-full max-h-[75vh] object-contain bg-black" />
          </div>
        </div>
      )}
    </>
  );
};
