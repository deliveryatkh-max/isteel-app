import { useState } from 'react';
import { api } from '../api';
import { errText, t, useLang } from '../i18n';
import { Alert, Segmented, Spinner, toast } from '../components/ui';
import { Scanner } from '../components/Scanner';

const kg = (n: number) => Math.round(n).toLocaleString('en-US');

/** Gate In / Gate Out for branches without a weighbridge (admin test, Kim 19 Dec 2026): the truck QR gives the fixed empty weight. */
export function QrGatePage() {
  useLang();
  const [kind, setKind] = useState<'in' | 'out'>('in');
  const [scan, setScan] = useState(false);
  const [plate, setPlate] = useState('');
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<any>(null);

  const look = async (v: string) => {
    setErr(''); setDone(null); setD(null); setBusy(true);
    try { const r: any = await api('qrTruck', { plate: v }); setD(r); setPlate(r.plate); } catch (e: any) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const confirm = async () => {
    setErr(''); setBusy(true);
    try {
      const r: any = await api('qrGate', { kind, plate: d.plate });
      if (r.skipped) { setErr(r.warnings ? r.warnings.map((w: any) => w.en + ' || ' + w.kh).join('\n') : String(r.skipped)); return; }
      setDone(r); setD(null); toast('✔ ' + (r.tripId || ''));
    } catch (e: any) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const m = d && d.master;
  const trip = d && d.trip;
  const canIn = !!(m && m.empty);
  const canOut = !!(trip && trip.ready);
  const inp = 'w-full border border-line rounded-lg px-2.5 h-[40px] text-[15px] bg-white';
  return (
    <main className="max-w-2xl mx-auto p-3 sm:p-4">
      <section className="card !p-2.5">
        <h1 className="text-[16px] font-bold m-0 mb-2">📷 {t('Gate ដោយ QR (គ្មានជញ្ជីង · សាកល្បង Admin)', 'QR gate, no scale (admin test)')}</h1>
        <Segmented value={kind} onChange={v => { setKind(v); setD(null); setDone(null); setErr(''); }} options={[{ v: 'in', km: 'Gate In (ទម្ងន់ទី១)', en: 'Gate In (1st weight)' }, { v: 'out', km: 'Gate Out (ទម្ងន់ទី២)', en: 'Gate Out (2nd weight)' }]} />
      </section>
      <section className="card">
        <button className="btn w-full" onClick={() => setScan(true)}>📷 {t('ស្កេន QR ឡាន', 'Scan truck QR')}</button>
        <div className="flex gap-2 mt-2">
          <input className={inp} placeholder={t('ឬវាយស្លាកលេខ', 'or type the plate')} value={plate} onChange={e => setPlate(e.target.value.toUpperCase())} />
          <button className="btn" disabled={!plate || busy} onClick={() => look(plate)}>{t('រក', 'Find')}</button>
        </div>
      </section>
      {scan ? <Scanner onClose={() => setScan(false)} onCode={c => { setScan(false); look(c); }} /> : null}
      {busy ? <Spinner /> : null}
      {err ? <Alert tone="bad">{err}</Alert> : null}
      {done ? (
        <section className="card text-[15px]">
          <b>✔ {kind === 'in' ? 'Gate In' : 'Gate Out'}</b> · {done.tripId}
          {kind === 'in' ? <div>{t('ទម្ងន់ទី១ (ទទេ)', '1st weight (empty)')}: <b>{kg(done.empty)} kg</b></div> : <div>{kg(done.empty)} + {kg(done.goods)} = <b>{kg(done.gross)} kg</b> ({t('គណនា', 'calculated')})</div>}
        </section>
      ) : null}
      {d ? (
        <section className="card">
          <div className="text-[26px] font-bold">{d.plate}</div>
          <div className="muted text-[14px]">{m.company || (m.known ? '' : t('មិនមានក្នុង Truck master', 'Not in the Truck master'))}</div>
          <div className="mt-2 p-3 rounded-lg" style={{ background: kind === 'in' ? '#e8f4ec' : '#fff6e6' }}>
            {kind === 'in' ? (
              <>
                <div className="muted text-[13px]">{t('ទម្ងន់ទី១ (ទទេ)', '1st weight (empty)')}</div>
                <div className="text-[32px] font-bold">{m.empty ? kg(m.empty) + ' kg' : '–'}</div>
                <div className="text-[13px] font-bold" style={{ color: '#d97706' }}>{m.empty ? (m.src === 'scale' ? t('ថេរ ពីការថ្លឹងចុងក្រោយ', 'FIXED from the last scale weight') : t('ថេរ ពីវិញ្ញាបនបត្រ', 'FIXED from the inspection certificate')) : t('គ្មានទម្ងន់ទទេ: មិនអាច Gate In', 'No empty weight: cannot Gate In')}</div>
                {trip ? <div className="text-[13px] mt-1 text-bad">{t('មានជើងបើករួចហើយ', 'Trip already open')}: {trip.id}</div> : null}
              </>
            ) : !trip ? <b>{t('គ្មានជើងបើក: ធ្វើ Gate In មុន', 'No open trip: do Gate In first')}</b> : !trip.ready ? <b>{t('ឃ្លាំងមិនទាន់បញ្ចប់ End Loading', 'Warehouse has not finished End Loading')}</b> : (
              <>
                <div className="flex justify-between"><span>{t('ទទេ (១)', 'Empty (1st)')}</span><b>{kg(m.empty)} kg</b></div>
                <div className="flex justify-between"><span>{t('ទំនិញ (End Loading)', 'Goods (End Loading)')}</span><b>{kg(d.goods)} kg</b></div>
                <div className="flex justify-between text-[20px] mt-1"><span>{t('សរុប (២)', 'Gross (2nd)')}</span><b>{kg(d.gross)} kg</b></div>
                <div className="text-[13px] font-bold" style={{ color: '#d97706' }}>{t('គណនា មិនមែនថ្លឹង', 'CALCULATED, not weighed')}</div>
                <div className="text-[13px] mt-1">DN: {trip.dns.map((x: any) => x.dn).join(', ')}</div>
                {d.over ? <div className="text-[13px] font-bold text-bad mt-1">⚠ {t('លើសទម្ងន់', 'Over weight limit')}</div> : null}
              </>
            )}
          </div>
          <button className="btn w-full mt-3" disabled={busy || (kind === 'in' ? !canIn || !!trip : !canOut)} onClick={confirm}>{kind === 'in' ? '✔ Confirm Gate In' : '✔ Confirm Gate Out'}</button>
        </section>
      ) : null}
    </main>
  );
}
