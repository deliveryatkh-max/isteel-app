import { Fragment, useContext, useEffect, useMemo, useState } from 'react';
import { api, store } from '../api';
import { WaitBox } from './Waiting';
import { errText, fmtDateTime, fmtTime, kg as fmtKg, L, t, useLang, noId } from '../i18n';
import { AppCtx, go, matches, openTrips, useApp } from '../state';
import { TripCard } from '../components/TripCard';
import { SearchScan } from '../components/SearchScan';
import type { Label, TripDetail, TripDn, TripSummary } from '../types';
import { Alert, Badge, Modal, Opt, PhotoInput, Picker, Segmented, Spinner, toast } from '../components/ui';
import { Field, Section, scrollToMissing } from '../components/Form';
import { MultiPhoto, RateLinks, SignaturePad, SiteRateForm, siteRateSigned } from '../components/Proof';
import { TripSections } from './Trip';
import { GpsShare } from '../components/Track';
import { CalcButton } from '../components/Calc';
import { beep, ScanView, Scanner } from '../components/Scanner';
import { useSubmit, warmLocation } from '../components/submit';

/**
 * Kim's 9-step flow (20 Nov 2026). Gate In and Gate Out come from the Truck Scale.
 * Warehouse: 2 Arrival at loading area (warehouse), 3 Start Loading (DNs), 4 End Loading (total kg, photos, websling); 3–4 repeat per warehouse.
 * Driver: scans a DN to open only their own truck; 6 Arrival, 7 Start unloading, 8 Finish unloading, 9 Delivered / Failed / Canceled, per DN.
 */
const cleanDn = (s: string) => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/[^0-9A-Z-]/g, '');
const DONE = ['delivered', 'failed', 'canceled', 'moved'];
const MODE_KEY = 'dlv_steps_mode';
type Mode = 'wh' | 'drv';

export const STEP_NAMES: Record<number, [string, string]> = {
  1: ['ចូលថ្លឹង (ជញ្ជីង)', 'Gate In (scale)'], 2: ['ដល់កន្លែងឡើងទំនិញ', 'Arrival at loading area'], 3: ['ចាប់ផ្តើមឡើងទំនិញ', 'Start loading'],
  4: ['ឡើងទំនិញរួចរាល់', 'End loading'], 5: ['ចេញពីជញ្ជីង', 'Gate Out (scale)'], 6: ['មកដល់ទីតាំងទំលាក់', 'Arrival at destination'],
  7: ['ចាប់ផ្តើមទំលាក់ទំនិញ', 'Start unloading'], 8: ['ទំលាក់ទំនិញរួចរាល់', 'Finish unloading'], 9: ['ប្រគល់ / បរាជ័យ / លុបចោល', 'Delivered / Failed / Canceled'],
};
const stepName = (n: number) => n + '. ' + t(...STEP_NAMES[n]);

/** Last loading step done at the current warehouse (4, 5, 6) or 0. Works with the old script too. */
export const lastLoadOf = (x: TripSummary) => (x.lastLoad != null ? x.lastLoad : [4, 5, 6].indexOf(x.lastCode) >= 0 ? x.lastCode : 0);
/** Driver step (6–9) for a DN, from its leg. 0 = done. */
export const drvStepOf = (leg: string) => (DONE.indexOf(leg) >= 0 ? 0 : leg === 'at_customer' ? 7 : leg === 'unloading' ? 8 : leg === 'unloaded' ? 9 : 6);

/** Steps done on the 9-step bar (0–9): warehouse steps until Gate Out, then the least advanced DN. */
export function tripDone(trip: TripSummary): number {
  if (trip.closed) return 9;
  if (!trip.gateOut) { const ll = lastLoadOf(trip); return ll === 6 ? 4 : ll === 5 ? 3 : ll === 4 ? 2 : trip.gateIn ? 1 : 0; }
  const open = trip.dns.filter(d => d.leg !== 'canceled' && drvStepOf(d.leg));
  return open.length ? Math.min(...open.map(d => drvStepOf(d.leg))) - 1 : 9;
}
/** The 9-step tracker (Kim, 24 Nov 2026): green ticks = done, pulsing dot = next step, hollow = later. */
export function StepBar(p: { done: number }) {
  return (
    <div className="flex items-center mt-3" data-bar={p.done}>
      {Array.from({ length: 9 }, (_, i) => (
        <Fragment key={i}>
          {i ? <i className="flex-1 h-[2px]" style={{ background: i <= p.done ? 'var(--ok)' : 'var(--line)' }} /> : null}
          <span className={'stepdot' + (i < p.done ? ' done' : i === p.done ? ' now' : '')} title={stepName(i + 1)}>
            {i < p.done ? <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 6.2l2.2 2.2 4.8-4.8" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg> : i === p.done ? <b /> : null}
          </span>
        </Fragment>
      ))}
    </div>
  );
}
const OFFICE = ['admin', 'supervisor', 'logistics', 'security'];

export function useStepsMode(): [Mode, ((m: Mode) => void) | null] {
  const { boot } = useApp();
  const k = boot.user.roleKey;
  const fixed: Mode | null = k === 'driver' ? 'drv' : k === 'warehouse' ? 'wh' : null;
  const [m, setM] = useState<Mode>(() => (store.get(MODE_KEY) === 'drv' ? 'drv' : 'wh'));
  if (fixed) return [fixed, null];
  return [m, (v: Mode) => { setM(v); store.set(MODE_KEY, v); }];
}

export function StepsPage(p: { tripId?: string; dn?: string }) {
  useLang();
  const { boot, refreshOps } = useApp();
  const [mode, setMode] = useStepsMode();
  useEffect(() => { refreshOps(); warmLocation(); }, []);
  if (!boot.flow) {
    return (
      <main className="max-w-2xl mx-auto p-4">
        <Alert tone="warn">{t('ជំហានថ្មីត្រូវការ Apps Script ថ្មី។ សូមឲ្យអ្នកគ្រប់គ្រងបិទភ្ជាប់ Logic.gs និង Delivery.gs ហើយ Deploy New version។', 'The new steps need the new Apps Script. Ask the admin to re-paste Logic.gs and Delivery.gs and deploy a New version.')}</Alert>
        <a className="btn no-underline" href="#/record?old=1">➕ {t('ទម្រង់ចាស់', 'Old form')}</a>
      </main>
    );
  }
  return (
    <main className="max-w-2xl mx-auto p-3 sm:p-4 space-y-3">
      {setMode ? (
        <Segmented value={mode} onChange={v => { setMode(v); if (p.tripId) go('/steps'); }}
          options={[{ v: 'wh', km: '🏭 ឃ្លាំង', en: '🏭 Warehouse' }, { v: 'drv', km: '🚚 តៃកុង', en: '🚚 Driver' }]} />
      ) : null}
      {p.tripId ? <TruckSteps key={p.tripId + mode} id={p.tripId} mode={mode} dn={p.dn} />
        : mode === 'wh' ? <WarehouseList /> : <DriverScan />}
    </main>
  );
}

type QRow = { row: number; date: string; no: number; plate: string; driver: string; trip?: string; issued: number; called: number; wh: string; state: 'waiting' | 'called' | 'done' | 'skipped' };
type QData = { rows: QRow[]; boardKey: string; now: number };

/**
 * Warehouse board (Kim picked option 5, 8 Dec 2026): every truck inside (Gate In, no Gate Out) in one place with three tabs:
 * No call yet / Called / Loading. 🔔 calls any truck to the warehouse picked on top (trucks with a queue number keep it: "Call next"
 * takes the oldest numbered one). The driver's QR page and the TV board show called trucks. Lists update quietly every 30 s.
 */
function WarehouseList() {
  const { ops, boot, refreshOps } = useApp();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<'new' | 'called' | 'load'>('new');
  const [d, setD] = useState<QData | null>(null);
  const [err, setErr] = useState('');
  const [wh, setWh] = useState(() => store.get('q_wh') || '');
  const [askSkip, setAskSkip] = useState<number | null>(null);   // row waiting for the Remove? Yes/No tap (Kim, 9 Dec 2026)
  const [rm, setRm] = useState<TripSummary | null>(null);   // Admin removes a stale truck (Kim, 6 Dec 2026): Cancel trip with a reason
  // Admin clean-up (Kim, 8 Dec 2026): trips still inside here but not on the scale's Open list are closed together.
  const [stale, setStale] = useState<{ id: string; plate: string }[]>([]);
  const [staleAsk, setStaleAsk] = useState(false);
  const [staleBusy, setStaleBusy] = useState(false);
  const loadStale = () => { if (boot.isAdmin) api<{ trips: { id: string; plate: string }[] }>('staleList', {}).then(x => setStale(x.trips || [])).catch(() => setStale([])); };
  useEffect(() => { loadStale(); }, []);
  const closeStale = async () => {
    setStaleBusy(true);
    try { const r = await api<{ closed: number }>('staleClose', {}); toast('✅ ' + r.closed + ' ' + t('ជើងត្រូវបានបិទ', 'trips closed')); setStaleAsk(false); setStale([]); refreshOps(); }
    catch (e: any) { toast(errText(e.message || String(e))); }
    finally { setStaleBusy(false); }
  };
  const load = () => api<QData>('qList', {}).then(x => { setD(x); setErr(''); }).catch(e => setErr(errText(e.message || String(e))));
  useEffect(() => { load(); const i = setInterval(() => { const L = (window as any).LIVE; if (document.visibilityState === 'visible' && !(L && L.typing && L.typing())) load(); }, 30000); return () => clearInterval(i); }, []);
  if (!ops) return <Spinner />;
  const rows = d ? d.rows : [];
  const now = d ? d.now : Date.now();
  const inside = openTrips(ops).filter(x => x.gateIn && !x.gateOut);
  const rowOf: Record<string, QRow> = {};
  rows.forEach(r => { if (r.trip && (r.state === 'waiting' || r.state === 'called')) rowOf[r.trip] = r; });
  const atWh = (x: TripSummary) => lastLoadOf(x) >= 4;               // arrived at a warehouse, loading or loaded
  const match = (x: TripSummary) => !q.trim() || matches([x.id, x.plate, x.driver, x.dns.map(z => z.dn + ' ' + z.cust).join(' ')].join(' '), q);
  const loading = inside.filter(x => atWh(x) && match(x)).sort((a, b) => (b.gateIn || 0) - (a.gateIn || 0));
  const calledRows = rows.filter(r => r.state === 'called' && !inside.some(x => x.id === r.trip && atWh(x)) && (!q.trim() || matches(r.plate, q))).sort((a, b) => b.called - a.called);
  const fresh = inside.filter(x => !atWh(x) && !(rowOf[x.id] && rowOf[x.id].state === 'called') && match(x))
    .sort((a, b) => { const ra = rowOf[a.id], rb = rowOf[b.id]; if (ra && rb) return ra.issued - rb.issued; if (ra) return -1; if (rb) return 1; return (a.gateIn || 0) - (b.gateIn || 0); });
  const mins = (ms: number) => { const m = Math.max(0, Math.round((now - ms) / 60000)); return m >= 60 ? Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0') : m + ' min'; };
  // The row moves at once; the server is told in the background (a refusal puts the list back from the server).
  const send = (p: Record<string, unknown>, apply: (rs: QRow[]) => QRow[]) => {
    setD(o => (o ? { ...o, rows: apply(o.rows) } : o));
    api('qCall', p).then(() => load()).catch((e: any) => { toast(errText(e.message || String(e))); load(); });
  };
  const needWh = () => { if (!wh) { toast(t('ជ្រើសរើសឃ្លាំងជាមុន', 'Pick the warehouse first')); return true; } return false; };
  const callTrip = (x: TripSummary) => {
    if (needWh()) return;
    const r = rowOf[x.id];
    if (r) send({ row: r.row, wh }, rs => rs.map(z => (z.row === r.row ? { ...z, state: 'called' as const, wh, called: Date.now() } : z)));
    else send({ trip: x.id, plate: x.plate, driver: x.driver, wh }, rs => rs.concat({ row: -1, date: '', no: 0, plate: x.plate, driver: x.driver, trip: x.id, issued: Date.now(), called: Date.now(), wh, state: 'called' }));
  };
  const undo = (r: QRow) => { if (r.row > 0) send({ row: r.row, undo: true }, rs => rs.map(z => (z.row === r.row ? { ...z, state: 'waiting' as const, wh: '', called: 0 } : z))); };
  const skip = (r: QRow) => send({ row: r.row, skip: true }, rs => rs.map(z => (z.row === r.row ? { ...z, state: 'skipped' as const } : z)));
  const nextNumbered = fresh.find(x => rowOf[x.id] && rowOf[x.id].state === 'waiting');
  const cfg = (window as any).DELIVERY_CONFIG || {};
  const boardUrl = d ? location.origin + location.pathname.replace(/[^/]*$/, '') + 'queue-board.html?k=' + d.boardKey : '';
  const open = (id: string) => go('/steps/' + encodeURIComponent(id));
  const Tab = (c: { id: 'new' | 'called' | 'load'; km: string; en: string; n: number }) => (
    <button type="button" onClick={() => setTab(c.id)} className={'flex-1 rounded-[10px] py-2 px-1 text-[14px] font-extrabold border-0 cursor-pointer ' + (tab === c.id ? 'bg-brand text-onbrand' : 'bg-card muted')}>{t(c.km, c.en)} {c.n}</button>
  );
  return (
    <>
      <section className="card space-y-2">
        <div className="flex items-center gap-2">
          <b className="flex-1">🏭 {t('ឡាននៅក្នុងរោងចក្រ', 'Trucks inside')} · {inside.length}</b>
          <select className="in !w-auto font-bold" value={wh} onChange={e => { setWh(e.target.value); store.set('q_wh', e.target.value); }}>
            <option value="">{t('ឃ្លាំងរបស់ខ្ញុំ…', 'My warehouse…')}</option>
            {(boot.whEntr && boot.whEntr.length ? boot.whEntr : boot.warehouses).map(w => <option key={w} value={w}>{w}</option>)}
          </select>
        </div>
        {err && !d ? <Alert tone="warn">{t('ជួរឡានត្រូវការ Delivery.gs ថ្មី។', 'The queue needs the new Delivery.gs.')} {err}</Alert> : null}
        {nextNumbered ? <button type="button" className="btn btn-primary w-full font-bold min-h-[48px]" onClick={() => callTrip(nextNumbered)}>📣 {t('ហៅបន្ទាប់', 'Call next')} · {rowOf[nextNumbered.id].no} · {nextNumbered.plate}</button> : null}
      </section>
      <div className="flex gap-1.5">
        <Tab id="new" km="មិនទាន់ហៅ" en="No call yet" n={fresh.length} />
        <Tab id="called" km="បានហៅ" en="Called" n={calledRows.length} />
        <Tab id="load" km="កំពុងផ្ទុក" en="Loading" n={loading.length} />
      </div>
      <SearchScan q={q} setQ={setQ} trips={ops.trips} />
      <section className="card !py-1">
        {tab === 'new' ? (!fresh.length ? <p className="muted text-center py-4 m-0">{t('គ្មានឡានរង់ចាំការហៅទេ។', 'No truck is waiting for a call.')}</p> : fresh.map(x => {
          const r = rowOf[x.id];
          return (
            <div key={x.id} className="flex items-center gap-2 border-b border-line last:border-0 py-2">
              {r ? <b className="w-9 text-[20px]">{r.no}</b> : null}
              <button type="button" className="flex-1 min-w-0 text-left bg-transparent border-0 p-0 cursor-pointer" onClick={() => open(x.id)}>
                <b className="block text-[19px] font-extrabold tracking-wide">{x.plate}</b>
                <small className="muted">{t('ចូល ', 'In ') + fmtTime(x.gateIn) + ' · ' + mins(x.gateIn || now)}{Number(x.round) > 1 ? ' · ' + t('ជើងទី ', 'Round ') + x.round : ''}</small>
              </button>
              {r && askSkip === r.row ? (
                <>
                  <small className="font-bold">{t('លុប? ', 'Remove? ')}</small>
                  <button type="button" className="btn btn-sm !text-bad font-bold" onClick={() => { setAskSkip(null); skip(r); }}>{t('បាទ/ចាស', 'Yes')}</button>
                  <button type="button" className="btn btn-sm" onClick={() => setAskSkip(null)}>{t('ទេ', 'No')}</button>
                </>
              ) : (
                <>
                  <button type="button" className="btn" title={t('ហៅទៅឃ្លាំង', 'Call to warehouse')} onClick={() => callTrip(x)}>🔔</button>
                  {r ? <button type="button" className="btn btn-sm !text-bad ml-3 !opacity-70" title={t('លុបចេញពីជួរ', 'Remove from queue')} onClick={() => setAskSkip(r.row)}>✖</button>
                    : boot.isAdmin ? <button type="button" className="btn btn-sm !text-bad ml-3 !opacity-70" title={t('លុបចេញ', 'Remove')} onClick={() => setRm(x)}>✖</button> : null}
                </>
              )}
            </div>
          );
        })) : null}
        {tab === 'called' ? (!calledRows.length ? <p className="muted text-center py-4 m-0">{t('មិនទាន់មានឡានត្រូវបានហៅទេ។', 'No truck called yet.')}</p> : calledRows.map(r => (
          <div key={r.row + r.plate} className="flex items-center gap-2 border-b border-line last:border-0 py-2">
            {r.no ? <b className="w-9 text-[20px]">{r.no}</b> : null}
            <button type="button" className="flex-1 min-w-0 text-left bg-transparent border-0 p-0 cursor-pointer" onClick={() => r.trip && open(r.trip)}>
              <b className="block text-[19px] font-extrabold tracking-wide">{r.plate}</b>
              <small className="muted">→ {r.wh} · {mins(r.called)}</small>
            </button>
            <button type="button" className="btn" title={t('ដកការហៅ', 'Take back')} onClick={() => undo(r)}>↩</button>
          </div>
        ))) : null}
        {tab === 'load' ? (!loading.length ? <p className="muted text-center py-4 m-0">{t('គ្មានឡានកំពុងផ្ទុកទេ។', 'No truck is loading.')}</p> : loading.map(x => {
          const n = lastLoadOf(x) === 4 ? 3 : lastLoadOf(x) === 5 ? 4 : 5;
          return (
            <button key={x.id} type="button" className="w-full flex items-center gap-2 border-0 border-b border-line last:border-0 py-2 bg-transparent text-left cursor-pointer" onClick={() => open(x.id)}>
              <span className="flex-1 min-w-0"><b className="block text-[19px] font-extrabold tracking-wide">{x.plate}</b><small className="muted">{t('ចូល ', 'In ') + fmtTime(x.gateIn)}{x.wh ? ' · ' + x.wh : ''}</small></span>
              <span className={'text-[12.5px] font-bold rounded-full px-2.5 py-1 whitespace-nowrap ' + (n === 5 ? 'bg-oksoft text-ok' : 'bg-warnsoft text-warn')}>{n === 5 ? t('រង់ចាំថ្លឹងចេញ', 'Wait Gate Out') : stepName(n)}</span>
            </button>
          );
        })) : null}
        {tab === 'new' && boot.isAdmin && stale.length ? <button type="button" className="btn w-full mt-2 !text-bad" onClick={() => setStaleAsk(true)}>🧹 {t('បិទឡាន ' + stale.length + ' ដែលមិននៅក្នុងជញ្ជីង', 'Close ' + stale.length + ' trucks not on the scale')}</button> : null}
        {cfg.API_URL && boardUrl ? <a className="block text-[13px] muted pt-2" href={boardUrl} target="_blank" rel="noreferrer">📺 {t('បើកក្តារ TV', 'Open the TV board')}</a> : null}
      </section>
      {rm ? <CancelTrip trip={rm} truckType={boot.plates.some(y => y.plate === rm.plate) ? 'isi' : 'rented'} onClose={() => setRm(null)} onDone={() => setRm(null)} /> : null}
      {staleAsk ? (
        <Modal title={'🧹 ' + t('បិទជើងដែលមិននៅក្នុងជញ្ជីង', 'Close trips not on the scale')} onClose={() => setStaleAsk(false)}>
          <p className="mt-0">{t('ជើងទាំងនេះនៅក្នុងកម្មវិធីនេះ ប៉ុន្តែមិនមាននៅក្នុងបញ្ជីរង់ចាំថ្លឹងលើកទី២ នៃជញ្ជីងទេ។ ពួកវានឹងត្រូវលុបចោល (មានកំណត់ត្រា)។', 'These trips are inside here but not on the scale waiting list. They will be canceled (kept in the log).')}</p>
          <p className="font-bold">{stale.map(x => x.plate).join(', ')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={() => setStaleAsk(false)}>{t('ត្រលប់', 'Back')}</button>
            <button type="button" className="btn !bg-bad !border-bad !text-white" disabled={staleBusy} onClick={closeStale}>{staleBusy ? '…' : '🧹 ' + t('បិទទាំងអស់', 'Close all')}</button>
          </div>
        </Modal>
      ) : null}
      <NotWeighed list={inside} />
    </>
  );
}

/**
 * Truck not in the list = not weighed in at the scale: do not load (Kim, 28 Nov 2026). The warehouse types the plate;
 * Reject saves it so the Truck Scale report shows which drivers forget the 1st weigh.
 */
function NotWeighed(p: { list: TripSummary[] }) {
  const [plate, setPlate] = useState('');
  const [state, setState] = useState<'' | 'out' | 'busy' | 'saved'>('');
  const norm = (v: string) => v.toUpperCase().replace(/\s+/g, '');
  const check = () => {
    const v = norm(plate);
    if (!v) return;
    const hit = p.list.find(x => norm(x.plate) === v);
    if (hit) { go('/steps/' + encodeURIComponent(hit.id)); return; }
    setState('out');
  };
  const reject = async () => {
    setState('busy');
    try {
      const r: any = await api('whReject', { plate: norm(plate) });
      if (r && r.tripId) { go('/steps/' + encodeURIComponent(r.tripId)); return; }
      setState('saved'); toast('🚫 ' + t('បានកត់ត្រាការបដិសេធ', 'Refusal saved') + ' · ' + norm(plate));
    } catch (e: any) { setState('out'); toast(errText(e.message || String(e))); }
  };
  return (
    <section className="card">
      <b className="block mb-1">🔎 {t('ឡានមិនមានក្នុងបញ្ជី?', 'Truck not in the list?')}</b>
      <div className="flex gap-2">
        <input className="in flex-1 min-w-0 font-bold tracking-wide" autoCapitalize="characters" autoComplete="off" placeholder={t('វាយលេខឡាន', 'Type the plate')} value={plate}
          onChange={e => { setPlate(e.target.value); setState(''); }} onKeyDown={e => { if (e.key === 'Enter') check(); }} />
        <button type="button" className="btn btn-primary" onClick={check} disabled={!plate.trim()}>{t('ពិនិត្យ', 'Check')}</button>
      </div>
      {state === 'out' || state === 'busy' ? (
        <div className="mt-2">
          <Alert tone="bad"><b className="block text-[16px]">❌ {t('មិនទាន់ថ្លឹងលើកទី១', 'Not weighed in')}</b>{norm(plate)} {t('មិនទាន់ថ្លឹងលើកទី១ទេ។ កុំឡើងទំនិញ។ ឲ្យឡានទៅថ្លឹងសិន។', 'has no 1st weigh. Do not load. Send the truck to the scale first.')}</Alert>
          <button type="button" className="btn w-full mt-2 !border-bad !text-bad font-bold" onClick={reject} disabled={state === 'busy'}>🚫 {t('បដិសេធមិនឲ្យឡើងទំនិញ', 'Reject loading')}</button>
        </div>
      ) : state === 'saved' ? <div className="mt-2"><Alert tone="info">🚫 {t('បានបដិសេធ', 'Refused')} · {norm(plate)}</Alert></div> : null}
    </section>
  );
}

/** Driver: scan or type a DN; only that DN's truck opens (Kim, 20 Nov 2026). */
function DriverScan() {
  const { ops } = useApp();
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  async function open(raw: string) {
    const d = cleanDn(raw);
    setErr('');
    if (!/^[0-9A-Z-]{4,20}$/.test(d)) { setErr(t('លេខ DN មិនត្រឹមត្រូវ', 'Not a DN number')); return; }
    const own = openTrips(ops).filter(x => x.dns.some(z => z.dn === d)).sort((a, b) => (b.gateIn || 0) - (a.gateIn || 0));
    if (own.length) { go('/steps/' + encodeURIComponent(own[0].id) + '?dn=' + d); return; }
    setBusy(true);
    try {
      const info = await api<{ openTrips: string[] }>('dn', { dn: d, lite: 1 });
      if (info && info.openTrips && info.openTrips.length) go('/steps/' + encodeURIComponent(info.openTrips[info.openTrips.length - 1]) + '?dn=' + d);
      else setErr(t('DN ' + d + ' មិនទាន់នៅលើឡានណាមួយទេ។ ឃ្លាំងត្រូវវាយ DN ពេលឡើងទំនិញ។', 'DN ' + d + ' is not on a truck yet. The warehouse adds it at Start Loading.'));
    } catch (e: any) { setErr(errText(e.message)); }
    finally { setBusy(false); }
  }
  return (
    <>
      <Alert tone="info">{t('ស្កេន DN ដើម្បីបើកឡានរបស់អ្នក។', 'Scan a DN to open your truck.')}</Alert>
      <ScanView onCode={open} tall />
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); open(typed); }}>
        <input className="in flex-1" inputMode="numeric" placeholder={t('ឬវាយលេខ DN', 'or type the DN')} value={typed} onChange={e => setTyped(e.target.value)} />
        <button type="submit" className="btn-primary" disabled={busy}>{busy ? '…' : t('បើក', 'Open')}</button>
      </form>
      {err ? <Alert tone="bad">{err}</Alert> : null}
    </>
  );
}

/** Event code -> step number of the 9-step bar. */
const STEP_OF_CODE: Record<number, number> = { 1: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 12: 7, 13: 8, 9: 9, 10: 9, 11: 9 };
/**
 * Tap a done circle (Kim, 15 Dec 2026): what was recorded for that step (time, who, warehouse, DN, kg, remark, photos).
 * Supervisor / Executive / Reviewer / Admin also get "Go back to this step", which takes back the later steps one by one (the same
 * rules as Edit previous step: Gate In / Gate Out come from the scale; a completed trip is admin only).
 */
function StepInfo(p: { step: number; trip: TripSummary; rows: TripDetail['rows']; onClose: () => void; onChanged: () => void }) {
  const { boot } = useApp();
  const rk = boot.user.roleKey;
  const canEdit = (rk === 'admin' || rk === 'supervisor') && (!p.trip.closed || rk === 'admin');
  const sorted = p.rows.slice().sort((a, b) => a.row - b.row);
  const mine = sorted.filter(r => STEP_OF_CODE[r.code] === p.step);
  const first = mine.length ? sorted.indexOf(mine[0]) : -1;
  const later = first >= 0 ? sorted.length - first : 0;
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  async function goBack() {
    setBusy(true);
    try {
      for (let i = 0; i < later; i++) await api('undoStep', { tripId: p.trip.id, reason: 'Back to step ' + p.step });
      toast('↩ ' + t('បានត្រឡប់ទៅជំហាននេះ', 'Went back to this step'));
    } catch (e: any) { toast('⚠️ ' + errText(e.message || String(e))); }
    finally { setBusy(false); p.onChanged(); }
  }
  const photo = (u: string, k: string) => (u ? <a key={k} className="text-[13px]" href={u} target="_blank" rel="noreferrer">📷 {k}</a> : null);
  return (
    <Modal title={stepName(p.step)} onClose={p.onClose}>
      {!mine.length ? <p className="muted">{t('គ្មានកំណត់ត្រា', 'Nothing recorded for this step.')}</p> : mine.map(r => (
        <div key={r.row} className="py-2 border-b border-line last:border-0 text-[14px]">
          <b>{fmtDateTime(r.time)}</b> · {r.user || r.recorder}
          <div className="muted text-[13px]">{[r.wh, r.dn ? 'DN ' + r.dn : '', r.kg ? r.kg + ' kg' : '', r.websling ? 'Websling: ' + r.websling : ''].filter(Boolean).join(' · ')}</div>
          {r.remark ? <div className="text-[13px]">{r.remark}</div> : null}
          <div className="flex gap-3 flex-wrap">{photo(r.truckPhoto, 'Truck')}{photo(r.goodsPhoto, 'Goods')}{photo(r.billPhoto, 'Bill')}</div>
        </div>
      ))}
      {canEdit && mine.length ? (
        ask ? (
          <div className="mt-3 grid gap-2">
            <Alert tone="warn">{t('នឹងលុបជំហានក្រោយៗ ' + later + ' កំណត់ត្រា ដើម្បីកែជំហាននេះ។', later + ' record(s) from this step on will be taken back so it can be redone.')}</Alert>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="btn" disabled={busy} onClick={() => setAsk(false)}>{t('ទេ', 'No')}</button>
              <button type="button" className="btn-primary" disabled={busy} onClick={goBack}>{busy ? '…' : t('បាទ/ចាស', 'Yes')}</button>
            </div>
          </div>
        ) : <button type="button" className="btn w-full mt-3" onClick={() => setAsk(true)}>✏️ {t('កែ៖ ត្រឡប់ទៅជំហាននេះ', 'Edit: go back to this step')}</button>
      ) : null}
    </Modal>
  );
}

function TruckSteps(p: { id: string; mode: Mode; dn?: string }) {
  const { boot, ops, live, tick, refreshOps, patchTrip } = useApp();
  const app = { refreshOps, release: (x: TripSummary | null) => { if (x && patchTrip) patchTrip(x, 'release'); } };
  const fromOps = openTrips(ops).find(x => x.id === p.id) || null;
  const [detail, setDetail] = useState<TripDetail | null>(null);
  const [err, setErr] = useState('');
  const [hist, setHist] = useState(false);
  const [tapStep, setTapStep] = useState(0);   // Kim (15 Dec 2026): tap a circle to review that step
  const [links, setLinks] = useState(false);
  const [n, setN] = useState(0);
  const [cancel, setCancel] = useState(false);
  const [back, setBack] = useState(false);
  const [backing, setBacking] = useState(false);
  const [sureBack, setSureBack] = useState(false);
  // Kim (8 Dec 2026): on an open trip one tap goes straight back to the previous step's form (no reason asked).
  async function goBack() {
    setBacking(true);
    try { await api('undoStep', { tripId: p.id }); toast('↩ ' + t('បានត្រឡប់ក្រោយមួយជំហាន', 'Went back one step')); app.release(trip); await app.refreshOps(); setN(x => x + 1); }
    catch (e: any) { toast('⚠️ ' + errText(e.message || String(e))); }
    finally { setBacking(false); }
  }
  useEffect(() => {
    let on = true;
    api<TripDetail>('trip', { tripId: p.id }).then(x => { if (on) setDetail(x); }).catch(e => { if (on && !fromOps) setErr(errText(e.message)); });
    return () => { on = false; };
  }, [p.id, live, tick, n, fromOps && fromOps.lastTime, fromOps && fromOps.dns.map(d => d.leg).join()]);
  const trip: TripSummary | null = fromOps || detail;
  if (err) return <Alert tone="bad">{err}</Alert>;
  if (!trip) return <Spinner />;
  const truckType = boot.plates.some(x => x.plate === trip.plate) ? 'isi' : 'rented';
  const office = OFFICE.indexOf(boot.user.roleKey) >= 0;
  // Kim (8 Dec 2026): go back one step to redo it. Admin / Supervisor / Logistics while open; after the trip is completed only an admin.
  const rk = boot.user.roleKey;
  const canBack = (rk === 'admin' || rk === 'supervisor' || rk === 'logistics' || rk === 'warehouse' || rk === 'driver') && (!trip.closed || rk === 'admin') && tripDone(trip) >= 2;
  const canCancel = !trip.closed && office && boot.events.some(e => e.code === 10 && e.can);   // drivers and warehouse see only their step
  const done = tripDone(trip), cur = Math.min(done + 1, 9);
  // Kim (24 Nov 2026): say "Next step" so the chip is not read as the current status.
  const chip = trip.closed ? L(boot.stages[trip.stage]) || trip.stage : t('ជំហានបន្ទាប់៖ ', 'Next step: ') + stepName(cur) + (!trip.gateOut && trip.wh && cur >= 3 ? ' · ' + trip.wh : '');
  return (
    <>
      {/* Kim (24 Nov 2026): header option D for every screen: navy band with the number plate (blue), 9 slim
          segments, Gate In/Out times, a big done/9 counter and a plain "Next step: …" line (Kim: no button look, the form below has the Record button). */}
      <div className="card tripcard">
        <div className="tripband">
          <div className="flex items-center justify-between gap-3">
            <span className="lpbadge"><small>CAMBODIA</small><b>{trip.plate}</b></span>
            <span className="tripinfo min-w-0 text-right" data-info="trip">
              <span className="block overflow-hidden text-ellipsis whitespace-nowrap">{[office ? noId(trip.driver) : '', office && detail ? detail.company : '', trip.round].filter(Boolean).join(' · ')}</span>
              <span className="block">{trip.id}</span>
            </span>
          </div>
          {/* Kim (8 Dec 2026, option A): numbered circles, green tick when done, the next step pulses. */}
          <div className="tripsegs tripnums" data-bar={done}>
            {Array.from({ length: 9 }, (_, i) => (
              <Fragment key={i}>
                {i ? <i className={'nl' + (i <= done ? ' d' : '')} /> : null}
                <span className={'nd' + (i < done ? ' d' : i === done ? ' n' : '')} title={stepName(i + 1)} role="button" tabIndex={0} style={{ cursor: i < done ? 'pointer' : undefined }}
                  onClick={() => { if (i < done) setTapStep(i + 1); }}>{i < done ? '✓' : i + 1}</span>
              </Fragment>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 muted text-[12.5px]">
          <span>⚖️ {t('ចូល', 'In')} {trip.gateIn ? fmtTime(trip.gateIn) : '–'}</span>
          <span>⚖️ {t('ចេញ', 'Out')} {trip.gateOut ? fmtTime(trip.gateOut) : '–'}</span>
          <span className="tripcount">{done}<small>/9</small></span>
        </div>
        {trip.closed ? <span className="block mt-2 text-[13px] font-bold text-ok" data-chip="step">✅ {chip}</span> : (
          <button type="button" className="tripcta" data-chip="step" onClick={() => { const el = document.getElementById('stepform'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
            <span className="overflow-hidden text-ellipsis whitespace-nowrap">{chip}</span>
          </button>
        )}
      </div>
      {tapStep && detail ? <StepInfo step={tapStep} trip={trip} rows={detail.rows} onClose={() => setTapStep(0)} onChanged={async () => { setTapStep(0); app.release(trip); await app.refreshOps(); setN(x => x + 1); }} /> : null}
      {/* Kim (24 Nov 2026): once the driver part shows the stop card, the stops list repeats it: hidden. */}
      {office && trip.dns.length && !(trip.gateOut && !trip.closed && p.mode !== 'wh') ? <StopsCard trip={trip} /> : null}
      {/* Kim (7 Dec 2026): the page reloads itself for a new app version; never while a step form is open (typed DNs, kg and photos live in the app, not in the boxes live.js checks). */}
      <div id="stepform" className="scroll-mt-20">
      {trip.closed ? <Alert tone="ok">✅ {t('ជើងដឹកនេះបានបញ្ចប់', 'This trip is finished')}</Alert> : null}
      {/* Kim (24 Nov 2026): the driver's survey stays after the last Delivered closes the trip, until it is sent. */}
      {p.mode === 'wh' ? (trip.closed ? null : <WarehouseStep trip={trip} truckType={truckType} />)
        : <DriverSteps trip={trip} truckType={truckType} dn={p.dn} sites={detail ? detail.sites : undefined} />}
      </div>
      {canBack ? <button type="button" className="btn w-full !text-white font-bold" style={{ background: '#e8860c', borderColor: '#e8860c' }} disabled={backing} onClick={() => (trip.closed ? setBack(true) : setSureBack(true))}>{backing ? '…' : '↩ ' + t('កែជំហានមុន', 'Edit previous step')}</button> : null}
      {sureBack ? <Sure title={'↩ ' + t('កែជំហានមុន? ជំហានចុងក្រោយនឹងត្រូវលុប។', 'Edit previous step? The last step will be removed.')} onNo={() => setSureBack(false)} onYes={() => { setSureBack(false); goBack(); }} /> : null}
      <WaitBox trip={trip} />
      {office && detail ? (
        <div className="grid gap-2">
          <button type="button" className="btn w-full" onClick={() => setLinks(!links)}>🔗 {t('តំណតៃកុង / អតិថិជន', 'Driver / customer links')}</button>
          {links ? <TripSections d={detail} reload={() => setN(n + 1)} show="links" /> : null}
          <button type="button" className="btn w-full" onClick={() => setHist(!hist)}>🕒 {t('ប្រវត្តិ · រូបថត · ភស្តុតាង', 'History · photos · proof')}</button>
          {hist ? <TripSections d={detail} reload={() => setN(n + 1)} show="history" /> : null}
          {canCancel ? <button type="button" className="btn w-full !bg-bad !border-bad !text-white font-bold" onClick={() => setCancel(true)}>🚫 {t('លុបចោលជើងដឹក', 'Cancel trip')}</button> : null}
        </div>
      ) : null}
      {back ? <BackStep trip={trip} onClose={() => setBack(false)} onDone={() => { setBack(false); setN(n + 1); }} /> : null}
      {cancel ? <CancelTrip trip={trip} truckType={truckType} onClose={() => setCancel(false)} onDone={() => { setCancel(false); setN(n + 1); }} /> : null}
    </>
  );
}

/** Office (O1 B): DNs grouped by customer = stops, each DN ticked when delivered. */
function StopsCard(p: { trip: TripSummary }) {
  const stops = groupStops(p.trip.dns.filter(d => d.leg !== 'canceled'), false);
  return (
    <div className="card grid gap-2" data-stops={stops.length}>
      {stops.map(sp => (
        <div key={sp.key}>
          <div className="flex justify-between gap-2"><b>📍 {sp.cust ? sp.cust.replace(/^\s*\d+\s*-\s*/, '') : 'DN ' + sp.dns[0].dn}</b><span className="muted text-[12.5px] whitespace-nowrap">{sp.dns.length} DN{sp.kg ? ' · ' + fmtKg(sp.kg) : ''}</span></div>
          <div className="flex flex-wrap gap-1.5 mt-1">{sp.dns.map(d => <span key={d.dn} className={'text-[12.5px] font-bold rounded-md px-2 py-0.5 ' + (d.leg === 'delivered' ? 'bg-oksoft text-ok' : d.leg === 'failed' ? 'bg-badsoft text-bad' : 'bg-soft text-brand')}>{d.dn}{d.leg === 'delivered' ? ' ✓' : d.leg === 'failed' ? ' ✗' : ''}</span>)}</div>
        </div>
      ))}
    </div>
  );
}

/** DNs to the same customer = one stop (Kim, 23 Nov 2026). byStep: also split by the driver step, so a stop records together. */
type Stop = { key: string; cust: string; step: number; dns: TripSummary['dns']; kg: number };
function groupStops(dns: TripSummary['dns'], byStep: boolean): Stop[] {
  const out: Stop[] = [];
  dns.forEach(d => {
    const step = drvStepOf(d.leg);
    const key = (d.cust || 'dn:' + d.dn) + (byStep ? '|' + step : '');
    let g = out.find(x => x.key === key);
    if (!g) { g = { key, cust: d.cust, step, dns: [], kg: 0 }; out.push(g); }
    g.dns.push(d);
    g.kg += Number(d.kg || d.loadKg || 0);
  });
  return out;
}

/** Cancel the whole trip with the reason (old form's Cancel, Kim 22 Nov 2026). */
function CancelTrip(p: { trip: TripSummary; truckType: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const st = useStep();
  const bad = reason.trim().length < 3;
  async function go() {
    setTried(true);
    if (bad) return;
    const ok = await st.save({ tripId: p.trip.id, truckType: p.truckType, code: 10, remark: reason.trim() }, t('លុបចោលជើងដឹក', 'Cancel trip') + ' · ' + p.trip.plate);
    if (ok) p.onDone();
  }
  return (
    <Modal title={'🚫 ' + t('លុបចោលជើងដឹក', 'Cancel trip')} onClose={p.onClose}>
      {st.dialog}
      <p className="mt-0">{p.trip.plate} · {p.trip.id}</p>
      <Field icon="📝" label={t('មូលហេតុ', 'Reason')} required need={bad} error={tried && bad ? t('សូមសរសេរមូលហេតុ', 'Write the reason') : ''} id="creason">
        <textarea className={'in min-h-[64px] ' + (tried && bad ? '!border-bad' : '')} value={reason} onChange={e => setReason(e.target.value)} />
      </Field>
      {st.error ? <Alert tone="bad">{st.error}</Alert> : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn" onClick={p.onClose}>{t('ត្រលប់', 'Back')}</button>
        <button type="button" className="btn !bg-bad !border-bad !text-white" disabled={st.saving} onClick={go}>{st.saving ? '…' : '🚫 ' + t('លុបចោល', 'Cancel trip')}</button>
      </div>
    </Modal>
  );
}

/** Yes/No box before a button that is easy to tap by mistake (Kim, 17 Dec 2026). */
function Sure(p: { title: string; onYes: () => void; onNo: () => void }) {
  return (
    <Modal title={p.title} onClose={p.onNo}>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn font-bold" onClick={p.onNo}>{t('ទេ', 'No')}</button>
        <button type="button" className="btn-primary" onClick={p.onYes}>{t('បាទ/ចាស', 'Yes')}</button>
      </div>
    </Modal>
  );
}
/** Edit previous step (Kim, 8 Dec 2026): the newest step goes back to be recorded again; the reason is kept in the audit log. */
function BackStep(p: { trip: TripSummary; onClose: () => void; onDone: () => void }) {
  const { refreshOps, patchTrip } = useApp();
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const bad = reason.trim().length < 3;
  async function go() {
    setTried(true);
    if (bad) return;
    setBusy(true); setErr('');
    try { await api('undoStep', { tripId: p.trip.id, reason: reason.trim() }); toast('↩ ' + t('បានត្រឡប់ក្រោយមួយជំហាន', 'Went back one step')); if (patchTrip) patchTrip(p.trip, 'release'); await refreshOps(); p.onDone(); }
    catch (e: any) { setErr(errText(e.message || String(e))); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={'↩ ' + t('កែជំហានមុន', 'Edit previous step')} onClose={p.onClose}>
      <p className="mt-0">{p.trip.plate} · {p.trip.id}<br /><span className="muted text-[13px]">{t('ជំហានចុងក្រោយនឹងត្រូវលុប ហើយកត់ត្រាម្តងទៀត។', 'The latest step is removed so it can be recorded again.')}</span></p>
      <Field icon="📝" label={t('មូលហេតុ', 'Reason')} required need={bad} error={tried && bad ? t('សូមសរសេរមូលហេតុ', 'Write the reason') : ''} id="breason">
        <textarea className={'in min-h-[64px] ' + (tried && bad ? '!border-bad' : '')} value={reason} onChange={e => setReason(e.target.value)} />
      </Field>
      {err ? <Alert tone="bad">{err}</Alert> : null}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn" onClick={p.onClose}>{t('ត្រលប់', 'Back')}</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={go}>{busy ? '…' : '↩ ' + t('កែជំហានមុន', 'Edit previous step')}</button>
      </div>
    </Modal>
  );
}

/** Kim (8 Dec 2026, video): after Save the screen flipped back to the empty form for a few seconds, because the server
 *  answered the next 'ops' from its cache (older than the save). Keep the saved trip on screen for 60 s, then let the server win. */
function keepTrip(app: any, trip: TripSummary) {
  app.patchTrip(trip, true);
  setTimeout(() => app.patchTrip(trip, 'release'), 60000);
}

/** Steps whose instant save came back with a warning: the next try waits for the server (so the warning can be asked). */
const askFirst = new Set<string>();

/**
 * Saves one step; returns the server answer ({} when kept on the phone to send later), or null when it was not saved.
 * optimistic (Kim, 24 Nov 2026 "submit is still slow"): the screen moves to the next step at once and the step is sent
 * in the background; a refusal or warning puts the trip back as the server has it and says why.
 */
function useStep(link?: { t: string; k: string }, onSaved?: () => void, drv?: DrvLink) {
  const app = useContext(AppCtx);   // missing on the driver link page (no sign-in)
  const sub = useSubmit(link ? 'drvRecord' : 'record');
  const [saving, setSaving] = useState(false);
  const done = (r: any, label: string) => {
    toast('✅ ' + t('បានកត់ត្រា', 'Recorded') + ': ' + label);
    if (app) { if (r.ok && r.data && r.data.trip && app.patchTrip) keepTrip(app, r.data.trip); app.refreshOps(); } else if (onSaved) onSaved();
  };
  async function save(payload: any, label: string, optimistic?: (trip: TripSummary) => TripSummary, trip?: TripSummary, onAnswer?: (data: any) => void): Promise<any> {
    const body = Object.assign({ v2: true }, payload, link || {});
    const key = String(payload.tripId) + ':' + payload.code;
    // Signed-in screens patch the trip in the app; the driver link page (no sign-in) patches its own copy (Kim, 24 Nov 2026).
    const canPatch = app ? !!app.patchTrip : !!(drv && drv.patch);
    if (optimistic && trip && canPatch && !askFirst.has(key)) {
      if (app) app.patchTrip!(optimistic(trip), true); else drv!.patch!(optimistic);
      sub.send(body, label, { noAsk: true }).then(r => {
        if (app) app.patchTrip!(trip, 'release');
        const ok = r.ok || ('queued' in r && r.queued);
        if (ok) { toast('✅ ' + t('បានកត់ត្រា', 'Recorded') + ': ' + label); if (r.ok && onAnswer) onAnswer(r.data || {}); }
        else if ('warnings' in r && r.warnings) { askFirst.add(key); window.setTimeout(() => { save(payload, label, optimistic, trip, onAnswer); }, 300); }   // Kim (15 Dec 2026): ask at once, not "click again"
        else toast('⚠️ ' + t('មិនបានកត់ត្រា', 'Not recorded') + ': ' + label + ('error' in r && r.error ? ' · ' + r.error : ''));
        if (app) { if (ok && r.ok && r.data && r.data.trip) keepTrip(app, r.data.trip); app.refreshOps(); } else drv!.settle!();
      });
      return {};
    }
    setSaving(true);
    try {
      const r = await sub.send(body, label);
      if (r.ok || ('queued' in r && r.queued)) { askFirst.delete(key); done(r, label); return r.ok ? r.data || {} : {}; }
      return null;
    } finally { setSaving(false); }
  }
  return { save, saving, error: sub.error, dialog: sub.dialog };
}

/** What the screen shows right after a step, before the server answers (same fields the server sets). */
const afterLoad = (code: 4 | 6, wh?: string) => (x: TripSummary): TripSummary => ({ ...x, lastLoad: code, lastCode: code, wh: wh || x.wh, lastTime: Date.now() });
const afterStop = (code: 8 | 12 | 13, dns: string[]) => (x: TripSummary): TripSummary => ({
  ...x, lastCode: code, lastTime: Date.now(),
  dns: x.dns.map(d => (dns.indexOf(d.dn) >= 0 && !['delivered', 'failed', 'canceled', 'moved'].includes(d.leg) ? { ...d, leg: code === 8 ? 'at_customer' : code === 12 ? 'unloading' : 'unloaded' } : d)),
});

const afterStart = (wh: string, add: TripDn[]) => (x: TripSummary): TripSummary => ({
  ...x, lastLoad: 5, lastCode: 5, wh: wh || x.wh, lastTime: Date.now(),
  dns: x.dns.concat(add.filter(a => !x.dns.some(d => d.dn === a.dn))),
});
const afterDeliver = (dns: string[]) => (x: TripSummary): TripSummary => ({
  ...x, lastCode: 9, lastTime: Date.now(),
  dns: x.dns.map(d => (dns.indexOf(d.dn) >= 0 && !['delivered', 'failed', 'canceled', 'moved'].includes(d.leg) ? { ...d, leg: 'delivered' } : d)),
});

/** Goods photos typed in but not saved yet: too big for the session draft, so kept in memory while the page stays open (a remount keeps them). */
const photoKeep = new Map<string, string[]>();

function WarehouseStep(p: { trip: TripSummary; truckType: string }) {
  const { boot, ops, refreshOps } = useApp();
  const trip = p.trip;
  const ll = lastLoadOf(trip);
  const [again, setAgain] = useState(false);
  // "Picking done" is remembered on this phone (it used to reset on every refresh, and the question came back; Kim, 15 Dec 2026).
  const doneKey = 'wpick:' + trip.id + ':' + trip.dns.length + ':' + trip.wh;
  const [done, setDoneRaw] = useState(() => { try { return localStorage.getItem(doneKey) === '1'; } catch (e) { return false; } });
  const setDone = (v: boolean) => { setDoneRaw(v); try { if (v) localStorage.setItem(doneKey, '1'); else localStorage.removeItem(doneKey); } catch (e) { /* storage blocked: stays on screen only */ } };
  const [wh, setWh] = useState('');
  const [dns, setDns] = useState<string[]>([]);
  const [dnIn, setDnIn] = useState('');
  const [dnErr, setDnErr] = useState('');
  // Kim (23 Nov 2026): a DN not in the Delivery Plan gets its customer here (for the live map and the customer's Telegram).
  const [custs, setCusts] = useState<Record<string, { custId: string; custName: string }>>({});
  const [kgIn, setKgIn] = useState('');
  const [dnKgs, setDnKgs] = useState<Record<string, string>>({});   // Kim (15 Dec 2026): several DNs from one warehouse: a kg for each
  const [photos, setPhotos] = useState<string[]>([]);
  const [websling, setWebsling] = useState<'' | 'yes' | 'no' | 'some'>('');
  const [scan, setScan] = useState(false);
  const [tried, setTried] = useState(false);
  const [askEnd, setAskEnd] = useState(false);   // Kim (7 Dec 2026): confirm before End Loading
  const [undoing, setUndoing] = useState(false);
  const st = useStep();
  const whOpts: Opt[] = useMemo(() => boot.warehouses.map(w => ({ value: w, label: w, sub: (boot.whNames || {})[w] || undefined })), [boot.warehouses]);
  const custOpts: Opt[] = useMemo(() => boot.customers.map(c => ({ value: c.id + '-' + c.name, label: c.name, sub: c.id })), [boot.customers]);
  const [planHit, setPlanHit] = useState<Record<string, boolean>>({});   // older plan rows found by the DN lookup
  const planSet = useMemo(() => new Set(boot.plan.map(x => x.dn)), [boot.plan]);
  const inPlan = { has: (d: string) => planSet.has(d) || !!planHit[d] };
  const splitCust = (c: string) => { const m = /^\s*(\d{6,})\s*-\s*(.*)$/.exec(c || ''); return m ? { custId: m[1], custName: m[2] } : { custId: '', custName: (c || '').trim() }; };
  // Draft (Kim, 10 Dec 2026: "data input half way was reset"): what is typed here is kept in this phone's session for 30 minutes,
  // so a reload or a stale refresh puts it back instead of clearing the form. Photos are too big to keep, so they are not part of it.
  const draftKey = 'wdraft:' + trip.id + ':' + ll;
  const clearDraft = () => { photoKeep.delete(draftKey); try { sessionStorage.removeItem(draftKey); } catch (e) { /* nothing to clear */ } };
  useEffect(() => {
    setTried(false); setPhotos(photoKeep.get(draftKey) || []);
    let d: { at: number; dnKgs?: Record<string, string>; wh: string; dns: string[]; dnIn: string; custs: Record<string, { custId: string; custName: string }>; kgIn: string; websling: '' | 'yes' | 'no' | 'some' } | null = null;
    try { d = JSON.parse(sessionStorage.getItem(draftKey) || 'null'); } catch (e) { d = null; }
    if (d && Date.now() - d.at < 30 * 60 * 1000) { setWh(d.wh || ''); setDns(d.dns || []); setDnIn(d.dnIn || ''); setCusts(d.custs || {}); setKgIn(d.kgIn || ''); setDnKgs(d.dnKgs || {}); setWebsling(d.websling || ''); }
    else { setCusts({}); setWh(''); setDns([]); setDnIn(''); setKgIn(''); setDnKgs({}); setWebsling(''); }
  }, [draftKey]);
  useEffect(() => {
    try {
      if (wh || dns.length || dnIn || kgIn || websling || Object.keys(custs).length || Object.keys(dnKgs).length) sessionStorage.setItem(draftKey, JSON.stringify({ at: Date.now(), wh, dns, dnIn, custs, kgIn, dnKgs, websling }));
    } catch (e) { /* storage full or blocked: the form just works without a draft */ }
  }, [draftKey, wh, dns, dnIn, custs, kgIn, dnKgs, websling]);
  useEffect(() => { if (photos.length) photoKeep.set(draftKey, photos); else photoKeep.delete(draftKey); }, [draftKey, photos]);

  if (trip.gateOut) return <Alert tone="ok">⚖️ {t('ឡានបានចេញពីជញ្ជីងហើយ', 'The truck has gone out at the scale')}</Alert>;
  const n = ll === 0 ? 2 : ll === 4 ? 3 : ll === 5 ? 4 : again ? 3 : 0;
  const base = { tripId: trip.id, truckType: p.truckType };
  const label = (k: number) => stepName(k) + ' · ' + trip.plate;
  // Kim (7 Dec 2026): undo a Finish tapped by mistake, until the truck is weighed out.
  const canUndo = !trip.gateOut && ll === 6 && boot.events.some(e => e.code === 6 && e.can);
  const [sureUndo, setSureUndo] = useState(false);
  async function undoEnd() {
    setUndoing(true);
    try { await api('undoEnd', { tripId: trip.id }); setDone(false); setAgain(false); toast('↩ ' + t('បានត្រឡប់វិញ', 'Undone') + ': ' + stepName(4)); await refreshOps(); }
    catch (e: any) { toast('⚠️ ' + errText(e.message || String(e))); }
    finally { setUndoing(false); }
  }
  const undoBtn = canUndo ? <><button type="button" className="btn w-full mt-2 !text-bad !border-bad font-bold" disabled={undoing} onClick={() => setSureUndo(true)}>{undoing ? '…' : '↩ ' + t('ត្រឡប់វិញ ឡើងទំនិញរួចរាល់ (ចុចខុស)', 'Undo Finish loading (tapped by mistake)')}</button>{sureUndo ? <Sure title={'↩ ' + t('ត្រឡប់វិញ ឡើងទំនិញរួចរាល់?', 'Undo Finish loading?')} onNo={() => setSureUndo(false)} onYes={() => { setSureUndo(false); undoEnd(); }} /> : null}</> : null;
  // Kim (22 Nov 2026): a DN already on another trip is flagged as soon as it is typed or scanned, not at Record.
  // Kim (23 Nov 2026): one DN may have several pickups, so it is only a warning; anyone can still add it.
  const usedMsg = (d: string, ids: string[]) => t('DN ' + d + ' មាននៅលើជើងដឹក ' + ids.join(', ') + ' រួចហើយ។', 'DN ' + d + ' is already on trip ' + ids.join(', ') + '.');
  const addDn = async (raw: string) => {
    const d = cleanDn(raw);
    setDnIn('');
    if (!/^[0-9A-Z-]{4,20}$/.test(d) || dns.indexOf(d) >= 0) return;
    setDnErr('');
    if ((trip.dns || []).some(z => z.dn === d && z.leg !== 'canceled')) {
      // Kim (23 Nov 2026): the same DN can be loaded again at another warehouse: warn only.
      beep();
      setDnErr(t('DN ' + d + ' បានឡើងលើឡាននេះរួចហើយ។', 'DN ' + d + ' was already loaded on this truck.'));
      // Same DN = same customer (Kim, 23 Nov 2026): fill the customer it was loaded with before.
      const prev = ((trip.dns || []).find(z => z.dn === d && z.cust) || {}).cust || '';
      if (!inPlan.has(d) && prev) setCusts(cur => (cur[d] ? cur : { ...cur, [d]: splitCust(prev) }));
      setDns(cur => (cur.indexOf(d) >= 0 ? cur : cur.concat(d)));
      return;
    }
    const local = openTrips(ops).filter(x => x.id !== trip.id && x.dns.some(z => z.dn === d && z.leg !== 'canceled')).map(x => x.id);
    let used = local;
    let knownCust = '';
    openTrips(ops).forEach(x => x.dns.forEach(z => { if (z.dn === d && z.cust && !knownCust) knownCust = z.cust; }));
    // Kim (24 Nov 2026): typing a DN was slow. The DN shows at once; the server check fills plan/customer/warning after.
    setDns(cur => (cur.indexOf(d) >= 0 ? cur : cur.concat(d)));
    if (!used.length) {
      try {
        const info = await api<{ plan?: unknown; legs: { tripId: string; leg: string; cust?: string }[] }>('dn', { dn: d, lite: 1 });
        if (info.plan) setPlanHit(cur => ({ ...cur, [d]: true }));
        used = Array.from(new Set((info.legs || []).filter(l => l.tripId !== trip.id && l.leg !== 'canceled').map(l => l.tripId)));
        if (!knownCust) knownCust = ((info.legs || []).find(l => l.cust) || {}).cust || '';
      } catch { /* offline: the server checks again at Record */ }
    }
    if (!inPlan.has(d) && knownCust) setCusts(cur => (cur[d] ? cur : { ...cur, [d]: splitCust(knownCust) }));
    if (used.length) {
      beep();
      setDnErr(usedMsg(d, used));
    }
  };

  if (n === 0) {
    if (done) return (
      <div className="waitline" data-wait="gateout">
        <span className="ok">✅ {t('ឡើងទំនិញរួចរាល់', 'Loading done')}</span>
        <span className="wait">⏳ {t('រង់ចាំថ្លឹងចេញនៅជញ្ជីង', 'Waiting for Gate Out at the scale')}<span className="dots"><i /><i /><i /></span></span>
        <button type="button" className="btn w-full mt-2 !text-white font-bold" style={{ background: '#e8860c', borderColor: '#e8860c' }} onClick={() => { setWh(trip.wh || ''); setDone(false); setAgain(true); }}>➕ {t('បន្ថែម DN (មុនចេញពីជញ្ជីង)', 'Add DN (before Gate Out)')}</button>
        {undoBtn}
      </div>
    );
    return (
      <Section icon="✅" title={t('ឡើងទំនិញរួចនៅ ', 'Loading done at ') + (trip.wh || '')}>
        <p className="ask-pulse mt-0">❓ {t('តើឡានត្រូវទៅឃ្លាំងមួយទៀតទេ?', 'Does the truck go to another warehouse?')}</p>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className="btn !text-white font-bold" style={{ background: '#0b76a0', borderColor: '#0b76a0' }} onClick={() => setAgain(true)}>🏭 {t('ឃ្លាំងបន្ទាប់', 'Next warehouse')}</button>
          <button type="button" className="btn !text-white font-bold" style={{ background: '#1e9e4a', borderColor: '#1e9e4a' }} onClick={() => setDone(true)}>✔ {t('រួចរាល់', 'Picking done')}</button>
        </div>
        <button type="button" className="btn w-full mt-2 !text-white font-bold" style={{ background: '#e8860c', borderColor: '#e8860c' }} onClick={() => { setWh(trip.wh || ''); setAgain(true); }}>➕ {t('បន្ថែម DN (ឃ្លាំងដដែល)', 'Add DN (same warehouse)')}</button>
        {undoBtn}
      </Section>
    );
  }

  const miss: Record<string, string> = {};
  if ((n === 2 || (n === 3 && again)) && !wh) miss.wh = t('សូមជ្រើសឃ្លាំង', 'Choose the warehouse');
  if (n === 3) {
    if (!dns.length) miss.dns = t('សូមបន្ថែម DN យ៉ាងហោចណាស់មួយ', 'Add at least one DN');
    dns.forEach(d => { if (!inPlan.has(d) && !(custs[d] && (custs[d].custName || custs[d].custId))) miss['cust_' + d] = t('សូមជ្រើសអតិថិជន', 'Choose the customer'); });
  }
  // Kim (22 Nov 2026): the total kg and goods photos are typed when each warehouse finishes loading (step 4).
  const batchDns = trip.dns.filter(d => d.leg === 'picked' && !(Number(d.loadKg) > 0) && !(Number(d.kg) > 0)).map(d => d.dn);
  const perDn = n === 4 && batchDns.length > 1;
  const dnTotal = batchDns.reduce((a, d) => a + (Number(dnKgs[d]) || 0), 0);
  if (n === 4) {
    if (perDn ? batchDns.some(d => !(Number(dnKgs[d]) > 0)) : !(Number(kgIn) > 0)) miss.kg = t('សូមវាយទំងន់សរុប (kg)', 'Type the total weight (kg)');
    if (!websling) miss.websling = t('សូមជ្រើស ប្រើ ឬមិនប្រើ', 'Choose Yes or No');
  }
  const m = tried ? miss : {};
  async function submit() {
    // Kim (16 Dec 2026): a DN typed in the box but not added with ➕ is added by Save, so it is never lost.
    if (n === 3 && /^[0-9A-Z-]{4,20}$/.test(cleanDn(dnIn)) && dns.indexOf(cleanDn(dnIn)) < 0) { await addDn(dnIn); return; }
    setTried(true);
    if (Object.keys(miss).length) { scrollToMissing(); return; }
    if (n === 2) { if (await st.save({ ...base, code: 4, wh }, label(2), afterLoad(4, wh), trip)) clearDraft(); }
    else if (n === 3) {
      // Instant when no warning can come back: every DN is in the Delivery Plan for this truck and on no other trip.
      const np = (s: string) => String(s || '').replace(/[\s-]/g, '').toUpperCase();
      const planOf = (dn: string) => (boot.plan || []).find(x => x.dn === dn);
      const usedElsewhere = (dn: string) => ((ops && ops.trips) || []).some(x => x.id !== trip.id && x.dns.some(d => d.dn === dn && d.leg !== 'canceled'));
      const clean = dns.every(dn => { const pl = planOf(dn); return pl && (!pl.plate || np(pl.plate) === np(trip.plate)) && !usedElsewhere(dn) && !trip.dns.some(d => d.dn === dn); });
      const w = again ? wh : trip.wh || '';
      const add: TripDn[] = dns.map(dn => { const pl = planOf(dn); return { dn, cust: pl ? (pl.custId && pl.custName ? pl.custId + '-' + pl.custName : pl.custName || pl.custId) : '', leg: 'picked', kg: 0 }; });
      const ok = await st.save({ ...base, code: 5, wh: w, dns: dns.map(dn => ({ dn, ...(inPlan.has(dn) ? {} : custs[dn] || {}) })) }, label(3), clean ? afterStart(w, add) : undefined, clean ? trip : undefined);
      if (ok) { setAgain(false); clearDraft(); }
    } else setAskEnd(true);   // End Loading: ask once more before it is saved
  }
  async function doEnd() {
    setAskEnd(false);
    if (await st.save({ ...base, code: 6, wh: trip.wh, kg: perDn ? dnTotal : Number(kgIn), ...(perDn ? { dnKg: Object.fromEntries(batchDns.map(d => [d, Number(dnKgs[d])])) } : {}), photos, websling: websling === 'some' ? 'some' : websling === 'yes' }, label(4), afterLoad(6), trip)) clearDraft();
  }
  return (
    <Section icon={n === 2 ? '🏭' : n === 3 ? '🏗️' : '✅'} title={n === 2 ? '2. ' + t('តើអ្នកមកឡើងទំនិញឃ្លាំងមួយណា? សូមជ្រើសរើស', 'Which warehouse are you loading at? Please choose')
      : n === 3 ? '3. ' + (again ? t('ឃ្លាំងបន្ទាប់ដែលត្រូវចាប់ផ្តើមឡើងទំនិញ', 'Next warehouse to start loading') : t('តើអ្នកចាប់ផ្តើមឡើងទំនិញអោយ DN មួយណា?', 'Which DN are you starting to load?'))
      : n === 4 ? '4. ' + t('ទំងន់ទំនិញ រូបថត និង ខ្សែ Websling', 'Goods weight, photos and webbing slings') : stepName(n)}>
      {st.dialog}
      {askEnd ? (
        <Modal title={'✅ ' + t('បញ្ជាក់ ឡើងទំនិញរួចរាល់', 'Confirm Finish loading')} onClose={() => setAskEnd(false)}>
          <p className="mt-0 font-bold">{trip.plate} · {trip.wh}</p>
          <p className="muted">{trip.dns.filter(d => d.leg !== 'canceled').map(d => d.dn).join(', ') || '—'} · {perDn ? dnTotal : kgIn} kg</p>
          <p>{t('តើឡើងទំនិញរួចរាល់ពិតមែនទេ?', 'Is loading really finished at this warehouse?')}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn" onClick={() => setAskEnd(false)}>{t('មិនទាន់', 'Not yet')}</button>
            <button type="button" className="btn-primary" onClick={doEnd}>✔ {t('បាទ/ចាស រួចរាល់', 'Yes, finished')}</button>
          </div>
        </Modal>
      ) : null}
      {n === 2 || (n === 3 && again) ? (
        <Field icon="🏭" label={t('លេខកូដឃ្លាំង', 'Warehouse code')} required need={!!miss.wh} error={m.wh} id="wh">
          <Picker chips="wh" value={wh} options={whOpts} onChange={v => setWh(v)} bad={!!m.wh} placeholder={t('ជ្រើសឃ្លាំង', 'Choose the warehouse')} />
        </Field>
      ) : <p className="muted mt-0">🏭 {trip.wh}</p>}
      {n === 3 ? (
        <>
          <Field icon="📄" label={t('លេខ DN', 'DN number(s)')} required need={!!miss.dns} error={m.dns} id="dns">
            <div className="flex gap-2">
              <input className="in flex-1" inputMode="numeric" value={dnIn} onChange={e => setDnIn(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addDn(dnIn); } }} placeholder={t('វាយលេខ DN', 'Type the DN')} />
              <button type="button" className="btn" onClick={() => addDn(dnIn)}>➕</button>
              <button type="button" className="btn" onClick={() => setScan(true)}>📷</button>
            </div>
            {dnErr ? <div className="mt-2"><Alert tone="warn">⚠️ {dnErr}</Alert></div> : null}
            <div className="flex flex-wrap gap-2 mt-2">
              {dns.map(d => <button key={d} type="button" className="chip chip-on" onClick={() => setDns(dns.filter(x => x !== d))}>{d} ✕</button>)}
            </div>
            {/* Kim's W3 A: the customer from the Delivery Plan under the DNs. */}
            {Array.from(new Set(dns.map(d => (boot.plan.find(x => x.dn === d) || { custName: '' }).custName).filter(Boolean))).map(c => <div key={c} className="muted text-[13px] mt-1">🏢 {c} ({t('ពីផែនការ', 'from plan')})</div>)}
          </Field>
          {dns.filter(d => !inPlan.has(d)).map(d => {
            const c = custs[d];
            return (
              <Field key={d} icon="🏢" label={t('អតិថិជនរបស់ DN ', 'Customer of DN ') + d} required need={!!miss['cust_' + d]} error={m['cust_' + d]} id={'cust_' + d}>
                <div className="text-[12.5px] text-warn font-semibold mb-1">{t('មិនមានក្នុង Delivery Plan', 'Not in the Delivery Plan')}</div>
                <Picker value={c ? (c.custId ? c.custId + '-' : '') + c.custName : ''} options={custOpts} allowFree bad={!!m['cust_' + d]} placeholder={t('ជ្រើសអតិថិជន', 'Choose the customer')}
                  onChange={(v, o) => setCusts(cur => ({ ...cur, [d]: o ? { custId: o.sub || '', custName: o.label } : { custId: '', custName: v } }))} />
              </Field>
            );
          })}
          {scan ? <Scanner onCode={c => { addDn(c); setScan(false); }} onClose={() => setScan(false)} /> : null}
        </>
      ) : null}
      {n === 4 ? (<>
          {perDn ? (
            <Field icon="⚖️" label={t('ទំងន់ជាក់ស្តែង (kg) តាម DN', 'Actual weight (kg) of each DN')} required need={!!miss.kg} error={m.kg} id="kg">
              <div className="grid gap-2">
                {batchDns.map(d => (
                  <div key={d} className="flex items-center gap-2"><b className="text-[14px] w-[112px] shrink-0">{d}</b>
                    <input className={'in flex-1 min-w-0 ' + (m.kg && !(Number(dnKgs[d]) > 0) ? '!border-bad' : '')} inputMode="decimal" value={dnKgs[d] || ''} onChange={e => setDnKgs(c => ({ ...c, [d]: e.target.value.replace(/[^0-9.]/g, '') }))} />
                    <CalcButton value={dnKgs[d] || ''} onChange={v => setDnKgs(c => ({ ...c, [d]: v }))} title={'DN ' + d + ' (kg)'} /></div>
                ))}
                <div className="muted text-[13.5px]">{t('សរុប', 'Total')}: <b>{dnTotal.toLocaleString('en-US')} kg</b></div>
              </div>
            </Field>
          ) : (
          <Field icon="⚖️" label={t('ទំងន់សរុបជាក់ស្តែង (kg)', 'Total actual weight (kg)')} required need={!!miss.kg} error={m.kg} id="kg">
            <div className="flex gap-2"><input className={'in flex-1 min-w-0 ' + (m.kg ? '!border-bad' : '')} inputMode="decimal" value={kgIn} onChange={e => setKgIn(e.target.value.replace(/[^0-9.]/g, ''))} />
              <CalcButton value={kgIn} onChange={setKgIn} title={t('ទំងន់សរុបជាក់ស្តែង (kg)', 'Total actual weight (kg)')} /></div>
          </Field>
          )}
          <Field icon="📷" label={t('រូបថតទំនិញ', 'Goods photos')} id="photos">
            <MultiPhoto value={photos} onChange={setPhotos} max={25} />
          </Field>
        <Field icon="🪢" label={t('ប្រើ Websling?', 'Websling used?')} required need={!!miss.websling} error={m.websling} id="websling">
          <Segmented value={websling} onChange={setWebsling} options={[{ v: 'yes', km: 'ប្រើ', en: 'Yes' }, { v: 'no', km: 'មិនប្រើ', en: 'No' }, { v: 'some', km: 'ប្រើខ្លះ អត់ខ្លះ', en: 'Some yes, some no' }]} />
        </Field>
      </>) : null}
      {st.error ? <Alert tone="bad">{st.error}</Alert> : null}
      <button type="button" className="btn-primary w-full mt-2" disabled={st.saving} onClick={submit}>{st.saving ? '…' : '💾 ' + t('កត់ត្រា', 'Record') + ' · ' + t(...STEP_NAMES[n])}</button>
    </Section>
  );
}

/** Driver link page (no sign-in): the signed trip link, the DN legs' names and a refresh after each save. */
export type DrvLink = { t: string; k: string; legs: Record<string, Label>; reload: () => void; patch?: (f: (x: TripSummary) => TripSummary) => void; settle?: () => void };
/**
 * Driver steps 6–9 per stop (Kim, 23 Nov 2026): DNs to the same customer at the same step are recorded once together.
 * D2 B: map + route before arrival; D3 B: one arrival photo for the stop; D4 A: one Delivered form, untick a DN that is not delivered.
 */
export function DriverSteps(p: { trip: TripSummary; truckType: string; dn?: string; link?: DrvLink; sites?: Record<string, string>; rateAll?: Record<string, string>; siteRatedAll?: string[] }) {
  const trip = p.trip;
  // After Delivered: the customer rating QR and the site rating stay on screen (the stop itself moves on).
  // Kept in the session (Kim, 24 Nov 2026): a reload or the trip closing never hides the survey before it is sent.
  const rateKey = 'drv_rate_' + trip.id;
  const [rate, setRateS] = useState<Record<string, string> | null>(() => { try { return JSON.parse(sessionStorage.getItem(rateKey) || 'null'); } catch (e) { return null; } });
  const [siteRated, setSiteRatedS] = useState(() => { try { return sessionStorage.getItem(rateKey + '_done') === '1'; } catch (e) { return false; } });
  const setRate = (o: Record<string, string> | null) => { setRateS(o); try { o ? sessionStorage.setItem(rateKey, JSON.stringify(o)) : sessionStorage.removeItem(rateKey); } catch (e) { /* private mode */ } };
  const setSiteRated = (v: boolean) => { setSiteRatedS(v); try { sessionStorage.setItem(rateKey + '_done', v ? '1' : ''); } catch (e) { /* private mode */ } };
  // The scanned DN stays chosen after each save and reload (Kim, 24 Nov 2026: no re-scan at the same customer).
  const curKey = 'drv_dn_' + trip.id;
  const [cur, setCurS] = useState(() => { if (p.dn) return p.dn; try { return sessionStorage.getItem(curKey) || ''; } catch (e) { return ''; } });
  const setCur = (d: string) => { setCurS(d); try { sessionStorage.setItem(curKey, d); } catch (e) { /* private mode */ } };
  const [scan, setScan] = useState(false);
  const [typed, setTyped] = useState('');
  const [scanErr, setScanErr] = useState('');
  useEffect(() => { if (p.dn) setCur(p.dn); }, [p.dn]);
  if (!trip.gateOut) return <Alert tone="info">⏳ {t('រង់ចាំឡានថ្លឹងចេញនៅជញ្ជីង មុនពេលចេញដឹក។', 'Waiting for Gate Out at the scale before delivery.')}</Alert>;
  const stops = groupStops(trip.dns.filter(d => d.leg !== 'canceled'), true);
  // Kim (24 Nov 2026): at each customer the driver scans a DN; only that customer's stop is shown, never the others.
  const sp = cur ? stops.find(x => x.dns.some(d => d.dn === cur)) : undefined;
  // Rating links from the link page: only this customer's DNs (never another customer's DN).
  const spRate: Record<string, string> = {};
  if (!rate && sp && p.rateAll) sp.dns.forEach(d => { if (p.rateAll![d.dn]) spRate[d.dn] = p.rateAll![d.dn]; });
  const shown = rate || spRate;
  const siteLeft = Object.keys(shown).filter(dn => rate || (p.siteRatedAll || []).indexOf(dn) < 0);
  const after = Object.keys(shown).length ? (
    <>
      <RateLinks tripId={trip.id} links={shown} open={!!rate} />
      {!siteRated && siteLeft.length ? <SiteRateForm dns={siteLeft} send={p.link ? (body: any) => api('drvSiteRate', Object.assign({ t: p.link!.t, k: p.link!.k }, body), { noAuth: true }) : siteRateSigned(trip.id)} onDone={() => setSiteRated(true)} /> : null}
    </>
  ) : null;
  const left = stops.filter(x => x.step && x !== sp).length;
  const pick = (raw: string) => {
    const d = cleanDn(raw);
    setScan(false); setTyped('');
    if (!d) return;
    if (!stops.some(x => x.dns.some(z => z.dn === d))) { beep(); setScanErr(t('DN ' + d + ' មិននៅលើឡាននេះទេ។', 'DN ' + d + ' is not on this truck.')); return; }
    setScanErr(''); setRate(null); setSiteRated(false); setCur(d);
  };
  const scanCard = (
    <div className="card">
      <b className="block text-[16px] mb-1">📷 {sp ? t('ស្កេន DN នៅអតិថិជនបន្ទាប់', 'Scan a DN at the next customer') : t('ស្កេន DN នៅអតិថិជននេះ', 'Scan a DN at this customer')}</b>
      <small className="muted block mb-2">{left ? t('នៅសល់ ' + left + ' កន្លែងទំលាក់', left + ' drop(s) left') : t('គ្មានកន្លែងទំលាក់ទៀតទេ', 'No more drops')}</small>
      {scanErr ? <div className="mb-2"><Alert tone="bad">⚠️ {scanErr}</Alert></div> : null}
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary flex-1" onClick={() => setScan(true)}>📷 {t('ស្កេន DN', 'Scan DN')}</button>
        <input className="in flex-1 min-w-0" inputMode="numeric" placeholder={t('ឬវាយលេខ DN', 'or type the DN')} value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') pick(typed); }} />
        {typed ? <button type="button" className="btn" onClick={() => pick(typed)}>OK</button> : null}
      </div>
      {scan ? <Scanner onCode={pick} onClose={() => setScan(false)} /> : null}
    </div>
  );
  // Kim (8 Dec 2026, option C): a red pulsing banner names the next drop; Go opens that stop.
  const nextStop = !trip.closed ? stops.find(x => x.step && x !== sp) : undefined;
  return <>
    {nextStop ? (
      <div className="nextdrop" role="alert">
        <span>🔔</span>
        <span className="min-w-0"><b>{t('កន្លែងទំលាក់បន្ទាប់៖ ', 'Next drop: ') + (nextStop.cust ? nextStop.cust.replace(/^\d+-/, '') : 'DN ' + nextStop.dns[0].dn)}</b>
          <small>{nextStop.dns.map(d => d.dn).join(', ')}{nextStop.kg ? ' · ' + fmtKg(nextStop.kg) : ''}</small></span>
        <button type="button" onClick={() => { setScanErr(''); setCur(nextStop.dns[0].dn); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>▶ {t('ទៅ', 'Go')}</button>
      </div>
    ) : null}
    {!trip.closed ? <GpsShare tripId={trip.id} link={p.link ? { t: p.link.t, k: p.link.k } : undefined} /> : null}
    {sp && !trip.closed ? <StopStep key={sp.key + sp.dns.map(d => d.dn + d.leg).join()} trip={trip} truckType={p.truckType} stop={sp} open link={p.link} onRate={o => { setRate(o); setSiteRated(false); }} site={sp.dns.map(d => (p.sites || {})[d.dn]).filter(Boolean)[0] || ''} /> : null}
    {after}
    {!trip.closed && (!sp || (!sp.step && left)) ? scanCard : null}
  </>;
}

function StopStep(p: { trip: TripSummary; truckType: string; stop: Stop; open: boolean; link?: DrvLink; site: string; onRate: (o: Record<string, string>) => void }) {
  const app = useContext(AppCtx);
  const legs = app ? app.boot.legs : p.link ? p.link.legs : {};
  const plan = app ? app.boot.plan : [];
  const sp = p.stop, dnsAll = sp.dns.map(d => d.dn);
  const n = sp.step;
  const [open, setOpen] = useState(p.open);
  const [photo, setPhoto] = useState('');
  const [signed, setSigned] = useState<string[]>([]);   // Kim (24 Nov 2026): several photos of the signed DN
  const [goods, setGoods] = useState<string[]>([]);     // and of the goods delivered
  const [result, setResult] = useState<'ok' | 'fail' | 'cancel'>('ok');
  const [reason, setReason] = useState('');
  const [receiver, setReceiver] = useState('');
  const [signature, setSignature] = useState('');
  const [part, setPart] = useState(false);
  const [tick, setTick] = useState<Record<string, boolean>>(() => Object.fromEntries(dnsAll.map(d => [d, true])));
  const [kgs, setKgs] = useState<Record<string, string>>(() => Object.fromEntries(sp.dns.map(d => {
    const pl = plan.find(x => x.dn === d.dn);
    return [d.dn, String(d.kg || d.loadKg || (pl && pl.kg) || '')];
  })));
  const [tried, setTried] = useState(false);
  const st = useStep(p.link ? { t: p.link.t, k: p.link.k } : undefined, p.link ? p.link.reload : undefined, p.link);
  const base = { tripId: p.trip.id, truckType: p.truckType };
  const name = sp.cust ? sp.cust.replace(/^\s*\d+\s*-\s*/, '') : 'DN ' + dnsAll[0];
  const label = stepName(n || 9) + ' · ' + name;
  const count = ' (' + dnsAll.length + ' DN)';
  const head = (
    <button type="button" className="w-full text-left bg-transparent border-0 p-0 cursor-pointer" onClick={() => setOpen(!open)}>
      <div className="flex items-start justify-between gap-2">
        <b className="text-[16px]">📍 {name}</b>
        <span className="grid justify-items-end gap-1">
          <span className="text-[12px] font-bold rounded-full px-2.5 py-1 whitespace-nowrap bg-oksoft text-ok">{n ? stepName(n) : L(legs[sp.dns[0].leg]) || sp.dns[0].leg}</span>
          <span className="muted text-[12.5px] whitespace-nowrap" data-stopkg>{dnsAll.length} DN{sp.kg ? ' · ' + fmtKg(sp.kg) : ''}</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-1.5">{dnsAll.map(d => <span key={d} className="text-[12.5px] font-bold rounded-md px-2 py-0.5 bg-soft text-brand">{d}</span>)}</div>
    </button>
  );
  if (!n || !open) return <div className="card" data-stop={dnsAll.join(',')}>{head}</div>;

  const picked = dnsAll.filter(d => tick[d]);
  const miss: Record<string, string> = {};
  if (n === 6 && !photo) miss.photo = t('សូមថតរូបភស្តុតាង', 'Take the proof photo');
  if (n === 9 && result === 'ok') {
    if (!picked.length) miss.dns = t('សូមធីក DN ដែលបានប្រគល់', 'Tick the DNs delivered');
    picked.forEach(d => { if (!(Number(kgs[d]) > 0)) miss.dns = t('សូមវាយទំងន់ (kg) របស់ DN ', 'Type the weight (kg) of DN ') + d; });
    if (!signed.length) miss.signed = t('សូមថតរូប DN ដែលអតិថិជនចុះហត្ថលេខា', 'Take the photo of the DN signed by the customer');
    if (!goods.length) miss.photo = t('សូមថតរូបទំនិញដែលបានប្រគល់', 'Take the photo of the goods delivered');
    if (!receiver.trim()) miss.receiver = t('សូមវាយឈ្មោះអ្នកទទួល', 'Type the receiver name');
    if (!signature) miss.signature = t('សូមឲ្យអ្នកទទួលចុះហត្ថលេខា', 'Ask the receiver to sign');
  }
  if (n === 9 && result !== 'ok') {
    if (reason.trim().length < 3) miss.reason = t('សូមសរសេរមូលហេតុ', 'Write the reason');
    if (!photo) miss.photo = t('សូមថតរូបភស្តុតាង', 'Take the proof photo');
  }
  const m = tried ? miss : {};
  async function submit() {
    setTried(true);
    if (Object.keys(miss).length) { scrollToMissing(); return; }
    const all = dnsAll.map(dn => ({ dn }));
    let r: any = null;
    if (n === 6) r = await st.save({ ...base, code: 8, dns: all, photo }, label, afterStop(8, dnsAll), p.trip);
    else if (n === 7) r = await st.save({ ...base, code: 12, dns: all }, label, afterStop(12, dnsAll), p.trip);
    else if (n === 8) r = await st.save({ ...base, code: 13, dns: all }, label, afterStop(13, dnsAll), p.trip);
    else if (result === 'ok') {
      // Instant (Kim, 24 Nov 2026 "still slow"): the stop shows Delivered at once; the rating links appear when the answer comes.
      const onRate = p.onRate;
      const rated = (a: any) => { if (a && a.rate && a.rate.length) { const o: Record<string, string> = {}; a.rate.forEach((x: { dn: string; k: string }) => { o[x.dn] = x.k; }); onRate(o); } };
      r = await st.save({ ...base, code: 9, dns: picked.map(dn => ({ dn, kg: Number(kgs[dn]), final: !part })), photos: signed.concat(goods), receiver: receiver.trim(), signature }, label, afterDeliver(picked), p.trip, rated);
      rated(r);
    } else r = await st.save({ ...base, code: result === 'fail' ? 11 : 10, dns: all, remark: reason.trim(), photo }, label);
    if (r) { setTried(false); setPhoto(''); setSigned([]); setGoods([]); setSignature(''); }
  }
  const saveText = n === 9 ? (result === 'ok' ? t('បានប្រគល់', 'Delivered') + ' (' + picked.length + ' DN)' : (result === 'fail' ? t('បរាជ័យ', 'Failed') : t('លុបចោល', 'Canceled')) + count) : t(...STEP_NAMES[n]) + count;
  return (
    <>
    <div className="card space-y-3" data-stop={dnsAll.join(',')}>
      {st.dialog}
      {head}
      {n === 6 ? (
        <>
          {p.site ? (
            <>
              <iframe title="map" className="w-full h-[200px] rounded-xl border-0" loading="lazy" src={'https://maps.google.com/maps?q=' + encodeURIComponent(p.site) + '&z=13&output=embed'} />
              <a className="btn w-full no-underline" href={'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(p.site)} target="_blank" rel="noopener">🧭 {t('បើកផ្លូវ', 'Directions')}</a>
            </>
          ) : null}
          <Field icon="📷" label={t('សូមថតរូបទីតាំងដែលបានមកដល់', 'Please take a photo of the place you arrived at')} required need={!!miss.photo} error={m.photo} id="photo"><PhotoInput value={photo} onChange={setPhoto} /></Field>
          {dnsAll.length > 1 ? <div className="text-[12.5px] rounded-lg px-2.5 py-1.5 bg-warnsoft text-warn">💡 {t('រូបថតមួយ ប្រើសម្រាប់ DN ទាំង ' + dnsAll.length, 'One photo for all ' + dnsAll.length + ' DNs')}</div> : null}
        </>
      ) : null}
      {n === 9 ? (
        <>
          <Segmented value={result} onChange={setResult} options={[{ v: 'ok', km: '✅ បានប្រគល់', en: '✅ Delivered' }, { v: 'fail', km: '⚠️ បរាជ័យ', en: '⚠️ Failed' }, { v: 'cancel', km: '🚫 លុបចោល', en: '🚫 Canceled' }]} />
          {result === 'ok' ? (
            <>
              <Field icon="📄" label={t('DN ដែលបានប្រគល់ · ទំងន់ (kg)', 'DNs delivered · weight (kg)')} required need={!!miss.dns} error={m.dns} id="dnsok">
                <div className="grid gap-1.5">
                  {dnsAll.map(d => (
                    <div key={d} className="flex items-center gap-2">
                      <label className="flex items-center gap-2 flex-1"><input type="checkbox" className="w-5 h-5" checked={!!tick[d]} onChange={e => setTick({ ...tick, [d]: e.target.checked })} />
                      <b className="flex-1 text-[14px]">{d}</b></label>
                      <input className="in !w-[110px] text-right" inputMode="decimal" disabled={!tick[d]} value={kgs[d] || ''} onChange={e => setKgs({ ...kgs, [d]: e.target.value.replace(/[^0-9.]/g, '') })} aria-label={'kg ' + d} />
                      <CalcButton value={kgs[d] || ''} disabled={!tick[d]} onChange={v => setKgs(k => ({ ...k, [d]: v }))} title={'DN ' + d + ' · kg'} />
                    </div>
                  ))}
                  {dnsAll.length > 1 ? <span className="muted text-[12px]">{t('ដោះធីក DN ដែលមិនបានប្រគល់ (កត់ត្រាវាដាច់ដោយឡែកបន្ទាប់)', 'Untick a DN not delivered (record it on its own after)')}</span> : null}
                </div>
              </Field>
              <Field icon="✍️" label={t('រូបថត DN ដែលអតិថិជនចុះហត្ថលេខា', 'DN signed by customer')} required need={!!miss.signed} error={m.signed} id="signed"><MultiPhoto value={signed} onChange={setSigned} /></Field>
              <Field icon="📦" label={t('រូបថតទំនិញដែលបានប្រគល់', 'Goods delivered photo')} required need={!!miss.photo} error={m.photo} id="photo"><MultiPhoto value={goods} onChange={setGoods} /></Field>
              <label className="flex items-center gap-2 text-[14px]"><input type="checkbox" className="w-5 h-5" checked={part} onChange={e => setPart(e.target.checked)} />{t('ប្រគល់តែមួយផ្នែក (នៅសល់ដឹកជើងក្រោយ)', 'Only part delivered (rest comes on another trip)')}</label>
              <Field icon="🙋" label={t('ឈ្មោះអ្នកទទួល', 'Receiver name')} required need={!!miss.receiver} error={m.receiver} id="rcv">
                <input className={'in ' + (m.receiver ? '!border-bad' : '')} value={receiver} onChange={e => setReceiver(e.target.value)} />
              </Field>
              <Field icon="✍️" label={t('ហត្ថលេខាអ្នកទទួល', 'Receiver signature')} required need={!!miss.signature} error={m.signature} id="sig"><SignaturePad value={signature} onChange={setSignature} label={false} /></Field>
            </>
          ) : (
            <>
              <Field icon="📝" label={t('មូលហេតុ', 'Reason')} required need={!!miss.reason} error={m.reason} id="reason">
                <textarea className={'in ' + (m.reason ? '!border-bad' : '')} rows={2} value={reason} onChange={e => setReason(e.target.value)} />
              </Field>
              <Field icon="📷" label={t('រូបថតភស្តុតាង', 'Proof photo')} required need={!!miss.photo} error={m.photo} id="photo"><PhotoInput value={photo} onChange={setPhoto} /></Field>
            </>
          )}
        </>
      ) : null}
      {st.error ? <Alert tone="bad">{st.error}</Alert> : null}
      <button type="button" className={'btn-primary w-full ' + (n === 7 || n === 8 ? '!py-4 !text-[17px]' : '')} disabled={st.saving} onClick={submit}>{st.saving ? '…' : '💾 ' + saveText}</button>
    </div>
    </>
  );
}
