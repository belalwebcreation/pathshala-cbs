import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { MessageSquare, Plus, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

export function GroupsPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();

  const conversations = useMessagingStore((s) => s.conversations);
  const createGroup = useMessagingStore((s) => s.createGroup);
  const setActiveConversation = useMessagingStore((s) => s.setActiveConversation);
  const members = useMemberStore((s) => s.members);
  const currentUsername = useMemberStore((s) => s.currentUsername);
  const loadMembers = useMemberStore((s) => s.loadMembers);
  const loadConversations = useMessagingStore((s) => s.loadConversations);
  const isLoading = useMessagingStore((s) => s.isLoading);
  const error = useMessagingStore((s) => s.error);

  useEffect(() => {
    loadConversations().catch(() => {});
    loadMembers().catch(() => {});
  }, [loadConversations, loadMembers]);

  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedUsernames, setSelectedUsernames] = useState([]);

  const groups = conversations.filter((c) => c.type === 'group');
  const selectableMembers = members.filter((m) => m.username !== currentUsername);

  const toggleMember = (username) => {
    setSelectedUsernames((prev) =>
      prev.includes(username) ? prev.filter((u) => u !== username) : [...prev, username]
    );
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(isBangla ? 'গ্রুপের নাম লিখুন।' : 'Enter a group name.');
      return;
    }
    const chosen = selectableMembers
      .filter((m) => selectedUsernames.includes(m.username))
      .map((m) => ({
        id: m.id,
        fullName: m.fullName,
        username: m.username,
        role: 'member',
        online: false,
      }));

    try {
      await createGroup({
        name: name.trim(),
        description: description.trim(),
        memberList: chosen,
      });
      setName('');
      setDescription('');
      setSelectedUsernames([]);
      setShowCreate(false);
      toast.success(isBangla ? 'নতুন গ্রুপ তৈরি হয়েছে!' : 'Group created!');
      navigate(ROUTES.MESSAGES);
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'গ্রুপ তৈরি করা যায়নি।' : 'Could not create the group.'));
    }
  };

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
          <Button
            variant={showCreate ? 'outline' : 'primary'}
            size="sm"
            onClick={() => setShowCreate((v) => !v)}
          >
            {showCreate ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>
              {showCreate
                ? isBangla
                  ? 'বন্ধ করুন'
                  : 'Close'
                : isBangla
                  ? 'নতুন গ্রুপ'
                  : 'New Group'}
            </span>
          </Button>
        </div>

        {showCreate && (
          <Card className="p-5 space-y-4 border-secondary/35">
            <h2 className="text-base font-semibold text-ink">
              {isBangla ? 'নতুন গ্রুপ তৈরি করুন' : 'Create a New Group'}
            </h2>
            <form onSubmit={handleCreate} className="space-y-4">
              <Input
                id="group-name"
                label={isBangla ? 'গ্রুপের নাম *' : 'Group name *'}
                placeholder={isBangla ? 'যেমন: বিশ্বসাহিত্য আড্ডা' : 'e.g., World Classics Circle'}
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
              <Textarea
                id="group-desc"
                rows={2}
                label={isBangla ? 'বিবরণ' : 'Description'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              <div className="space-y-2">
                <p className="text-sm font-medium text-ink">
                  {isBangla ? 'সদস্য নির্বাচন করুন' : 'Select members'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {selectableMembers.map((m) => {
                    const active = selectedUsernames.includes(m.username);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => toggleMember(m.username)}
                        className={cn(
                          'px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer',
                          active
                            ? 'bg-primary text-white border-primary'
                            : 'bg-surface text-ink-muted border-line hover:border-secondary'
                        )}
                      >
                        {m.fullName}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowCreate(false)}>
                  {isBangla ? 'বাতিল' : 'Cancel'}
                </Button>
                <Button type="submit" variant="primary">
                  {isBangla ? 'গ্রুপ তৈরি করুন' : 'Create Group'}
                </Button>
              </div>
            </form>
          </Card>
        )}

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
                    <Avatar name={group.name} size="lg" />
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
