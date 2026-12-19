import { useEffect, useMemo, useState } from 'react';
import { api, newRef } from '../api';
import { errText, t, useLang, ymdNow } from '../i18n';
import { Alert, Segmented, Spinner, toast } from '../components/ui';

type Cust = { id: string; en: string; kh: string; dist: string; prov: string; se: string };
type Truck = { emp: string; driver: string; phone: string; truck: string; co: string };
type Row = { id: string; plan: string; actual: string; days: number; pf: string; cid: string; en: string; kh: string; dist: string; se: string; dn: string; kg: number; truck: string; driver: string; by3: string; co: string; time: string };
type Info = { today: string; customers: Cust[]; trucks: Truck[]; rows: Row[]; passDays: number };

const dayDiff = (a: string, b: string) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
const kg = (n: number) => Math.round(n).toLocaleString('en-US');
const Chip = ({ pf, days }: { pf: string; days: number }) => (
  <span className={'px-2 py-0.5 rounded-full text-[12px] font-bold ' + (pf === 'Pass' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800')}>{pf === 'Pass' ? '✔ Pass' : '✖ Fail'} · {days}d</span>
);

/** KPC branch delivery record (admin test): Today · Add · Report. */
export function KpcPage() {
  useLang();
  const [tab, setTab] = useState<'today' | 'add' | 'report'>('today');
  const [day, setDay] = useState(ymdNow());
  const [info, setInfo] = useState<Info | null>(null);
  const [err, setErr] = useState('');
  const load = (d = day) => api('kpcInfo', { date: d }).then((r: any) => setInfo(r)).catch((e: any) => setErr(errText(e)));
  useEffect(() => { load(day); }, [day]);
  if (err) return <main className="max-w-2xl mx-auto p-3"><Alert tone="bad">{err}</Alert></main>;
  if (!info) return <main className="max-w-2xl mx-auto p-3"><Spinner /></main>;
  return (
    <main className="max-w-2xl mx-auto p-3 sm:p-4">
      <section className="card !p-2.5">
        <h1 className="text-[16px] font-bold m-0 mb-2">🚛 KPC {t('ដឹកជញ្ជូន (សាកល្បង Admin)', 'Delivery (admin test)')}</h1>
        <Segmented value={tab} onChange={setTab} options={[{ v: 'today', km: 'ថ្ងៃនេះ', en: 'Today' }, { v: 'add', km: '＋ បន្ថែម', en: '＋ Add' }, { v: 'report', km: 'របាយការណ៍', en: 'Report' }]} />
      </section>
      {tab === 'today' ? <Today info={info} day={day} setDay={setDay} reload={() => load(day)} /> : null}
      {tab === 'add' ? <Add info={info} onSaved={() => { load(day); setTab('today'); }} /> : null}
      {tab === 'report' ? <Report /> : null}
    </main>
  );
}

function Today(p: { info: Info; day: string; setDay: (d: string) => void; reload: () => void }) {
  const rows = p.info.rows;
  const byTruck = useMemo(() => {
    const o: Record<string, Row[]> = {};
    rows.forEach(r => { (o[r.truck] = o[r.truck] || []).push(r); });
    return Object.keys(o).map(k => ({ truck: k, list: o[k] }));
  }, [rows]);
  const del = async (r: Row) => {
    if (!window.confirm(t('លុប ', 'Delete ') + r.dn + '?')) return;
    try { await api('kpcDelete', { id: r.id }); toast('✔'); p.reload(); } catch (e: any) { toast(errText(e)); }
  };
  return (
    <>
      <section className="card flex items-center gap-2">
        <input type="date" className="border border-line rounded-lg px-2 h-[38px]" value={p.day} onChange={e => e.target.value && p.setDay(e.target.value)} />
        <div className="flex-1 text-right text-[14px]"><b>{rows.length}</b> {t('ដឹក', 'deliveries')} · <b>{kg(rows.reduce((a, r) => a + r.kg, 0))}</b> kg</div>
      </section>
      {!rows.length ? <section className="card muted text-sm">{t('មិនទាន់មានកំណត់ត្រា', 'Nothing recorded for this day.')}</section> : byTruck.map(g => (
        <section className="card" key={g.truck}>
          <div className="flex justify-between"><b>🚚 {g.truck}</b><span className="muted text-[13px]">{g.list[0].driver} · {g.list[0].by3 === '3PL' ? '3PL ' + g.list[0].co : 'ISI'} · {kg(g.list.reduce((a, r) => a + r.kg, 0))} kg</span></div>
          {g.list.map(r => (
            <div key={r.id} className="py-2 border-t border-line mt-2 text-[14px]">
              <div className="flex justify-between gap-2"><b>{r.en || r.kh}</b><Chip pf={r.pf} days={r.days} /></div>
              <div className="muted text-[13px]">{r.kh} · {r.dist} · {r.se}</div>
              <div className="text-[13px]">DN {r.dn} · {kg(r.kg)} kg · {r.time} · {t('ផែន', 'plan')} {r.plan.slice(5)}</div>
              <button className="text-bad text-[13px] bg-transparent border-0 p-0 mt-1" onClick={() => del(r)}>🗑 {t('លុប', 'Delete')}</button>
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

function Add(p: { info: Info; onSaved: () => void }) {
  const today = p.info.today;
  const [by3, setBy3] = useState<'ISI' | '3PL'>('ISI');
  const [truck, setTruck] = useState(p.info.trucks[0]?.truck || '');
  const [driver, setDriver] = useState(p.info.trucks[0]?.driver || '');
  const [phone, setPhone] = useState(p.info.trucks[0]?.phone || '');
  const [co, setCo] = useState('');
  const [q, setQ] = useState('');
  const [cust, setCust] = useState<Cust | null>(null);
  const [dn, setDn] = useState('');
  const [wt, setWt] = useState('');
  const [plan, setPlan] = useState(today);
  const [actual, setActual] = useState(today);
  const [time, setTime] = useState<'AM' | 'PM'>(new Date().getHours() < 12 ? 'AM' : 'PM');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [ref] = useState(newRef());
  const hits = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s || cust) return [];
    return p.info.customers.filter(c => (c.en + ' ' + c.kh + ' ' + c.id + ' ' + c.dist).toLowerCase().indexOf(s) >= 0).slice(0, 8);
  }, [q, cust, p.info.customers]);
  const days = plan && actual ? dayDiff(plan, actual) : 0;
  const ok = days <= p.info.passDays;
  const pickTruck = (v: string) => { setTruck(v); const x = p.info.trucks.find(y => y.truck === v); if (x) { setDriver(x.driver); setPhone(x.phone); } };
  const save = async () => {
    setMsg('');
    if (!cust) return setMsg(t('សូមជ្រើសអតិថិជន', 'Choose a customer.'));
    setBusy(true);
    try {
      const r: any = await api('kpcSave', { ref, cid: cust.id, dn, kg: wt, plan, actual, time, transport: by3, co, truck, driver, phone });
      toast('✔ ' + r.id + ' · ' + r.pf);
      p.onSaved();
    } catch (e: any) { setMsg(errText(e)); } finally { setBusy(false); }
  };
  const inp = 'w-full border border-line rounded-lg px-2.5 h-[40px] text-[15px] bg-white';
  const lab = 'text-[13px] muted mt-2.5 mb-1 block';
  return (
    <section className="card">
      <Segmented value={by3} onChange={setBy3} options={[{ v: 'ISI', km: 'ឡាន ISI', en: 'ISI own truck' }, { v: '3PL', km: '3PL', en: '3PL' }]} />
      <label className={lab}>{t('ឡាន', 'Truck')}</label>
      {by3 === 'ISI' ? (
        <select className={inp} value={truck} onChange={e => pickTruck(e.target.value)}>{p.info.trucks.map(x => <option key={x.truck} value={x.truck}>{x.truck} · {x.driver}</option>)}</select>
      ) : (
        <>
          <input className={inp} placeholder={t('ស្លាកលេខ', 'Plate')} value={truck} onChange={e => setTruck(e.target.value.toUpperCase())} />
          <input className={inp + ' mt-1.5'} placeholder={t('ក្រុមហ៊ុន 3PL', '3PL company')} value={co} onChange={e => setCo(e.target.value)} />
          <input className={inp + ' mt-1.5'} placeholder={t('អ្នកបើក', 'Driver')} value={driver} onChange={e => setDriver(e.target.value)} />
          <input className={inp + ' mt-1.5'} placeholder={t('ទូរស័ព្ទ', 'Phone')} inputMode="tel" value={phone} onChange={e => setPhone(e.target.value)} />
        </>
      )}
      <label className={lab}>{t('អតិថិជន', 'Customer')} *</label>
      {cust ? (
        <div className="border border-line rounded-lg p-2 text-[14px]"><b>{cust.en || cust.kh}</b><div className="muted text-[13px]">{cust.kh} · {cust.dist}, {cust.prov} · {cust.se}</div>
          <button className="text-[13px] bg-transparent border-0 p-0 text-accent" onClick={() => { setCust(null); setQ(''); }}>✎ {t('ប្តូរ', 'Change')}</button></div>
      ) : (
        <>
          <input className={inp} placeholder={t('ស្វែងរកឈ្មោះ / ID / ស្រុក', 'Search name / ID / district')} value={q} onChange={e => setQ(e.target.value)} />
          {hits.map(c => <div key={c.id} className="py-1.5 border-b border-line text-[14px] cursor-pointer" onClick={() => setCust(c)}><b>{c.en || c.kh}</b> <span className="muted text-[13px]">{c.dist} · {c.se}</span></div>)}
        </>
      )}
      <label className={lab}>DN *</label>
      <input className={inp} inputMode="numeric" value={dn} onChange={e => setDn(e.target.value.trim())} />
      <label className={lab}>{t('ទំងន់ (kg)', 'Weight (kg)')} *</label>
      <input className={inp} inputMode="decimal" value={wt} onChange={e => setWt(e.target.value)} />
      <div className="grid grid-cols-2 gap-2">
        <div><label className={lab}>{t('ថ្ងៃកំណត់', 'Plan date')}</label><input type="date" className={inp} value={plan} onChange={e => setPlan(e.target.value)} /></div>
        <div><label className={lab}>{t('ថ្ងៃដឹកជាក់ស្តែង', 'Delivered date')}</label><input type="date" className={inp} value={actual} onChange={e => setActual(e.target.value)} /></div>
      </div>
      <label className={lab}>{t('ពេល', 'Time')}</label>
      <Segmented value={time} onChange={setTime} options={[{ v: 'AM', km: 'ព្រឹក AM', en: 'AM' }, { v: 'PM', km: 'រសៀល PM', en: 'PM' }]} />
      <div className={'mt-3 p-2.5 rounded-lg text-[14px] ' + (days < 0 ? 'bg-red-50' : ok ? 'bg-green-50' : 'bg-red-50')}>
        {t('ចំនួនថ្ងៃ', 'Count Day')}: <b>{days}</b> → {days < 0 ? <b>{t('ថ្ងៃដឹកមុនថ្ងៃកំណត់!', 'Delivered before plan!')}</b> : <Chip pf={ok ? 'Pass' : 'Fail'} days={days} />}
      </div>
      {msg ? <div className="mt-2"><Alert tone="bad">{msg}</Alert></div> : null}
      <button className="btn w-full mt-3" disabled={busy} onClick={save}>{busy ? '…' : '💾 ' + t('រក្សាទុក', 'Save')}</button>
    </section>
  );
}

function Report() {
  const [month, setMonth] = useState(ymdNow().slice(0, 7));
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => { setD(null); api('kpcReport', { month }).then(setD).catch((e: any) => setErr(errText(e))); }, [month]);
  const csv = () => {
    const head = ['Date', 'Plan', 'Count Day', 'Pass/Fail', 'Customer ID', 'Customer', 'District', 'Sales Executive', 'DN', 'Kg', 'Truck', 'Driver', 'Transport', 'Time'];
    const q = (v: any) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const body = d.rows.map((r: Row) => [r.actual, r.plan, r.days, r.pf, r.cid, r.en || r.kh, r.dist, r.se, r.dn, r.kg, r.truck, r.driver, r.by3 === '3PL' ? '3PL ' + r.co : 'ISI', r.time].map(q).join(','));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + [head.map(q).join(',')].concat(body).join('\n')], { type: 'text/csv' }));
    a.download = 'KPC-delivery-' + month + '.csv'; a.click();
  };
  const tbl = (rows: { k: string; n: number; kg: number; pass: number }[], name: string) => (
    <table className="w-full text-[13.5px] border-collapse mb-3">
      <thead><tr className="text-left sticky top-0 bg-white"><th>{name}</th><th>#</th><th>kg</th><th>% Pass</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.k} className="border-t border-line"><td className="py-1">{r.k}</td><td>{r.n}</td><td>{kg(r.kg)}</td><td>{Math.round(r.pass / r.n * 100)}%</td></tr>)}</tbody>
    </table>
  );
  return (
    <>
      <section className="card flex items-center gap-2">
        <input type="month" className="border border-line rounded-lg px-2 h-[38px]" value={month} onChange={e => e.target.value && setMonth(e.target.value)} />
        <span className="flex-1" />
        {d ? <button className="btn" onClick={csv}>⬇ CSV</button> : null}
      </section>
      {err ? <Alert tone="bad">{err}</Alert> : !d ? <Spinner /> : (
        <>
          <section className="card text-[14px]"><b>{d.n}</b> {t('ដឹក', 'deliveries')} · <b>{kg(d.kg)}</b> kg · <b>{d.n ? Math.round(d.pass / d.n * 100) : 0}%</b> Pass</section>
          <section className="card">{tbl(d.byDistrict, t('ស្រុក', 'District'))}{tbl(d.byTruck, t('ឡាន', 'Truck'))}</section>
          {d.late.length ? <section className="card"><h2 className="text-[15px] font-bold mt-0 mb-2">✖ {t('យឺត (Fail)', 'Late (Fail)')}</h2>
            {d.late.map((r: Row) => <div key={r.id} className="py-1.5 border-t border-line text-[13.5px]"><b>{r.en || r.kh}</b> · DN {r.dn} · {r.days}d · {r.actual.slice(5)}</div>)}</section> : null}
        </>
      )}
    </>
  );
}
