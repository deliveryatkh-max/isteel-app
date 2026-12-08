import { useMemo } from 'react';
import { t, useLang } from '../i18n';
import { go, useApp } from '../state';
import { Segmented } from '../components/ui';

/** Home / Operations: today's numbers and the trips still running. */
export function OpsPage() {
  useLang();
  const { boot, ops } = useApp();
  const filter = 'active' as 'active' | 'inside' | 'out' | 'today';
  const k = useMemo(() => {
    const trips = ops ? ops.trips : [];
    const today = ops ? ops.today : boot.today;
    const todays = trips.filter(x => x.date === today);
    const open = trips.filter(x => !x.closed);
    return {
      today: todays.length,
      active: open.length,
      inside: open.filter(x => x.gateIn && !x.gateOut).length,
      out: open.filter(x => x.gateOut).length,
      canceled: todays.filter(x => x.stage === 'canceled').length,
      completed: todays.filter(x => x.stage === 'completed').length,
    };
  }, [ops, boot.today]);
  const Card = (c: { n: number | string; km: string; en: string; tone?: string; f?: typeof filter }) => (
    <button type="button" onClick={() => { /* numbers only */ }}
      className={'card !mb-0 !p-3 text-left ' + (c.f && filter === c.f ? '!border-accent' : '')} aria-pressed={c.f ? filter === c.f : undefined}>
      <div className={'text-[26px] font-bold leading-tight ' + (c.tone || 'text-brand')}>{c.n}</div>
      <div className="text-[13px] muted leading-snug">{t(c.km, c.en)}</div>
    </button>
  );
  return (
    <main className="max-w-3xl mx-auto p-3 sm:p-4">
      <div className="mb-3"><Segmented value="active" onChange={v => { if (v === 'history') go('/trips/history'); }} options={[{ v: 'active', km: 'ថ្ងៃនេះ', en: 'Today' }, { v: 'history', km: 'ប្រវត្តិជើងដឹក', en: 'Trip history' }]} /></div>
      <div className="grid grid-cols-3 gap-2 mb-3">
        <Card n={k.today} km="ជើងដឹកថ្ងៃនេះ" en="Trips today" f="today" />
        <Card n={k.active} km="កំពុងដំណើរការ" en="Active trips" f="active" />
        <Card n={k.inside} km="នៅក្នុងរោងចក្រ" en="Inside the site" f="inside" tone="text-warn" />
        <Card n={k.out} km="ចេញដឹកហើយ" en="Out on delivery" f="out" />
        <Card n={k.completed} km="បានបញ្ចប់ថ្ងៃនេះ" en="Completed today" tone="text-ok" />
        <Card n={k.canceled} km="លុបចោលថ្ងៃនេះ" en="Canceled today" tone="text-bad" />
      </div>
      {/* Kim (8 Dec 2026): the Active trips list and search moved to the Warehouse tab; Trips keeps the numbers only. */}
    </main>
  );
}
