'use client';
import { usePrefs } from '@/components/Providers';
import { Button, Card, Toggle } from '@/components/ui';
import { Ico, Icon3D, type IconName, type Tone } from '@/components/Icon';
import type { I18nKey } from '@/config/i18n';
import { unseenFeedback } from './Feedback';
import { SystemToggles } from './System';
import type { Act, AdminData } from './shared';

export const MORE_TABS = ['feedback', 'catalog', 'branches', 'logs', 'reports', 'settings'] as const;
export type MoreTab = (typeof MORE_TABS)[number];

export const MORE_LOOK: Record<MoreTab, { icon: IconName; tone: Tone; title: I18nKey; hint: I18nKey }> = {
  feedback: { icon: 'stars', tone: 'amber', title: 'feedbackTab', hint: 'moreFeedbackHint' },
  catalog: { icon: 'gift', tone: 'violet', title: 'catalog', hint: 'moreCatalogHint' },
  branches: { icon: 'shop', tone: 'green', title: 'branches', hint: 'moreBranchesHint' },
  logs: { icon: 'logs', tone: 'blue', title: 'logs', hint: 'moreLogsHint' },
  reports: { icon: 'excel', tone: 'green', title: 'reports', hint: 'moreReportsHint' },
  settings: { icon: 'gear', tone: 'zinc', title: 'moreSettings', hint: 'moreSettingsHint' },
};

/** Everything that is not needed every day: one big button each, with one line saying what it is. */
export function MorePanel({ data, go }: { data: AdminData; go: (x: MoreTab) => void }) {
  const { t } = usePrefs();
  const unseen = unseenFeedback(data);
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {MORE_TABS.map((id) => {
        const x = MORE_LOOK[id];
        return (
          <button key={id} onClick={() => go(id)} className="card flex min-h-24 items-center gap-4 text-start transition hover:border-brand-500">
            <Icon3D name={x.icon} tone={x.tone} size="lg" />
            <span className="min-w-0 flex-1">
              <span className="block text-xl font-black">{t(x.title)}</span>
              <span className="block text-base text-zinc-500">{t(x.hint)}</span>
            </span>
            {id === 'feedback' && unseen > 0 && <span className="num grid h-8 min-w-8 place-items-center rounded-full bg-red-600 px-2 text-base font-black text-white">{unseen}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** The switches of the whole app, in one place. */
export function SettingsPanel({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask } = usePrefs();
  const s = data.settings ?? {};
  const merges: { key: string; icon: IconName; title: I18nKey; on: I18nKey; off: I18nKey }[] = [
    { key: 'merge_expenses', icon: 'cart', title: 'mergeExpenses', on: 'mergeExpensesOn', off: 'mergeExpensesHint' },
    { key: 'merge_services', icon: 'scissors', title: 'mergeServices', on: 'mergeServicesOn', off: 'mergeServicesHint' },
  ];
  return (
    <div className="space-y-3">
      <SystemToggles data={data} act={act} />
      {data.branches.length > 1 &&
        merges.map((m) => {
          const on = s[m.key] === true;
          return (
            <Card key={m.key} className="flex items-center gap-3">
              <Icon3D name={m.icon} tone={on ? 'amber' : 'zinc'} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="text-lg font-black">{t(m.title)}</div>
                <div className="text-base text-zinc-500">{t(on ? m.on : m.off)}</div>
              </div>
              <Toggle checked={on} onChange={(v) => act({ type: 'set_setting', key: m.key, value: v }).catch(() => null)} label={t(on ? 'sysOn' : 'sysOff')} />
            </Card>
          );
        })}
      {/* lift today's device / network blocks */}
      <Card className="space-y-3">
        <div className="flex items-center gap-3">
          <Icon3D name="lock" tone="red" size="sm" />
          <div className="min-w-0 flex-1">
            <div className="text-lg font-black">{t('abuseBlocks')}</div>
            <div className="text-base text-zinc-500">{t('abuseBlocksHint')}</div>
          </div>
        </div>
        <Button
          variant="soft"
          className="w-full"
          onClick={async () => (await ask({ message: t('abuseClearConfirm'), confirmLabel: t('abuseClear') })) && act({ type: 'clear_client_blocks' }).catch(() => null)}
        >
          <Ico name="regenerate" /> {t('abuseClear')}
        </Button>
      </Card>
    </div>
  );
}
