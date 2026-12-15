import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { errText, fmtTime, t, useLang } from '../i18n';
import { useApp } from '../state';
import { Alert, Modal, Spinner, toast } from '../components/ui';
import type { TripSummary } from '../types';

/**
 * Waiting log (Kim, 8 Dec 2026): a truck that waits to load. The driver starts it from the QR on the loading-area wall
 * (/delivery/wait.html); the warehouse / logistics / driver can also start it here. It stops by itself at Start Loading.
 * After 30 minutes the banner turns red and pulses, and Logistics gets a Telegram.
 */
export const WAIT_ALERT_MIN = 30;

/** One soft color per reason Group (order of first appearance), shown behind each row (Kim, 15 Dec 2026). */
const GROUP_COLORS = ['#fde8e8', '#e8f1ff', '#e6f6ea', '#fff3d6', '#efe8fb', '#e1f5f6', '#fde9f3', '#eceff3'];
function groupBg(list: { g?: string }[], g?: string) {
  if (!g) return undefined;
  const groups = Array.from(new Set(list.map(r => r.g).filter(Boolean)));
  return GROUP_COLORS[groups.indexOf(g) % GROUP_COLORS.length];
}

/** Hold to record a voice note; gives back a data URL (kept small: a few minutes of speech). */
export function VoiceRecorder(p: { value: string; onChange: (v: string) => void }) {
  const [rec, setRec] = useState(false);
  const [sec, setSec] = useState(0);
  const mr = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const timer = useRef<any>(0);
  async function start() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      const m = new MediaRecorder(s);
      chunks.current = [];
      m.ondataavailable = e => { if (e.data && e.data.size) chunks.current.push(e.data); };
      m.onstop = () => {
        s.getTracks().forEach(x => x.stop());
        const blob = new Blob(chunks.current, { type: m.mimeType || 'audio/webm' });
        const r = new FileReader();
        r.onload = () => p.onChange(String(r.result));
        r.readAsDataURL(blob);
      };
      m.start(); mr.current = m; setRec(true); setSec(0);
      timer.current = setInterval(() => setSec(x => { if (x >= 120) { stop(); return x; } return x + 1; }), 1000);
    } catch { toast('⚠️ ' + t('មិនអាចប្រើមីក្រូហ្វូនបានទេ។ សូមអនុញ្ញាតមីក្រូហ្វូន។', 'The microphone cannot be used. Please allow it.')); }
  }
  function stop() { clearInterval(timer.current); setRec(false); try { mr.current && mr.current.state !== 'inactive' && mr.current.stop(); } catch { /* stopped */ } }
  useEffect(() => () => { clearInterval(timer.current); }, []);
  return (
    <div className="grid gap-2">
      <button type="button" className={'btn w-full ' + (rec ? '!bg-bad !border-bad !text-white' : '')} onClick={() => (rec ? stop() : start())}>
        {rec ? '⏹ ' + t('បញ្ឈប់ថត', 'Stop') + ' · ' + sec + 's' : '🎙 ' + t(p.value ? 'ថតម្តងទៀត' : 'ថតសំឡេង', p.value ? 'Record again' : 'Record voice note')}
      </button>
      {p.value ? <audio controls src={p.value} className="w-full" /> : null}
    </div>
  );
}

/** The red banner (or the "Truck is waiting" button) on the trip page. */
export function WaitBox(p: { trip: TripSummary }) {
  useLang();
  const { boot, ops, refreshOps } = useApp();
  const [open, setOpen] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick(x => x + 1), 20000); return () => clearInterval(i); }, []);
  const rk = boot.user.roleKey;
  // Drivers use the wall QR; the warehouse and the office tap here. Nothing extra for the driver screen (Kim: keep it simple).
  if (['admin', 'supervisor', 'logistics', 'warehouse'].indexOf(rk) < 0 || p.trip.closed || p.trip.gateOut) return null;
  const w = ops && ops.waits ? ops.waits[p.trip.id] || ops.waits['plate:' + p.trip.plate] : undefined;
  if (w) {
    const min = Math.max(0, Math.floor((Date.now() - w.started) / 60000));
    const late = min >= WAIT_ALERT_MIN;
    return (
      <div className={'card ' + (late ? 'waitred' : '')} style={{ borderColor: late ? '#e5231b' : undefined, borderWidth: 2 }}>
        <b className={late ? 'text-bad' : ''}>⏳ {t('កំពុងរង់ចាំ ', 'Waiting ')}{min} {t('នាទី', 'min')}{late ? ' · ' + t('លើស ៣០ នាទី', 'over 30 min') : ''}</b>
        <div className="text-[13px]">{w.reason}{w.remark ? ' · ' + w.remark : ''}</div>
        {w.voice ? <a className="text-[13px]" href={w.voice} target="_blank" rel="noreferrer">🎙 {t('សំឡេង', 'Voice note')}</a> : null}
        <div className="muted text-[12px]">{t('ចាប់ផ្តើម ', 'Started ')}{fmtTime(w.started)}{w.wh ? ' · ' + w.wh : ''} · {t('ឈប់ដោយខ្លួនឯងពេលចាប់ផ្តើមឡើងទំនិញ', 'stops by itself at Start Loading')}</div>
        <div className="grid grid-cols-2 gap-2 mt-2">
          <button type="button" className="btn" onClick={() => setOpen(true)}>✏️ {t('កែមូលហេតុ / ចំណាំ / សំឡេង', 'Edit reason / note / voice')}</button>
          <button type="button" className="btn" onClick={async () => { try { await api('waitEnd', { tripId: p.trip.id }); toast('✅ ' + t('បានបញ្ចប់', 'Stopped')); await refreshOps(); } catch (e: any) { toast('⚠️ ' + errText(e.message || String(e))); } }}>⏹ {t('បញ្ឈប់ការរង់ចាំ', 'Stop waiting')}</button>
        </div>
        {open ? <NoteForm trip={p.trip} w={w} onClose={() => setOpen(false)} onDone={async () => { setOpen(false); await refreshOps(); }} /> : null}
      </div>
    );
  }
  return (
    <>
      <button type="button" className="btn w-full !bg-bad !border-bad !text-white font-extrabold" onClick={() => setOpen(true)}>⏳ {t('ឡានកំពុងរង់ចាំ', 'Truck is waiting')}</button>
      {open ? <WaitForm trip={p.trip} onClose={() => setOpen(false)} onDone={async () => { setOpen(false); await refreshOps(); }} /> : null}
    </>
  );
}

/** One tap on the reason starts the wait. Remark and voice note are added afterwards, only if wanted. */
function WaitForm(p: { trip: TripSummary; onClose: () => void; onDone: () => void }) {
  const { boot } = useApp();
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  async function go(reason: string) {
    if (busy) return;
    setBusy(reason); setErr('');
    try { await api('waitStart', { tripId: p.trip.id, wh: p.trip.wh, reason }); toast('⏳ ' + t('បានចាប់ផ្តើមកត់ត្រារង់ចាំ', 'Waiting started')); p.onDone(); }
    catch (e: any) { setErr(/Unknown action/.test(String(e.message)) ? t('សូម paste Delivery.gs ឡើងវិញ ហើយ Deploy New version។', 'Re-paste Delivery.gs and deploy a New version.') : errText(e.message || String(e))); setBusy(''); }
  }
  return (
    <Modal title={'⏳ ' + t('ឡានកំពុងរង់ចាំ៖ ហេតុអ្វី?', 'Truck is waiting: why?')} onClose={p.onClose}>
      <p className="mt-0">{p.trip.plate}{p.trip.wh ? ' · ' + p.trip.wh : ''}</p>
      <div className="border-t border-line">
        {(boot.waitReasons || []).map(r => (
          <button key={r.k} type="button" className="w-full flex items-center gap-2.5 text-left border-0 border-b border-line py-1.5 px-1 cursor-pointer text-[14.5px] leading-tight disabled:opacity-60" style={{ background: groupBg(boot.waitReasons || [], r.g) }} disabled={!!busy} onClick={() => go(r.k)}>
            <span className="shrink-0 w-[74px] pr-2 border-r-2 border-line text-accent font-extrabold text-[12.5px] uppercase overflow-hidden text-ellipsis whitespace-nowrap">{r.k}</span>
            <span className="flex-1 min-w-0">{busy === r.k ? '…' : t(r.kh, r.en)}</span>
          </button>
        ))}
      </div>
      {err ? <div className="mt-2"><Alert tone="bad">{err}</Alert></div> : null}
    </Modal>
  );
}

/** Optional note and voice for a wait that is already running (saves over the same wait). */
function NoteForm(p: { trip: TripSummary; w: { reason: string; remark: string }; onClose: () => void; onDone: () => void }) {
  const { boot } = useApp();
  const [key, setKey] = useState(((boot.waitReasons || []).find(r => r.en === p.w.reason) || { k: '' }).k);   // the reason can be changed here too (Kim, 15 Dec 2026)
  const [remark, setRemark] = useState(p.w.remark || '');
  const [voice, setVoice] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function go() {
    setBusy(true); setErr('');
    try { await api('waitStart', { tripId: p.trip.id, wh: p.trip.wh, reason: key, remark: remark.trim(), voice }); toast('✅ ' + t('បានរក្សាទុក', 'Saved')); p.onDone(); }
    catch (e: any) { setErr(errText(e.message || String(e))); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={'✏️ ' + t('មូលហេតុ ចំណាំ សំឡេង', 'Reason, note, voice')} onClose={p.onClose}>
      <div className="border-t border-line mb-2">
        {(boot.waitReasons || []).map(r => (
          <button key={r.k} type="button" className={'w-full flex items-center gap-2.5 text-left border-0 border-b border-line py-1.5 px-1 cursor-pointer text-[14.5px] leading-tight ' + (r.k === key ? 'font-bold' : '')} style={{ background: groupBg(boot.waitReasons || [], r.g), outline: r.k === key ? '2px solid #1f6fc5' : undefined }} onClick={() => setKey(r.k)}>
            <span className="shrink-0 w-[74px] pr-2 border-r-2 border-line text-accent font-extrabold text-[12.5px] uppercase overflow-hidden text-ellipsis whitespace-nowrap">{r.k}</span>
            <span className="flex-1 min-w-0">{t(r.kh, r.en)}</span>{r.k === key ? <span>✓</span> : null}
          </button>
        ))}
      </div>
      <textarea className="in min-h-[64px] mb-2" placeholder={t('កំណត់ចំណាំ', 'Remark')} value={remark} onChange={e => setRemark(e.target.value)} />
      <VoiceRecorder value={voice} onChange={setVoice} />
      {err ? <div className="mt-2"><Alert tone="bad">{err}</Alert></div> : null}
      <div className="grid grid-cols-2 gap-2 mt-3">
        <button type="button" className="btn" onClick={p.onClose}>{t('ត្រលប់', 'Back')}</button>
        <button type="button" className="btn-primary" disabled={busy} onClick={go}>{busy ? '…' : t('រក្សាទុក', 'Save')}</button>
      </div>
    </Modal>
  );
}

/** Print page: one wall QR per loading area (More › Wall QR for waiting). */
export function WaitQrPage() {
  useLang();
  const { setBusy } = useApp();
  const [list, setList] = useState<{ wh: string; name: string; k: string }[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    setBusy(true);
    api<{ list: { wh: string; name: string; k: string }[] }>('waitQr').then(d => setList(d.list)).catch(e => setErr(/Unknown action/.test(String(e.message)) ? t('សូម paste Delivery.gs ឡើងវិញ ហើយ Deploy New version។', 'Re-paste Delivery.gs and deploy a New version.') : errText(e.message || String(e)))).finally(() => setBusy(false));
  }, []);
  const base = location.origin + location.pathname.replace(/[^/]*$/, '') + 'wait.html';
  const svgs = useMemo(() => {
    const o: Record<string, string> = {};
    (list || []).forEach(x => {
      if (!window.qrcode) return;
      const q = window.qrcode(0, 'M'); q.addData(base + '?w=' + encodeURIComponent(x.wh) + '&k=' + x.k); q.make();
      o[x.wh] = q.createSvgTag({ cellSize: 4, margin: 1, scalable: true });
    });
    return o;
  }, [list]);
  if (err) return <main className="max-w-3xl mx-auto p-4"><Alert tone="bad">{err}</Alert></main>;
  if (!list) return <Spinner />;
  return (
    <main className="max-w-3xl mx-auto p-4 grid gap-3">
      <Alert tone="info">{t('បោះពុម្ពរួចបិទនៅជញ្ជាំងកន្លែងឡើងទំនិញ។ អ្នកបើកបរស្កេន វាយលេខឡាន ជ្រើសមូលហេតុ ហើយរក្សាទុក។', 'Print and stick each QR on the loading-area wall. The driver scans it, types the truck number, picks the reason and saves.')}</Alert>
      <button type="button" className="btn no-print" onClick={() => window.print()}>🖨 {t('បោះពុម្ព', 'Print')}</button>
      <div className="grid grid-cols-2 gap-3">
        {list.map(x => (
          <div key={x.wh} className="card text-center" style={{ breakInside: 'avoid' }}>
            <b className="block text-[28px]">{x.wh}</b>
            {x.name ? <span className="muted text-[13px]">{x.name}</span> : null}
            <div className="mx-auto my-2" style={{ width: 170 }} dangerouslySetInnerHTML={{ __html: svgs[x.wh] || '' }} />
            <b className="block">{t('ឡានរង់ចាំយូរ? ស្កេនទីនេះ', 'Truck waiting long? Scan here')}</b>
          </div>
        ))}
      </div>
    </main>
  );
}
