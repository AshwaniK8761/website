// Part C-3: admin desk for expert withdrawal requests. The admin sends the bank transfer outside the
// site, then marks the request paid with the bank reference (UTR), or rejects it (the amount goes back
// to the expert's wallet). Everything is decided on the server (POST /api/admin/withdrawals/:id).
import { useCallback, useEffect, useState } from 'react';

type Withdrawal = {
  id: string;
  expert_email: string;
  amount: number;
  status: 'requested' | 'paid' | 'rejected';
  payout_reference?: string | null;
  admin_note?: string | null;
  created_at: string;
  decided_at?: string | null;
};

const money = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const when = (iso?: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

export function AdminWithdrawalsDesk({ isLight }: { isLight: boolean }) {
  const [rows, setRows] = useState<Withdrawal[] | null>(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'requested' | 'all'>('requested');
  const [busy, setBusy] = useState<string | null>(null);
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    setError('');
    try {
      const r = await fetch(`/api/wallet/withdrawals${filter === 'requested' ? '?status=requested' : ''}`, { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.success) throw new Error(j?.error || `error ${r.status}`);
      setRows(j.requests || []);
    } catch (e: any) {
      setError(`Withdrawal requests could not be loaded (${e?.message || 'network error'}).`);
    }
  }, [filter]);

  useEffect(() => { load(); }, [load]);

  const decide = async (row: Withdrawal, action: 'paid' | 'rejected') => {
    const reference = (refs[row.id] || '').trim();
    if (action === 'paid' && reference.length < 3) { setMessage('Enter the bank transfer reference (UTR) first.'); return; }
    if (action === 'rejected' && !window.confirm(`Reject this request and return ${money(row.amount)} to ${row.expert_email}'s wallet?`)) return;
    setBusy(row.id);
    setMessage('');
    try {
      const r = await fetch(`/api/admin/withdrawals/${encodeURIComponent(row.id)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reference })
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j?.success) throw new Error(j?.error || `error ${r.status}`);
      setMessage(action === 'paid' ? `Marked as paid (${reference}).` : `Rejected; ${money(row.amount)} returned to the expert's wallet.`);
      await load();
    } catch (e: any) {
      setMessage(`Not changed: ${e?.message || 'network error'}`);
    } finally {
      setBusy(null);
    }
  };

  const card = isLight ? 'bg-white border-slate-200 text-slate-900' : 'bg-slate-900/60 border-slate-700 text-slate-100';
  const muted = isLight ? 'text-slate-600' : 'text-slate-400';

  return (
    <section aria-labelledby="wd-title" className={`rounded-2xl border p-4 sm:p-6 ${card}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="wd-title" className="text-lg font-bold">Expert withdrawals</h2>
        <div className="flex gap-2">
          <label className={`text-xs ${muted}`}>
            Show{' '}
            <select value={filter} onChange={(e) => setFilter(e.target.value as 'requested' | 'all')}
              className={`ml-1 min-h-[44px] rounded-md border px-2 text-sm ${isLight ? 'bg-white border-slate-300' : 'bg-slate-800 border-slate-600'}`}>
              <option value="requested">Open requests</option>
              <option value="all">All (last 100)</option>
            </select>
          </label>
          <button type="button" onClick={load} className="min-h-[44px] rounded-md border px-3 text-sm font-semibold">Refresh</button>
        </div>
      </div>
      <p className={`mt-2 text-sm ${muted}`}>
        Send the bank transfer yourself, then mark the request paid with its reference. Rejecting returns the amount to the expert's wallet.
      </p>
      {message && <p role="status" className="mt-3 text-sm font-semibold">{message}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600">
          {error} <button type="button" onClick={load} className="underline min-h-[44px]">Retry</button>
        </p>
      )}
      {rows === null && !error && <p className={`mt-4 text-sm ${muted}`}>Loading…</p>}
      {rows && rows.length === 0 && <p className={`mt-4 text-sm ${muted}`}>No {filter === 'requested' ? 'open ' : ''}withdrawal requests.</p>}
      {rows && rows.length > 0 && (
        <ul className="mt-4 space-y-3">
          {rows.map((row) => (
            <li key={row.id} className={`rounded-xl border p-3 ${isLight ? 'border-slate-200' : 'border-slate-700'}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-bold">{money(row.amount)}</span>
                <span className="text-sm break-all">{row.expert_email}</span>
                <span className={`text-xs font-semibold uppercase ${row.status === 'requested' ? 'text-amber-600' : row.status === 'paid' ? 'text-emerald-600' : 'text-red-600'}`}>{row.status}</span>
              </div>
              <p className={`mt-1 text-xs ${muted}`}>
                Requested {when(row.created_at)}
                {row.decided_at ? ` · decided ${when(row.decided_at)}` : ''}
                {row.payout_reference ? ` · ref ${row.payout_reference}` : ''}
              </p>
              {row.status === 'requested' && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`ref-${row.id}`}>Bank transfer reference for {row.expert_email}</label>
                  <input id={`ref-${row.id}`} value={refs[row.id] || ''} maxLength={120} placeholder="Bank reference (UTR)"
                    onChange={(e) => setRefs((p) => ({ ...p, [row.id]: e.target.value }))}
                    className={`min-h-[44px] flex-1 min-w-[10rem] rounded-md border px-2 text-sm ${isLight ? 'bg-white border-slate-300' : 'bg-slate-800 border-slate-600'}`} />
                  <button type="button" disabled={busy === row.id} onClick={() => decide(row, 'paid')}
                    className="min-h-[44px] rounded-md bg-emerald-700 px-3 text-sm font-semibold text-white disabled:opacity-50">Mark paid</button>
                  <button type="button" disabled={busy === row.id} onClick={() => decide(row, 'rejected')}
                    className="min-h-[44px] rounded-md border border-red-600 px-3 text-sm font-semibold text-red-600 disabled:opacity-50">Reject</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
