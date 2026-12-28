import { useEffect, useRef, useState } from 'react';
import { FileText, HardDrive, Loader2, Pause, Play, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { storageApi } from '@/services/api';
import { cn } from '@/utils/cn';

// Media-src cache: fileId -> src for the <img>/<video>/<audio> element
// (a direct Google URL in link mode, an object URL in own-token mode).
// Bytes always travel browser <-> Google Drive directly, never through
// our server (no Render bandwidth).
const mediaSrcCache = new Map();
const pending = new Map();

function evictCachedSrc(storageFileId) {
  const cached = mediaSrcCache.get(storageFileId);
  if (cached?.startsWith('blob:')) URL.revokeObjectURL(cached);
  mediaSrcCache.delete(storageFileId);
}

/**
 * Resolve the element src for one attachment, by access mode:
 * - anyone_with_link: return streamUrl AS-IS for direct element src.
 *   Never fetch() it: drive.usercontent.google.com sends no CORS
 *   headers, so a fetch/blob read fails even though the same URL loads
 *   fine as an img/video/audio src. No token is involved at all.
 * - own_google_account: accessToken is the requester's OWN short-lived
 *   Drive token (never the sender's/owner's); fetch with Authorization
 *   and play the resulting blob URL, since elements cannot send headers.
 * Older access responses without accessMode fall back to token presence.
 */
async function resolveInlineMediaSrc(storageFileId) {
  if (mediaSrcCache.has(storageFileId)) return mediaSrcCache.get(storageFileId);
  if (pending.has(storageFileId)) return pending.get(storageFileId);
  const job = (async () => {
    const access = await storageApi.fileAccess(storageFileId);
    if (!access?.streamUrl) throw new Error('Stream unavailable');
    const linkMode = access.accessMode
      ? access.accessMode === 'anyone_with_link'
      : !access.accessToken;
    let src;
    if (linkMode) {
      src = access.streamUrl;
    } else {
      const res = await fetch(access.streamUrl, {
        headers: { Authorization: `Bearer ${access.accessToken}` },
      });
      if (!res.ok) throw new Error(`Drive stream failed (${res.status})`);
      src = URL.createObjectURL(await res.blob());
    }
    mediaSrcCache.set(storageFileId, src);
    return src;
  })();
  pending.set(storageFileId, job);
  try { return await job; } finally { pending.delete(storageFileId); }
}

function fmt(sec) {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60); const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function InlineVoicePlayer({ attachment, isMine, isBangla, compact = false }) {
  const audioRef = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);

  useEffect(() => () => { audioRef.current?.pause(); }, []);

  const toggle = async () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) { audio.pause(); setPlaying(false); return; }
    try {
      if (!audio.src) {
        setLoading(true);
        // Link mode: direct streamUrl as audio src (no fetch/CORS).
        // Own-token mode: blob URL fetched with the requester's token.
        audio.src = await resolveInlineMediaSrc(attachment.storageFileId);
      }
      await audio.play();
      setPlaying(true);
    } catch (e) {
      toast.error(e?.message || (isBangla ? 'ভয়েসটি চালানো যায়নি।' : 'Could not play voice message.'));
    } finally { setLoading(false); }
  };

  const total = duration || attachment?.durationSeconds || 0;
  const progress = total ? Math.min(1, current / total) : 0;
  const bars = [40, 70, 50, 90, 60, 100, 45, 75, 55, 85, 40, 65, 80, 50, 70];

  return (
    <div className={cn('flex items-center gap-2.5 py-1', compact ? 'min-w-[170px]' : 'min-w-[210px]', isMine ? 'text-white' : 'text-ink')}>
      <audio ref={audioRef} preload="none"
        onTimeUpdate={(e) => setCurrent(e.target.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.target.duration)}
        onEnded={() => { setPlaying(false); setCurrent(0); }}
        onError={() => {
          // e.g. link revoked since resolve: drop the cached src so the
          // next tap re-resolves access instead of replaying a dead URL.
          if (audioRef.current?.src) {
            evictCachedSrc(attachment.storageFileId);
            audioRef.current.removeAttribute('src');
          }
          setPlaying(false); setLoading(false);
        }}
        onPause={() => setPlaying(false)} />
      <button type="button" onClick={toggle} disabled={loading}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={cn('h-8 w-8 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer',
          isMine ? 'bg-white/20 hover:bg-white/30' : 'bg-[#0084FF] text-white')}>
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
          : playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
      </button>
      <button type="button" aria-label="Seek"
        className="flex-1 flex items-center gap-[3px] h-6 cursor-pointer"
        onClick={(e) => {
          const audio = audioRef.current; if (!audio || !total) return;
          const r = e.currentTarget.getBoundingClientRect();
          audio.currentTime = ((e.clientX - r.left) / r.width) * total;
          setCurrent(audio.currentTime);
        }}>
        {bars.map((h, i) => (
          <span key={i} style={{ height: `${h}%` }}
            className={cn('flex-1 rounded-full', (i + 1) / bars.length <= progress
              ? (isMine ? 'bg-white' : 'bg-[#0084FF]')
              : (isMine ? 'bg-white/40' : 'bg-slate-400/60'))} />
        ))}
      </button>
      <span className="text-[11px] font-medium shrink-0 opacity-85">
        {playing || current > 0 ? fmt(current) : (attachment?.durationLabel || fmt(total))}
      </span>
    </div>
  );
}

function useNearViewport() {
  const ref = useRef(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (!ref.current || near) return undefined;
    const ob = new IntersectionObserver(
      (entries) => entries.some((e) => e.isIntersecting) && setNear(true),
      { rootMargin: '300px' }
    );
    ob.observe(ref.current);
    return () => ob.disconnect();
  }, [near]);
  return [ref, near];
}

export function InlineImage({ attachment, isBangla }) {
  const [src, setSrc] = useState(attachment?.previewUrl || '');
  const [failed, setFailed] = useState(false);
  const [zoom, setZoom] = useState(false);
  const [wrapRef, near] = useNearViewport();
  useEffect(() => {
    if (src || !near || !attachment?.storageFileId) return;
    let alive = true;
    // Link mode src is the direct streamUrl on the <img> (no fetch).
    resolveInlineMediaSrc(attachment.storageFileId)
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [attachment?.storageFileId, src, near]);
  if (failed) return <p className="text-xs opacity-80">{isBangla ? 'ছবিটি লোড হয়নি।' : 'Image failed to load.'}</p>;
  if (!src) return <div ref={wrapRef} className="flex h-32 w-48 items-center justify-center"><Loader2 className="h-5 w-5 animate-spin opacity-60" /></div>;
  return (
    <>
      <button type="button" onClick={() => setZoom(true)} className="cursor-zoom-in">
        <img src={src} alt={attachment.name || ''} loading="lazy"
          onError={() => { evictCachedSrc(attachment.storageFileId); setFailed(true); }}
          className="rounded-2xl max-h-60 w-full object-cover border border-black/10" />
      </button>
      {zoom && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/85 p-4" onClick={() => setZoom(false)} role="dialog" aria-label="Image preview">
          <img src={src} alt={attachment.name || ''} className="max-h-full max-w-full rounded-xl object-contain" />
        </div>
      )}
    </>
  );
}

export function InlineVideo({ attachment, isBangla }) {
  const [src, setSrc] = useState('');
  const [poster, setPoster] = useState('');
  const [duration, setDuration] = useState(attachment?.durationSeconds || 0);
  const [loading, setLoading] = useState(false);
  const [wrapRef, near] = useNearViewport();
  // Poster comes from Google Drive's own thumbnail (browser -> Google
  // directly); only the tiny access JSON passes our server.
  useEffect(() => {
    if (!near || !attachment?.storageFileId) return undefined;
    let alive = true;
    let retry;
    const loadPoster = (attempt) => {
      storageApi.fileAccess(attachment.storageFileId)
        .then((access) => {
          if (!alive) return;
          if (access?.thumbnailUrl) setPoster(access.thumbnailUrl);
          else if (attempt === 0) retry = setTimeout(() => loadPoster(1), 8000);
          if (access?.durationMillis) setDuration(Math.round(access.durationMillis / 1000));
        })
        .catch(() => {});
    };
    loadPoster(0);
    return () => { alive = false; clearTimeout(retry); };
  }, [attachment?.storageFileId, near]);
  const load = async () => {
    // Link mode src is the direct streamUrl on the <video> (no fetch).
    try { setLoading(true); setSrc(await resolveInlineMediaSrc(attachment.storageFileId)); }
    catch (e) { toast.error(e?.message || (isBangla ? 'ভিডিওটি চালানো যায়নি।' : 'Could not play video.')); }
    finally { setLoading(false); }
  };
  if (src) return (
    <video src={src} poster={poster || undefined} controls autoPlay playsInline
      onError={() => {
        evictCachedSrc(attachment.storageFileId);
        setSrc('');
        toast.error(isBangla ? 'ভিডিওটি চালানো যায়নি।' : 'Could not play video.');
      }}
      className="max-h-72 w-full rounded-2xl bg-black" />
  );
  return (
    <button ref={wrapRef} type="button" onClick={load} disabled={loading} aria-label={isBangla ? 'ভিডিও চালান' : 'Play video'}
      className="relative block h-40 w-60 max-w-full overflow-hidden rounded-2xl bg-gradient-to-br from-slate-700 to-slate-900 text-white cursor-pointer">
      {poster && <img src={poster} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />}
      <span className="absolute inset-0 flex items-center justify-center bg-black/25">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55">
          {loading ? <Loader2 className="h-6 w-6 animate-spin" /> : <Play className="ml-0.5 h-6 w-6 fill-white" />}
        </span>
      </span>
      {duration > 0 && (
        <span className="absolute right-2 top-2 rounded-md bg-black/65 px-1.5 py-0.5 text-[11px] font-medium">{fmt(duration)}</span>
      )}
      <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-1.5 pt-5 text-left text-[11px]">
        {attachment.name}
      </span>
    </button>
  );
}

export function FileAttachmentCard({ attachment, isMine, isBangla }) {
  const open = async () => {
    try {
      const access = await storageApi.fileAccess(attachment.storageFileId);
      if (access?.authorizedViewUrl) window.open(access.authorizedViewUrl, '_blank', 'noopener,noreferrer');
    } catch (e) { toast.error(e?.message || (isBangla ? 'ফাইলটি খোলা যায়নি।' : 'Could not open the file.')); }
  };
  return (
    <button type="button" onClick={open}
      className={cn('flex items-center gap-3 rounded-xl p-2.5 border text-left cursor-pointer',
        isMine ? 'bg-white/15 border-white/20' : 'bg-surface-muted border-line')}>
      <span className={cn('h-9 w-9 rounded-lg inline-flex items-center justify-center shrink-0',
        isMine ? 'bg-white/20 text-white' : 'bg-secondary/15 text-secondary')}>
        <FileText className="h-4 w-4" />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold truncate max-w-[180px]">{attachment.name}</span>
        <span className="text-[10px] opacity-80 inline-flex items-center gap-1">
          <HardDrive className="h-2.5 w-2.5" />{attachment.sizeLabel} • Drive
        </span>
      </span>
    </button>
  );
}

/** Renders any attachment inline by mime/type; documents keep Drive link. */
export function InlineAttachment({ message, isMine, isBangla, compact = false }) {
  const a = message.attachment;
  if (!a) return null;
  if (a.fileDeleted) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs italic opacity-80 py-1">
        <Trash2 className="h-3.5 w-3.5" />
        {isBangla ? 'ফাইলটি মুছে ফেলা হয়েছে' : 'This file was deleted'}
      </span>
    );
  }
  const mime = a.mimeType || '';
  if (message.type === 'voice' || message.type === 'audio' || mime.startsWith('audio/'))
    return <InlineVoicePlayer attachment={a} isMine={isMine} isBangla={isBangla} compact={compact} />;
  if (message.type === 'image' || mime.startsWith('image/'))
    return <InlineImage attachment={a} isBangla={isBangla} />;
  if (message.type === 'video' || mime.startsWith('video/'))
    return <InlineVideo attachment={a} isBangla={isBangla} />;
  return <FileAttachmentCard attachment={a} isMine={isMine} isBangla={isBangla} />;
}
