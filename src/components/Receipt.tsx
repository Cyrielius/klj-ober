import type { Order, OrderItem } from '../lib/types';
import { fmtEUR, fmtDateTime, vakjesFor } from '../lib/utils';
import type { CSSProperties } from 'react';

interface Props {
  order: Order;
  vakjeValue: number;
  logoUrl?: string | null;
  width?: '58mm' | '80mm';
}

export function Receipt({ order, vakjeValue, logoUrl, width = '80mm' }: Props) {
  const is58 = width === '58mm';
  const maxW = is58 ? '58mm' : '80mm';
  const padX = is58 ? '3.5mm' : '5mm';
  const padY = is58 ? '3mm' : '4mm';
  const fs = is58 ? 10 : 12;
  const fsSmall = is58 ? 8 : 9.5;
  const fsTiny = is58 ? 7 : 8;
  const fsBig = is58 ? 18 : 24;
  const fsTotal = is58 ? 14 : 16;
  const fsHeader = is58 ? 11 : 13;
  const ink = '#111';
  const inkMid = '#555';
  const inkLight = '#666';
  const accent = '#0a7d4c';

  const wrap: CSSProperties = {
    width: maxW,
    padding: `${padY} ${padX}`,
    background: '#fff',
    color: ink,
    fontFamily: "'Inter', 'Helvetica Neue', Arial, sans-serif",
    fontSize: fs,
    lineHeight: 1.5,
    boxSizing: 'border-box',
    margin: '0 auto',
  };

  const divider: CSSProperties = {
    borderTop: `1px dashed ${inkLight}`,
    margin: `${is58 ? 5 : 7}px 0`,
  };

  const solidLine: CSSProperties = {
    borderTop: `2px solid ${ink}`,
    margin: `${is58 ? 4 : 6}px 0`,
  };

  const center: CSSProperties = { textAlign: 'center' as const };
  const flexBetween: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'center' };
  const flexBetweenEnd: CSSProperties = { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' };

  const dateStr = fmtDateTime(order.created_at);
  const totalVakjes = order.vakjes;

  return (
    <div id="receipt" style={wrap}>
      {/* Logo */}
      {logoUrl && (
        <div style={{ ...center, marginBottom: is58 ? 4 : 6 }}>
          <img
            src={logoUrl}
            alt="logo"
            style={{ maxWidth: is58 ? '38mm' : '52mm', maxHeight: is58 ? '18mm' : '22mm', objectFit: 'contain' }}
            onError={(e) => { e.currentTarget.style.display = 'none'; }}
          />
        </div>
      )}

      {/* Header */}
      <div style={{ ...center, marginBottom: 2 }}>
        <p style={{ fontSize: fsHeader, fontWeight: 800, letterSpacing: 0.5, color: accent, margin: 0, textTransform: 'uppercase' as const }}>
          KLJ STREEKBIER
        </p>
        <p style={{ fontSize: fsTiny, color: inkLight, margin: '1px 0 0', fontFamily: "'Courier New', monospace" }}>{dateStr}</p>
      </div>

      <div style={divider} />

      {/* Big order + table block */}
      <div style={{ ...flexBetweenEnd, marginBottom: is58 ? 3 : 5 }}>
        <div>
          <p style={{ fontSize: fsTiny, color: inkLight, margin: 0, textTransform: 'uppercase' as const, letterSpacing: 1, fontWeight: 700 }}>Order</p>
          <p style={{ fontSize: fsBig, fontWeight: 900, lineHeight: 1, color: ink, margin: '1px 0 0', fontFamily: "'Inter', sans-serif" }}>#{order.num}</p>
        </div>
        <div style={{ textAlign: 'right' }}>
          <p style={{ fontSize: fsTiny, color: inkLight, margin: 0, textTransform: 'uppercase' as const, letterSpacing: 1, fontWeight: 700 }}>Tafel</p>
          <p style={{ fontSize: fsBig, fontWeight: 900, lineHeight: 1, color: ink, margin: '1px 0 0' }}>{order.table_name}</p>
        </div>
      </div>

      {/* Waiter line */}
      <div style={{ ...flexBetween, fontSize: fsSmall, color: inkMid }}>
        <span style={{ fontWeight: 600 }}>Ober</span>
        <span style={{ fontWeight: 700, color: ink }}>{order.waiter}</span>
      </div>

      <div style={divider} />

      {/* Items header */}
      <div style={{ ...flexBetween, fontSize: fsTiny, fontWeight: 700, textTransform: 'uppercase' as const, letterSpacing: 0.5, color: inkMid, marginBottom: is58 ? 3 : 4 }}>
        <span>Product</span>
        <span>Bedrag</span>
      </div>

      {/* Items */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: is58 ? 4 : 6 }}>
        {order.items.map((it: OrderItem, i: number) => {
          const vk = vakjesFor(it.price, vakjeValue, it.vakjes_override) * it.qty;
          return (
            <div key={i} style={{ paddingBottom: is58 ? 3 : 5, borderBottom: i < order.items.length - 1 ? `1px dotted ${inkLight}` : 'none' }}>
              <div style={{ ...flexBetween }}>
                <span style={{ fontWeight: 700, fontSize: fs + 0.5 }}>
                  <span style={{ color: accent, fontWeight: 900 }}>{it.qty}&times;</span> {it.name}
                </span>
                <span style={{ fontWeight: 700, fontSize: fs + 0.5 }}>{fmtEUR(it.price * it.qty)}</span>
              </div>
              <div style={{ ...flexBetween, fontSize: fsSmall, color: inkMid, marginTop: 1 }}>
                <span>{vk} vakjes &middot; {fmtEUR(it.price)}/st</span>
              </div>
              {it.note && (
                <p style={{ fontSize: fsSmall, fontStyle: 'italic', color: '#b03000', margin: '2px 0 0', paddingLeft: 10 }}>
                  &rsaquo; {it.note}
                </p>
              )}
            </div>
          );
        })}
      </div>

      <div style={divider} />

      {/* Total */}
      <div style={{ ...flexBetween, alignItems: 'center', marginTop: is58 ? 2 : 3 }}>
        <span style={{ fontSize: fsTotal, fontWeight: 900, letterSpacing: 0.5, textTransform: 'uppercase' as const }}>Totaal</span>
        <span style={{ fontSize: fsTotal + 3, fontWeight: 900, color: accent }}>{fmtEUR(order.total)}</span>
      </div>

      {/* Vakjes summary */}
      <div style={{ ...flexBetween, fontSize: fsSmall, color: inkMid, marginTop: is58 ? 3 : 4 }}>
        <span>Totale vakjes</span>
        <span style={{ fontWeight: 700, color: ink, fontSize: fs }}>{totalVakjes}</span>
      </div>

      {order.note && (
        <>
          <div style={divider} />
          <p style={{ fontSize: fsSmall, fontStyle: 'italic', color: inkMid, margin: 0 }}>
            <span style={{ fontWeight: 700 }}>Opmerking:</span> {order.note}
          </p>
        </>
      )}

      {/* Footer */}
      <div style={{ ...center, marginTop: is58 ? 8 : 12 }}>
        <div style={{ width: '60%', borderTop: `1px solid ${inkLight}`, margin: '0 auto 6px' }} />
        <p style={{ fontSize: fs + 1, fontWeight: 800, color: ink, margin: 0 }}>Bedankt!</p>
        <p style={{ fontSize: fsTiny, color: inkLight, margin: '2px 0 0' }}></p>
      </div>

      {/* Spacer for thermal printer auto-cut */}
      <div style={{ height: '10mm' }} />
    </div>
  );
}
