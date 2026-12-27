import { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { Calendar, CheckCircle2, Minus, Plus, Trophy, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { formatRelativeDate } from '@/utils/cn';

export function ChallengesPage() {
  const { isBangla, lang } = useTranslation();
  const challenges = useMemberStore((s) => s.challenges);
  const toggleJoin = useMemberStore((s) => s.toggleChallengeJoin);
  const updateProgress = useMemberStore((s) => s.updateChallengeProgress);
  const loadChallenges = useMemberStore((s) => s.loadChallenges);
  const isLoading = useMemberStore((s) => s.isLoading);
  const error = useMemberStore((s) => s.error);

  useEffect(() => {
    loadChallenges().catch(() => {});
  }, [loadChallenges]);

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'পাঠ চ্যালেঞ্জ — পাঠশালা CBS' : 'Community Challenges — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'কমিউনিটি পাঠ চ্যালেঞ্জ' : 'Community Reading Challenges'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'মাসিক লক্ষ্য নির্ধারণ করুন এবং অন্য পাঠকদের সাথে অগ্রগতি ট্র্যাক করুন।'
              : 'Set reading goals and track your progress with fellow members.'}
          </p>
        </div>

        {isLoading && challenges.length === 0 ? (
          <LoadingState />
        ) : error && challenges.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadChallenges().catch(() => {})} />
        ) : challenges.length === 0 ? (
          <EmptyListState
            title={isBangla ? 'এখনো কোনো চ্যালেঞ্জ নেই' : 'No challenges yet'}
            description={
              isBangla
                ? 'অ্যাডমিন নতুন পাঠ চ্যালেঞ্জ চালু করলে এখানে দেখা যাবে।'
                : 'New reading challenges will appear here when admins launch them.'
            }
          />
        ) : (
        <div className="grid grid-cols-1 gap-4">
          {challenges.map((ch) => {
            const pct = Math.round((ch.progress / ch.target) * 100);
            const done = ch.progress >= ch.target;

            return (
              <Card key={ch.id} className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="h-11 w-11 shrink-0 rounded-2xl bg-accent/20 text-accent-hover flex items-center justify-center">
                      <Trophy className="h-5 w-5" />
                    </span>
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-bold text-ink">
                          {isBangla ? ch.titleBn : ch.titleEn}
                        </h2>
                        {done && (
                          <Badge tone="success">
                            <CheckCircle2 className="h-3 w-3" />
                            {isBangla ? 'সম্পন্ন' : 'Completed'}
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-ink-muted leading-relaxed">
                        {isBangla ? ch.descriptionBn : ch.descriptionEn}
                      </p>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant={ch.joined ? 'outline' : 'primary'}
                    onClick={async () => {
                      try {
                        const joined = await toggleJoin(ch.id);
                        toast.success(
                          joined
                            ? isBangla
                              ? 'চ্যালেঞ্জে যুক্ত হয়েছেন!'
                              : 'Joined challenge!'
                            : isBangla
                              ? 'চ্যালেঞ্জ থেকে বের হয়েছেন।'
                              : 'Left challenge.'
                        );
                      } catch (err) {
                        toast.error(err?.message || 'Failed.');
                      }
                    }}
                  >
                    {ch.joined
                      ? isBangla
                        ? 'যুক্ত আছেন'
                        : 'Joined'
                      : isBangla
                        ? 'অংশ নিন'
                        : 'Join Challenge'}
                  </Button>
                </div>

                {/* Progress Bar */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-ink">
                      {ch.progress} / {ch.target} {isBangla ? ch.unitBn : ch.unitEn} ({pct}%)
                    </span>
                    <div className="flex items-center gap-3 text-ink-muted">
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3.5 w-3.5" />
                        {ch.participants}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" />
                        {formatRelativeDate(ch.deadline, lang)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 rounded-full bg-surface-muted overflow-hidden">
                    <div
                      className="h-full bg-secondary rounded-full transition-all duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                {ch.joined && (
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                    <span className="text-xs text-ink-muted mr-2">
                      {isBangla ? 'অগ্রগতি আপডেট:' : 'Update progress:'}
                    </span>
                    <Button
                      size="icon"
                      variant="outline"
                      aria-label="Decrease progress"
                      disabled={ch.progress <= 0}
                      onClick={() => updateProgress(ch.id, -1).catch((e) => toast.error(e?.message || 'Failed.'))}
                    >
                      <Minus className="h-4 w-4" />
                    </Button>
                    <Button
                      size="icon"
                      variant="primary"
                      aria-label="Increase progress"
                      disabled={ch.progress >= ch.target}
                      onClick={() => updateProgress(ch.id, 1).catch((e) => toast.error(e?.message || 'Failed.'))}
                    >
                      <Plus className="h-4 w-4" />
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
        )}
      </div>
    </>
  );
}
