import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, Plus, Users } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { NewGroupModal } from '@/components/messaging/NewGroupModal';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

/**
 * Messenger group chats (/groups). Member picking happens in
 * NewGroupModal from GET /conversations/mutual-members — never the
 * admin-only /users directory, which 403s for regular members.
 * (Facebook-style community groups live at /community-groups.)
 */
export function GroupsPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();

  const conversations = useMessagingStore((s) => s.conversations);
  const setActiveConversation = useMessagingStore((s) => s.setActiveConversation);
  const loadConversations = useMessagingStore((s) => s.loadConversations);
  const isLoading = useMessagingStore((s) => s.isLoading);
  const error = useMessagingStore((s) => s.error);

  const [showCreate, setShowCreate] = useState(false);

  useEffect(() => {
    loadConversations().catch(() => {});
  }, [loadConversations]);

  const groups = conversations.filter((c) => c.type === 'group');

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'গ্রুপ চ্যাট — পাঠশালা CBS' : 'Group Chats — Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-5 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'গ্রুপ চ্যাট ও পাঠচক্র' : 'Group Chats & Reading Circles'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'সাহিত্য বিষয়ক গ্রুপ তৈরি করুন এবং বন্ধুদের সাথে নিয়মিত আড্ডায় যুক্ত থাকুন।'
                : 'Create reading circles and collaborate with authorized group members.'}
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="h-4 w-4" />
            <span>{isBangla ? 'নতুন গ্রুপ' : 'New Group'}</span>
          </Button>
        </div>

        <NewGroupModal
          open={showCreate}
          onClose={() => setShowCreate(false)}
          onCreated={(group) => {
            if (group?.id) setActiveConversation(group.id);
            navigate(ROUTES.MESSAGES);
          }}
        />

        {isLoading && groups.length === 0 ? (
          <LoadingState rows={2} />
        ) : error && groups.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadConversations().catch(() => {})} />
        ) : groups.length === 0 ? (
          <EmptyListState
            title={isBangla ? 'এখনো কোনো গ্রুপ নেই' : 'No groups yet'}
            description={
              isBangla
                ? 'উপরের বাটন থেকে প্রথম পাঠচক্র গ্রুপ তৈরি করুন।'
                : 'Create your first reading circle with the button above.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {groups.map((group) => (
              <Card key={group.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar name={group.name} src={group.avatarUrl} size="lg" />
                      <div className="min-w-0">
                        <h2 className="text-base font-bold text-ink truncate">{group.name}</h2>
                        <p className="text-xs text-ink-muted inline-flex items-center gap-1 mt-0.5">
                          <Users className="h-3.5 w-3.5" />
                          {(group.members || []).length} {isBangla ? 'জন সদস্য' : 'members'}
                        </p>
                      </div>
                    </div>
                    <Badge tone="secondary">{isBangla ? 'গ্রুপ' : 'Group'}</Badge>
                  </div>
                  {group.description && (
                    <p className="text-sm text-ink-muted leading-relaxed">{group.description}</p>
                  )}
                </div>

                <div className="pt-3 border-t border-line flex justify-end">
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setActiveConversation(group.id);
                      navigate(ROUTES.MESSAGES);
                    }}
                  >
                    <MessageSquare className="h-4 w-4" />
                    <span>{isBangla ? 'চ্যাট খুলুন' : 'Open Chat'}</span>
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
