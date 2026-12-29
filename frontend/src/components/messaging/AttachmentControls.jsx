import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  HardDrive,
  ImagePlus,
  Mic,
  Paperclip,
  Plus,
  Send,
  Square,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useMessagingStore } from '@/store/useMessagingStore';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';
import { followBackRequiredText, isFollowBackRequired } from '@/utils/followGate';

const MAX_BYTES = 100 * 1024 * 1024;

function typeOf(file) {
  if (file.type === 'image/gif' || file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/')) return 'video';
  if (file.type.startsWith('audio/')) return 'audio';
  return 'document';
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/**
 * Professional attachment controls shared by the main Messenger composer
 * and the floating mini chat: photo / GIF / video / document / audio
 * file + in-browser voice recording. Files upload directly from the
 * browser to the sender's personal Google Drive (no server bandwidth).
 */
export function AttachmentControls({ conversationId, isBangla, compact = false, caption = '', onSent, disabled = false }) {
  const storage = useMessagingStore((s) => s.storage);
  const loadStorage = useMessagingStore((s) => s.loadStorage);
  const sendMediaMessage = useMessagingStore((s) => s.sendMediaMessage);
  const loadConversations = useMessagingStore((s) => s.loadConversations);

  const [menuOpen, setMenuOpen] = useState(false);
  const [drivePrompt, setDrivePrompt] = useState(false);
  const [pending, setPending] = useState(null); // { file, type, previewUrl, durationSeconds }
  const [progress, setProgress] = useState(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const fileInputRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);

  const pendingRef = useRef(null);
  pendingRef.current = pending;
  useEffect(() => { loadStorage().catch(() => {}); }, [loadStorage]);
  useEffect(() => {
    if (disabled) {
      setMenuOpen(false);
      setDrivePrompt(false);
    }
  }, [disabled]);
  useEffect(() => () => {
    clearInterval(timerRef.current);
    if (pendingRef.current?.previewUrl) URL.revokeObjectURL(pendingRef.current.previewUrl);
    recorderRef.current?.stream?.getTracks?.().forEach((t) => t.stop());
  }, []);

  const driveConnected = Boolean(storage?.connected);

  const requireDrive = () => {
    if (driveConnected) return true;
    setDrivePrompt(true);
    return false;
  };

  const pick = (accept) => {
    if (disabled) return;
    setMenuOpen(false);
    if (!requireDrive()) return;
    if (fileInputRef.current) {
      fileInputRef.current.accept = accept;
      fileInputRef.current.click();
    }
  };

  const onFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error(isBangla ? 'ফাইল সর্বোচ্চ 100 MB হতে পারবে।' : 'File must be at most 100 MB.');
      return;
    }
    setPending({
      file,
      type: typeOf(file),
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
      durationSeconds: null,
    });
  };

  const clearPending = () => {
    if (pending?.previewUrl) URL.revokeObjectURL(pending.previewUrl);
    setPending(null);
    setProgress(null);
  };

  const sendPending = async () => {
    if (disabled || !pending || !conversationId || progress !== null) return;
    setProgress(0);
    try {
      await sendMediaMessage(conversationId, pending.file, pending.type, caption, {
        onProgress: setProgress,
        durationSeconds: pending.durationSeconds,
      });
      clearPending();
      onSent?.();
      toast.success(isBangla ? 'পাঠানো হয়েছে।' : 'Sent.');
    } catch (error) {
      setProgress(null);
      if (isFollowBackRequired(error)) {
        toast.error(followBackRequiredText(isBangla));
        loadConversations().catch(() => {});
      } else if (error?.code === 'DRIVE_NOT_CONNECTED' || error?.code === 'DRIVE_TOKEN_REVOKED') {
        setDrivePrompt(true);
      } else {
        toast.error(error?.message || (isBangla ? 'আপলোড ব্যর্থ হয়েছে।' : 'Upload failed.'));
      }
    }
  };

  const startRecording = async () => {
    if (disabled) return;
    setMenuOpen(false);
    if (!requireDrive()) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      toast.error(isBangla ? 'এই ব্রাউজারে ভয়েস রেকর্ড করা যাবে না।' : 'Voice recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4') ? 'audio/mp4' : '';
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = (recorder.mimeType || 'audio/webm').split(';')[0];
        const ext = type.includes('mp4') ? 'm4a' : 'webm';
        const blob = new Blob(chunksRef.current, { type });
        if (blob.size > 0) {
          setPending({
            file: new File([blob], `voice-${Date.now()}.${ext}`, { type }),
            type: 'voice',
            previewUrl: null,
            durationSeconds: recordSecondsRef.current,
          });
        }
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      recordSecondsRef.current = 0;
      timerRef.current = setInterval(() => {
        recordSecondsRef.current += 1;
        setRecordSeconds(recordSecondsRef.current);
        if (recordSecondsRef.current >= 300) stopRecording();
      }, 1000);
    } catch {
      toast.error(isBangla ? 'মাইক্রোফোনের অনুমতি পাওয়া যায়নি।' : 'Microphone permission was denied.');
    }
  };
  const recordSecondsRef = useRef(0);

  const stopRecording = () => {
    clearInterval(timerRef.current);
    setRecording(false);
    recorderRef.current?.stop();
  };

  const cancelRecording = () => {
    clearInterval(timerRef.current);
    setRecording(false);
    if (recorderRef.current) {
      recorderRef.current.onstop = () => {};
      recorderRef.current.stream?.getTracks().forEach((t) => t.stop());
      if (recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    }
  };

  const menuItems = [
    { Icon: ImagePlus, bn: 'ছবি পাঠান', en: 'Photo', color: 'text-[#0084FF]', accept: 'image/jpeg,image/png,image/webp' },
    { Icon: Paperclip, bn: 'GIF পাঠান', en: 'GIF', color: 'text-violet-500', accept: 'image/gif' },
    { Icon: Video, bn: 'ভিডিও পাঠান', en: 'Video', color: 'text-rose-500', accept: 'video/mp4,video/webm' },
    { Icon: FileText, bn: 'ফাইল / ডকুমেন্ট', en: 'File / Document', color: 'text-amber-600', accept: '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt' },
    { Icon: Mic, bn: 'অডিও ফাইল', en: 'Audio file', color: 'text-emerald-600', accept: 'audio/*' },
  ];

  return (
    <>
      <input ref={fileInputRef} type="file" className="sr-only" aria-label="Attach file" onChange={onFile} disabled={disabled} />

      {/* Pending preview + progress bar */}
      {(pending || recording) && (
        <div className="absolute bottom-full left-2 right-2 mb-2 z-40 rounded-2xl border border-line bg-surface shadow-xl p-3">
          {recording ? (
            <div className="flex items-center gap-3">
              <span className="relative flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-red-500" />
              </span>
              <span className="flex-1 text-sm font-medium text-ink">
                {isBangla ? 'ভয়েস রেকর্ড হচ্ছে…' : 'Recording voice…'}{' '}
                {Math.floor(recordSeconds / 60)}:{String(recordSeconds % 60).padStart(2, '0')}
              </span>
              <button type="button" onClick={cancelRecording} aria-label="Cancel recording"
                className="h-9 w-9 rounded-full hover:bg-surface-muted text-ink-muted inline-flex items-center justify-center cursor-pointer">
                <Trash2 className="h-4 w-4" />
              </button>
              <button type="button" onClick={stopRecording}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#0084FF] px-3.5 py-2 text-sm font-semibold text-white cursor-pointer">
                <Square className="h-3.5 w-3.5 fill-current" />
                {isBangla ? 'থামান' : 'Stop'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              <div className="flex items-center gap-3">
                {pending.previewUrl ? (
                  <img src={pending.previewUrl} alt={pending.file.name} className="h-14 w-14 rounded-xl object-cover border border-line" />
                ) : (
                  <span className="h-14 w-14 rounded-xl bg-[#E7F3FF] dark:bg-[#263951] text-[#0084FF] inline-flex items-center justify-center shrink-0">
                    {pending.type === 'voice' || pending.type === 'audio' ? <Mic className="h-6 w-6" /> : <FileText className="h-6 w-6" />}
                  </span>
                )}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-ink truncate">
                    {pending.type === 'voice'
                      ? (isBangla ? 'ভয়েস বার্তা' : 'Voice message')
                      : pending.file.name}
                  </p>
                  <p className="text-xs text-ink-muted inline-flex items-center gap-1">
                    <HardDrive className="h-3 w-3" />
                    {formatSize(pending.file.size)}
                    {pending.durationSeconds ? ` • ${pending.durationSeconds}s` : ''}
                    {' • '}
                    {isBangla ? 'আপনার Google Drive-এ যাবে' : 'Goes to your Google Drive'}
                  </p>
                </div>
                {progress === null && (
                  <button type="button" onClick={clearPending} aria-label="Remove attachment"
                    className="h-9 w-9 rounded-full hover:bg-surface-muted text-ink-muted inline-flex items-center justify-center cursor-pointer">
                    <X className="h-4 w-4" />
                  </button>
                )}
                <button type="button" onClick={sendPending} disabled={disabled || progress !== null}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#0084FF] px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-60 cursor-pointer">
                  <Send className="h-3.5 w-3.5" />
                  {progress !== null ? `${progress}%` : isBangla ? 'পাঠান' : 'Send'}
                </button>
              </div>
              {progress !== null && (
                <div className="h-1.5 rounded-full bg-surface-muted overflow-hidden" role="progressbar" aria-valuenow={progress} aria-valuemin="0" aria-valuemax="100">
                  <div className="h-full rounded-full bg-[#0084FF] transition-all" style={{ width: `${progress}%` }} />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Drive connect prompt */}
      {drivePrompt && (
        <div className="absolute bottom-full left-2 right-2 mb-2 z-40 rounded-2xl border border-line bg-surface shadow-xl p-4 text-center space-y-2.5">
          <span className="mx-auto h-11 w-11 rounded-2xl bg-[#E7F3FF] dark:bg-[#263951] text-[#0084FF] inline-flex items-center justify-center">
            <HardDrive className="h-5 w-5" />
          </span>
          <p className="text-sm font-bold text-ink">
            {isBangla ? 'ছবি ও ফাইল পাঠাতে Google Drive যুক্ত করুন' : 'Connect Google Drive to send photos & files'}
          </p>
          <p className="text-xs leading-relaxed text-ink-muted">
            {isBangla
              ? 'আপনার পাঠানো ছবি, ফাইল ও ভয়েস আপনার নিজের Google Drive-এ নিরাপদে থাকবে — WhatsApp-এর মতো। লেখার মেসেজ Drive ছাড়াই পাঠানো যায়।'
              : 'Photos, files and voice you send stay safely in your own Google Drive, like WhatsApp. Text messages work without Drive.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-0.5">
            <button type="button" onClick={() => setDrivePrompt(false)}
              className="rounded-full px-3.5 py-2 text-sm font-medium text-ink-muted hover:bg-surface-muted cursor-pointer">
              {isBangla ? 'পরে' : 'Later'}
            </button>
            <Link to={ROUTES.STORAGE_SETTINGS} onClick={() => setDrivePrompt(false)}
              className="rounded-full bg-[#0084FF] px-4 py-2 text-sm font-semibold text-white">
              {isBangla ? 'Drive যুক্ত করুন' : 'Connect Drive'}
            </Link>
          </div>
        </div>
      )}

      {/* Attach menu */}
      <div className="relative shrink-0">
        {menuOpen && (
          <div onMouseLeave={() => setMenuOpen(false)}
            className="absolute bottom-full left-0 mb-2 z-40 w-52 rounded-2xl border border-line bg-surface shadow-xl p-1.5 space-y-0.5">
            {menuItems.map((item) => (
              <button key={item.en} type="button" onClick={() => pick(item.accept)}
                className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-surface-muted text-ink text-left cursor-pointer text-[13px] font-medium">
                <item.Icon className={cn('h-4.5 w-4.5', item.color)} />
                <span>{isBangla ? item.bn : item.en}</span>
              </button>
            ))}
            <button type="button" onClick={startRecording}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-surface-muted text-ink text-left cursor-pointer text-[13px] font-medium">
              <Mic className="h-4.5 w-4.5 text-red-500" />
              <span>{isBangla ? 'ভয়েস রেকর্ড করুন' : 'Record voice'}</span>
            </button>
          </div>
        )}
        <button type="button" onClick={() => setMenuOpen((v) => !v)} disabled={disabled}
          aria-label={isBangla ? 'ছবি বা ফাইল যোগ করুন' : 'Attach photo or file'}
          className="h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] inline-flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent">
          <Plus className={cn('h-6 w-6 transition-transform', menuOpen && 'rotate-45')} />
        </button>
      </div>

      {!compact && (
        <>
          <button type="button" onClick={() => pick('image/jpeg,image/png,image/webp,image/gif')} disabled={disabled}
            aria-label={isBangla ? 'ছবি পাঠান' : 'Send photo'}
            className="hidden sm:inline-flex h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent">
            <ImagePlus className="h-5 w-5" />
          </button>
          <button type="button" onClick={startRecording} disabled={disabled}
            aria-label={isBangla ? 'ভয়েস রেকর্ড করুন' : 'Record voice'}
            className="hidden sm:inline-flex h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent">
            <Mic className="h-5 w-5" />
          </button>
        </>
      )}
    </>
  );
}
