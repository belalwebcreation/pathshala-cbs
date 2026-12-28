import { useState } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { cn } from '@/utils/cn';
import {
  NOTIFICATION_PREF_CATALOG,
  extraPrefKeys,
  humanizePrefKey,
} from '@/utils/notifications';

function PrefSwitch({ checked, disabled, label, describedBy, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        checked ? 'bg-primary' : 'bg-surface-muted border border-line'
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all',
          checked ? 'left-[22px]' : 'left-0.5'
        )}
      />
    </button>
  );
}

function PrefRow({ id, label, description, checked, disabled, onChange }) {
  const descId = description ? `${id}-desc` : undefined;
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-line bg-bg p-3">
      <div className="min-w-0">
        <p id={`${id}-label`} className="text-sm font-medium text-ink">
          {label}
        </p>
        {description && (
          <p id={descId} className="mt-0.5 text-xs leading-snug text-ink-muted">
            {description}
          </p>
        )}
      </div>
      <PrefSwitch
        checked={checked}
        disabled={disabled}
        label={label}
        describedBy={descId}
        onChange={onChange}
      />
    </div>
  );
}

/**
 * Every notification category as a switch. Categories a legacy
 * backend does not persist yet still toggle for the session (the
 * store keeps the local value when the server omits the key), and
 * any extra boolean keys the server returns render as extra rows.
 */
export function NotificationPreferences({
  prefs,
  isBangla,
  isLoading = false,
  loadError = null,
  onRetryLoad,
  onToggle,
}) {
  const [savingKey, setSavingKey] = useState('');

  const toggle = async (key, value) => {
    if (savingKey) return;
    setSavingKey(key);
    try {
      await onToggle(key, value);
    } catch {
      // Page toasts the error; the store rolled the switch back.
    } finally {
      setSavingKey('');
    }
  };

  const sections = [
    {
      key: 'inApp',
      title: isBangla ? 'অ্যাপের ভিতরে' : 'In-app',
      entries: NOTIFICATION_PREF_CATALOG.filter((e) => e.section === 'inApp'),
    },
    {
      key: 'email',
      title: isBangla ? 'ইমেইল' : 'Email',
      entries: NOTIFICATION_PREF_CATALOG.filter((e) => e.section === 'email'),
    },
  ];
  const extras = extraPrefKeys(prefs);

  return (
    <Card className="space-y-4 border-secondary/30 p-5">
      <div>
        <h2 className="text-sm font-semibold text-ink">
          {isBangla ? 'নোটিফিকেশন সেটিংস' : 'Notification Preferences'}
        </h2>
        <p className="mt-0.5 text-xs text-ink-muted">
          {isBangla
            ? 'কোন ধরনের নোটিফিকেশন পেতে চান, তা বেছে নিন।'
            : 'Choose which kinds of notifications you receive.'}
        </p>
      </div>

      {loadError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-ink"
        >
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {isBangla
              ? 'সেটিংস লোড করা যায়নি — ডিফল্ট মান দেখানো হচ্ছে।'
              : 'Could not load your settings — showing defaults.'}
          </span>
          {onRetryLoad && (
            <Button size="sm" variant="outline" onClick={onRetryLoad}>
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              {isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}
            </Button>
          )}
        </div>
      ) : null}

      {sections.map((section) => (
        <fieldset key={section.key} className="space-y-2.5" disabled={isLoading}>
          <legend className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            {section.title}
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {section.entries.map((entry) => (
              <PrefRow
                key={entry.key}
                id={`pref-${entry.key}`}
                label={isBangla ? entry.labelBn : entry.labelEn}
                description={isBangla ? entry.descBn : entry.descEn}
                checked={Boolean(prefs[entry.key] ?? entry.defaultValue)}
                disabled={isLoading || savingKey === entry.key}
                onChange={(value) => toggle(entry.key, value)}
              />
            ))}
          </div>
        </fieldset>
      ))}

      {extras.length > 0 && (
        <fieldset className="space-y-2.5" disabled={isLoading}>
          <legend className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            {isBangla ? 'আরও' : 'More'}
          </legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {extras.map((key) => (
              <PrefRow
                key={key}
                id={`pref-${key}`}
                label={humanizePrefKey(key)}
                checked={Boolean(prefs[key])}
                disabled={isLoading || savingKey === key}
                onChange={(value) => toggle(key, value)}
              />
            ))}
          </div>
        </fieldset>
      )}
    </Card>
  );
}
