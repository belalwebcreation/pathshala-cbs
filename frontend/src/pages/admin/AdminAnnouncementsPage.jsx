import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Calendar, Megaphone, Pin, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { formatRelativeDate } from '@/utils/cn';
import { useTranslation } from '@/hooks/useTranslation';

export function AdminAnnouncementsPage() {
  const { isBangla, lang } = useTranslation();
  const announcements = useAdminStore((s) => s.announcements);
  const addAnnouncement = useAdminStore((s) => s.addAnnouncement);
  const togglePin = useAdminStore((s) => s.toggleAnnouncementPin);
  const deleteAnnouncement = useAdminStore((s) => s.deleteAnnouncement);
  const loadAnnouncements = useAdminStore((s) => s.loadAnnouncements);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadAnnouncements()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadAnnouncements]);

  const run = async (fn, bn, en) => {
    try {
      await fn();
      toast.success(isBangla ? bn : en);
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [pinned, setPinned] = useState(true);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim() || !body.trim()) {
      toast.error(isBangla ? 'শিরোনাম ও বিবরণ লিখুন।' : 'Enter title and body.');
      return;
    }
    await run(
      () =>
        addAnnouncement({
          title: title.trim(),
          body: body.trim(),
          pinned,
          status: scheduledFor ? 'scheduled' : 'published',
          scheduledFor: scheduledFor || null,
        }),
      'ঘোষণা যুক্ত করা হয়েছে।',
      'Announcement saved.'
    );
    setTitle('');
    setBody('');
    setScheduledFor('');
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'ঘোষণা ব্যবস্থাপনা — অ্যাডমিন' : 'Announcements — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'ঘোষণা ও নোটিশ' : 'Announcements & Notices'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'কমিউনিটির সংবাদ, ইভেন্ট ও পাঠ-প্রোগ্রাম প্রকাশ বা শিডিউল করুন।'
              : 'Publish, pin, or schedule community announcements.'}
          </p>
        </div>

        <Card className="p-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              id="ann-title"
              label={isBangla ? 'ঘোষণার শিরোনাম *' : 'Title *'}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <Textarea
              id="ann-body"
              rows={3}
              label={isBangla ? 'বিস্তারিত বার্তা *' : 'Message *'}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pinned}
                    onChange={(e) => setPinned(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span>{isBangla ? 'পিন করুন' : 'Pin announcement'}</span>
                </label>
                <label className="inline-flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-ink-muted" />
                  <input
                    type="date"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="h-9 px-2.5 rounded-lg border border-line bg-bg text-xs text-ink"
                  />
                </label>
              </div>
              <Button type="submit" variant="primary">
                <Plus className="h-4 w-4" />
                <span>{scheduledFor ? (isBangla ? 'শিডিউল করুন' : 'Schedule') : (isBangla ? 'প্রকাশ করুন' : 'Publish')}</span>
              </Button>
            </div>
          </form>
        </Card>

        {isLoading && announcements.length === 0 ? (
          <LoadingState rows={2} />
        ) : error && announcements.length === 0 ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadAnnouncements().catch((err) => setError(err)).finally(() => setIsLoading(false));
            }}
          />
        ) : announcements.length === 0 ? (
          <EmptyListState title={isBangla ? 'কোনো ঘোষণা নেই' : 'No announcements yet'} />
        ) : (
        <div className="space-y-3">
          {announcements.map((a) => (
            <Card key={a.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Megaphone className="h-4 w-4 text-accent-hover" />
                  <h2 className="text-base font-bold text-ink">{a.title}</h2>
                  {a.pinned && <Badge tone="accent">Pinned</Badge>}
                  <Badge tone={a.status === 'published' ? 'success' : 'secondary'}>
                    {a.status}
                  </Badge>
                </div>
                <p className="text-sm text-ink-muted leading-relaxed">{a.body}</p>
                {a.scheduledFor && (
                  <p className="text-xs text-ink-muted">
                    {formatRelativeDate(a.scheduledFor, lang)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <Button size="sm" variant="outline" onClick={() => run(() => togglePin(a.id), a.pinned ? 'আনপিন করা হয়েছে।' : 'পিন করা হয়েছে।', a.pinned ? 'Unpinned.' : 'Pinned.')}>
                  <Pin className="h-3.5 w-3.5" />
                  <span>{a.pinned ? (isBangla ? 'আনপিন' : 'Unpin') : (isBangla ? 'পিন' : 'Pin')}</span>
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Delete announcement"
                  onClick={() => run(() => deleteAnnouncement(a.id), 'ঘোষণা মুছে ফেলা হয়েছে।', 'Announcement deleted.')}
                >
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
        )}
      </div>
    </>
  );
}
