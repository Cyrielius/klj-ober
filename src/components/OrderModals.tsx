import { useState } from 'react';
import { Modal } from './Modal';
import { Minus, Plus, Trash2, Loader2 } from 'lucide-react';
import type { Order, OrderItem, Product } from '../lib/types';
import { fmtEUR, vakjesFor, itemFromProduct } from '../lib/utils';

interface EditProps {
  order: Order;
  products: Product[];
  vakjeValue: number;
  onClose: () => void;
  onSave: (items: OrderItem[], note?: string) => Promise<void>;
  onCancel?: (order: Order) => void;
}

export function EditOrderModal({ order, products, vakjeValue, onClose, onSave, onCancel }: EditProps) {
  const [items, setItems] = useState<OrderItem[]>(order.items.map((i) => ({ ...i })));
  const [note, setNote] = useState(order.note || '');
  const [busy, setBusy] = useState(false);

  const total = items.reduce((s, i) => s + i.price * i.qty, 0);
  const vakjes = items.reduce((s, i) => s + vakjesFor(i.price, vakjeValue, i.vakjes_override) * i.qty, 0);

  function addProduct(p: Product) {
    setItems((arr) => {
      const idx = arr.findIndex((a) => a.product_id === p.id && !a.from_box);
      if (idx >= 0) return arr.map((a, i) => i === idx ? { ...a, qty: a.qty + 1 } : a);
      return [...arr, itemFromProduct(p)];
    });
  }
  function changeQty(index: number, delta: number) {
    setItems((arr) => arr.map((a, i) => i === index ? { ...a, qty: Math.max(0, a.qty + delta) } : a).filter((a) => a.qty > 0));
  }
  function setNoteLine(index: number, n: string) {
    setItems((arr) => arr.map((a, i) => i === index ? { ...a, note: n } : a));
  }

  async function save() {
    if (items.length === 0) return;
    setBusy(true);
    try { await onSave(items, note.trim() || undefined); } finally { setBusy(false); }
  }

  return (
    <Modal open onClose={onClose} title={`Bestelling #${order.num} aanpassen${order.station === 'food' ? ' (eten)' : ''}`} size="lg">
      <div className="flex flex-col gap-3">
        <div>
          <p className="label mb-1.5">Producten</p>
          <div className="flex flex-col gap-1.5">
            {items.map((l, idx) => (
              <div key={`${l.product_id}-${idx}`} className="flex flex-col gap-2 text-sm bg-wash p-2">
                <span className="text-ink">
                  {l.name}{l.from_box ? ` (${l.from_box})` : ''} — {fmtEUR(l.price)}
                </span>
                <div className="flex items-center gap-2">
                  <input className="input py-1 px-2 text-xs flex-1 min-w-0" placeholder="opmerking" value={l.note || ''} onChange={(e) => setNoteLine(idx, e.target.value)} />
                  <button onClick={() => changeQty(idx, -1)} className="btn-ghost p-1" aria-label="Aantal verlagen"><Minus size={14} /></button>
                  <span className="font-mono w-5 text-center text-xs">{l.qty}</span>
                  <button onClick={() => changeQty(idx, 1)} className="btn-ghost p-1" aria-label="Aantal verhogen"><Plus size={14} /></button>
                  <button onClick={() => changeQty(idx, -l.qty)} className="btn-danger p-1" aria-label="Regel verwijderen"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
          {items.length === 0 && <p className="text-danger-dark text-xs mt-1">Voeg minstens één product toe of annuleer de bestelling.</p>}
        </div>
        <div>
          <p className="label mb-1.5">Product toevoegen</p>
          <div className="flex flex-wrap gap-1.5">
            {products.filter((p) => (p.availability === 'available' || (!p.availability && p.available)) && (p.station ?? 'drink') === (order.station ?? 'drink')).map((p) => (
              <button key={p.id} onClick={() => addProduct(p)} className="btn-ghost px-2.5 py-1.5 text-xs">{p.name}</button>
            ))}
          </div>
        </div>
        <input className="input text-sm" placeholder="Algemene opmerking" value={note} onChange={(e) => setNote(e.target.value)} />
        <div className="flex items-center justify-between gap-2">
          {onCancel && order.status === 'pending' ? (
            <button onClick={() => onCancel(order)} className="btn-warn px-3 py-2 text-xs">Annuleren</button>
          ) : <span />}
          <div className="flex items-center gap-3">
            <span className="text-ink text-xs">Totaal: <b className="text-ink">{fmtEUR(total)}</b> · {vakjes} vakjes</span>
            <button onClick={save} className="btn-primary px-4 py-2 text-sm" disabled={busy || items.length === 0}>{busy ? <Loader2 className="animate-spin" size={16} /> : 'Opslaan'}</button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

interface CancelProps {
  order: Order;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

export function CancelModal({ order, onClose, onConfirm }: CancelProps) {
  const [reason, setReason] = useState('Verkeerd besteld');
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const reasons = ['Verkeerd besteld', 'Klant geannuleerd', 'Dubbele bestelling', 'Andere reden'];
  const required = String(order.num);
  const canConfirm = confirmText.trim() === required && !busy;
  return (
    <Modal open onClose={onClose} title={`Bestelling #${order.num} annuleren`}>
      <div className="flex flex-col gap-3">
        <div className="bg-red-500/10 border border-red-500/30 rounded-md p-2.5 text-xs text-danger-dark">
          Deze bestelling blijft zichtbaar in de geschiedenis maar kan niet ongedaan gemaakt worden.
        </div>
        <div>
          <p className="text-ink text-xs mb-1.5">Waarom wordt deze bestelling geannuleerd?</p>
          <div className="flex flex-col gap-1.5">
            {reasons.map((r) => (
              <button key={r} onClick={() => setReason(r)} className={`px-3 py-2 rounded-md text-left text-sm transition ${reason === r ? 'bg-amber-600 text-ink font-semibold' : 'bg-wash hover:bg-wash'}`}>{r}</button>
            ))}
          </div>
        </div>
        <div>
          <p className="text-ink text-xs mb-1">Typ het bestelnummer <b className="text-ink">#{order.num}</b> om te bevestigen:</p>
          <input className="input font-mono text-center text-base" placeholder={required} value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoFocus />
        </div>
        <div className="flex gap-2">
          <button onClick={onClose} className="btn-ghost px-3 py-2.5 flex-1 text-sm">Terug</button>
          <button
            onClick={async () => { if (!canConfirm) return; setBusy(true); try { await onConfirm(reason); } finally { setBusy(false); } }}
            className={`px-3 py-2.5 flex-1 rounded-md font-semibold text-sm transition ${canConfirm ? 'bg-red-600 hover:bg-red-500 text-ink' : 'bg-wash text-ink cursor-not-allowed'}`}
            disabled={!canConfirm}
          >
            {busy ? 'Annuleren...' : 'Bevestig annulering'}
          </button>
        </div>
      </div>
    </Modal>
  );
}

interface DetailsProps {
  order: Order;
  vakjeValue: number;
  onClose: () => void;
}

export function DetailsModal({ order, vakjeValue, onClose }: DetailsProps) {
  return (
    <Modal open onClose={onClose} title={`Bestelling #${order.num}`} size="md">
      <div className="flex flex-col gap-1.5 text-sm">
        <div className="flex justify-between"><span className="text-ink">Tafel</span><span className="text-ink">{order.table_name}</span></div>
        <div className="flex justify-between"><span className="text-ink">Ober</span><span className="text-ink">{order.waiter}</span></div>
        <div className="flex justify-between"><span className="text-ink">Tijd</span><span className="text-ink">{new Date(order.created_at).toLocaleString('nl-BE')}</span></div>
        <div className="flex justify-between"><span className="text-ink">Status</span><span className="text-ink">{order.status}</span></div>
        {order.cancel_reason && <div className="flex justify-between"><span className="text-ink">Reden annulering</span><span className="text-ink">{order.cancel_reason}</span></div>}
        <div className="border-t border-wash my-1.5" />
        {order.items.map((it, i) => (
          <div key={i} className="flex justify-between">
            <span className="text-ink">{it.qty}× {it.name} {it.note && <span className="text-ink italic">— {it.note}</span>}</span>
            <span className="text-ink">{fmtEUR(it.price * it.qty)}</span>
          </div>
        ))}
        <div className="border-t border-wash my-1.5" />
        <div className="flex justify-between font-bold"><span className="text-ink">Totaal</span><span className="text-ink">{fmtEUR(order.total)}</span></div>
        <div className="flex justify-between"><span className="text-ink">Vakjes</span><span className="text-ink">{order.vakjes}</span></div>
      </div>
    </Modal>
  );
}
