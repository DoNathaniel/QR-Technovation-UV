import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import api from '../services/api';
import { toast } from '../App';
import { useAuth } from '../context/AuthContext';

type Destination = 'estudiante' | 'apoderado' | 'ambos';
type Preview = { students: number; eligibleStudents: number; recipients: number; skippedStudents: number; missingQR: number; fingerprint: string };
type Recipient = { email: string; status: string; error: string | null };
type Run = { ID: number; done: boolean; totalStudents: number; totalRecipients: number; sent: number; failed: number; skippedStudents: number; items: { ID: number; studentName: string; status: string; detail: string | null; recipients: Recipient[] }[] };

const statusLabel: Record<string, string> = {
  waiting: 'Preparando', pending: 'En cola', processing: 'Enviando', sent: 'Enviado', failed: 'Error', skipped: 'Omitido', skipped_unsubscribed: 'Omitido',
};

export default function BulkQrPanel({ studentIDs }: { studentIDs: number[] }) {
  const { currentSeasonId, currentSiteId } = useAuth();
  const [open, setOpen] = useState(false);
  const [destino, setDestino] = useState<Destination>('ambos');
  const [generateMissing, setGenerateMissing] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [checking, setChecking] = useState(false);
  const [starting, setStarting] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [requestID, setRequestID] = useState('');
  const [statusError, setStatusError] = useState(false);
  const idsKey = useMemo(() => studentIDs.join(','), [studentIDs]);
  const selectionKey = `${idsKey}|${destino}|${generateMissing}|${currentSeasonId}|${currentSiteId}`;
  const latestSelection = useRef(selectionKey);
  latestSelection.current = selectionKey;
  const scopeKey = `${currentSeasonId}|${currentSiteId}`;
  const latestScope = useRef(scopeKey);
  latestScope.current = scopeKey;

  useEffect(() => { setPreview(null); setRequestID(''); }, [idsKey, destino, generateMissing, currentSeasonId, currentSiteId]);

  const refresh = useCallback(async () => {
    if (!currentSeasonId || !currentSiteId) return;
    const requestedScope = `${currentSeasonId}|${currentSiteId}`;
    try {
      const response = await api.get<Run | null>('/bulk-qr/latest', { params: { seasonID: currentSeasonId } });
      if (latestScope.current !== requestedScope) return;
      setRun(response.data); setStatusError(false);
    } catch { if (latestScope.current === requestedScope) setStatusError(true); }
  }, [currentSeasonId, currentSiteId]);

  useEffect(() => {
    setRun(null);
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!run || run.done) return;
    const timer = window.setInterval(() => { void refresh(); }, 2000);
    return () => window.clearInterval(timer);
  }, [refresh, run?.ID, run?.done]);

  const payload = () => ({ studentIDs, seasonID: currentSeasonId, destino, generateMissing });

  const check = async () => {
    if (!studentIDs.length || !currentSeasonId) return;
    setChecking(true);
    const requestedSelection = selectionKey;
    try {
      const response = await api.post<Preview>('/bulk-qr/preview', payload());
      if (latestSelection.current !== requestedSelection) return;
      setPreview(response.data);
      setRequestID(crypto.randomUUID());
    } catch (error: any) { toast.error(error.response?.data?.message || 'No se pudo revisar la lista.'); }
    finally { setChecking(false); }
  };

  const start = async () => {
    if (!preview || !requestID || starting) return;
    setStarting(true);
    try {
      await api.post('/bulk-qr', { ...payload(), fingerprint: preview.fingerprint, requestID });
      setPreview(null); setRequestID('');
      await refresh();
      toast.success('Envío masivo iniciado. Puedes seguir su avance aquí.');
    } catch (error: any) {
      if (error.response?.status === 409) setPreview(null);
      toast.error(error.response?.data?.message || 'No se pudo iniciar el envío. Puedes reintentar.');
      await refresh();
    } finally { setStarting(false); }
  };

  return <>
    <button type="button" onClick={() => setOpen(true)} className="rounded-lg border border-blue-300 bg-blue-50 px-4 py-2 text-sm font-semibold text-blue-800 hover:bg-blue-100">Envío masivo de QR{run && !run.done ? ` · ${run.sent}/${run.totalRecipients}` : ''}</button>
    {open && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setOpen(false)}>
      <section className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-xl bg-white p-6 shadow-xl" onClick={event => event.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="bulk-qr-title">
        <div className="flex items-start justify-between gap-4"><div><h2 id="bulk-qr-title" className="text-xl font-semibold text-gray-900">Envío masivo de QR</h2><p className="mt-1 text-sm text-gray-600">Se usa la lista actual y sus filtros. Puedes cerrar esta ventana y volver para seguir el avance.</p></div><button type="button" onClick={() => setOpen(false)} className="text-2xl text-gray-500" aria-label="Cerrar">×</button></div>
        {statusError && <p role="alert" className="mt-3 rounded bg-amber-50 p-3 text-sm text-amber-900">No se pudo actualizar el avance. <button type="button" className="underline" onClick={() => void refresh()}>Volver a consultar</button></p>}
        {(!run || run.done) && <div className="mt-5 space-y-4 rounded-lg border p-4">
          <p className="text-sm font-medium">{studentIDs.length} estudiantes en la lista filtrada</p>
          <fieldset><legend className="mb-2 text-sm font-medium">Enviar a</legend><div className="flex flex-wrap gap-4">{([['estudiante', 'Solo estudiante'], ['apoderado', 'Solo apoderado'], ['ambos', 'Ambos']] as const).map(([value, label]) => <label key={value} className="flex items-center gap-2 text-sm"><input type="radio" name="bulk-destination" checked={destino === value} onChange={() => setDestino(value)} />{label}</label>)}</div></fieldset>
          <fieldset><legend className="mb-2 text-sm font-medium">Códigos QR</legend><div className="space-y-2 text-sm"><label className="flex items-center gap-2"><input type="radio" name="bulk-qr-mode" checked={!generateMissing} onChange={() => setGenerateMissing(false)} />Reenviar solo QR existentes</label><label className="flex items-center gap-2"><input type="radio" name="bulk-qr-mode" checked={generateMissing} onChange={() => setGenerateMissing(true)} />Enviar y generar los QR que falten</label></div></fieldset>
          <button type="button" onClick={() => void check()} disabled={checking || starting || !studentIDs.length || !currentSeasonId || !currentSiteId} className="rounded bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{checking ? 'Revisando…' : 'Revisar destinatarios'}</button>
          {preview && <div className="space-y-3 rounded-lg bg-blue-50 p-4" role="status"><p className="text-sm text-blue-950">Se enviarán <strong>{preview.recipients} correos</strong> para <strong>{preview.eligibleStudents} estudiantes</strong>. Se omitirán {preview.skippedStudents} estudiantes; {preview.missingQR} no tienen QR actualmente.</p><p className="text-xs text-blue-800">Las entregas se intentan con al menos un segundo de separación. Los resultados pueden incluir reintentos.</p><button type="button" onClick={() => void start()} disabled={starting || preview.recipients === 0} className="rounded bg-green-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{starting ? 'Iniciando…' : `Iniciar envío de ${preview.recipients} correos`}</button></div>}
        </div>}
        {run && <div className="mt-5 space-y-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{run.done ? 'Último envío' : 'Envío en curso'}</h3><span className="text-sm text-gray-600">{run.sent} enviados de {run.totalRecipients} · {run.failed} con error · {run.skippedStudents} estudiantes omitidas</span></div><div className="h-2 overflow-hidden rounded bg-gray-200"><div className="h-full bg-green-600" style={{ width: `${run.totalRecipients ? Math.round((run.sent + run.failed) * 100 / run.totalRecipients) : 0}%` }} /></div><div className="max-h-80 divide-y overflow-y-auto rounded-lg border" aria-live="polite">{run.items.map(item => <div key={item.ID} className="px-4 py-3 text-sm"><div className="font-medium text-gray-900">{item.studentName}</div>{item.detail && <p className="mt-1 text-amber-700">{item.detail}</p>}{item.recipients.map((recipient, index) => <div key={index} className="mt-1 flex flex-wrap justify-between gap-2 text-gray-600"><span>{recipient.email}</span><span className={recipient.status === 'sent' ? 'font-semibold text-green-700' : recipient.status === 'failed' ? 'font-semibold text-red-700' : 'text-gray-600'}>{statusLabel[recipient.status] || 'En espera'}{recipient.error && recipient.status === 'failed' ? ` · ${recipient.error}` : ''}</span></div>)}</div>)}</div></div>}
      </section>
    </div>}
  </>;
}
