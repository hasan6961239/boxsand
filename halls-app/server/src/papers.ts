import { allowedFeatures, photoUrl, type HallBundle } from './halls';
import type { Account } from './routes-accounts';
import { addressWords, arDate, guestsWords, type ISO } from './util';

/*
 * The booking's printed papers: the invoice, a one-page booking confirmation and
 * the full contract. Each is a page of its own, opened from a short-lived link,
 * to print or keep as a PDF. Every value put in them is escaped.
 */

export const PAPER_KINDS = ['invoice', 'confirm', 'contract'] as const;
export type PaperKind = (typeof PAPER_KINDS)[number];

export const escape = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const grouped = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
/** "2,500 د.ل"; a negative keeps its sign on the left of its number inside right-to-left text. */
export const moneyText = (n: number) => (n < 0 ? `\u2066−${grouped(-n)}\u2069 د.ل` : `${grouped(n)} د.ل`);
export function clockText(min: number) {
  const m = ((min % 1440) + 1440) % 1440;
  const hh = Math.floor(m / 60);
  const mm = m % 60;
  return `${hh % 12 === 0 ? 12 : hh % 12}${mm ? `:${String(mm).padStart(2, '0')}` : ''} ${hh < 12 ? 'ص' : 'م'}`;
}
export const longDate = (d: ISO) => `${arDate(d)} ${d.slice(0, 4)}`;

/** How much of the bill is paid, in whole percent: 100 only once all of it is paid; none with nothing to pay. */
export const paidPercent = (paid: number, bill: number): number | null =>
  bill > 0 ? (paid >= bill ? 100 : Math.max(0, Math.floor((paid / bill) * 100))) : null;

/** The hall's own colour, as its page in the app shows it. */
const ACCENT_COLOR: Record<string, string> = {
  wine: '#8C2F45', emerald: '#1F6B4F', navy: '#24406B', plum: '#6A3572', terracotta: '#A8482C', teal: '#1B6A72', charcoal: '#3A3633', gold: '#8A6417',
};
export const accentOf = (b: HallBundle) => ACCENT_COLOR[b.hall.accent] ?? ACCENT_COLOR.wine;

/** The logo the owner uploaded (where the app team allows logos), or the first letter of the hall's name in its colour. */
export function logoMark(b: HallBundle, size = 64): string {
  const h = b.hall;
  if (h.logo_key && allowedFeatures(h).hallLogo) return `<img class="logo" src="${escape(photoUrl(h.logo_key))}" alt="" width="${size}" height="${size}">`;
  return `<span class="logo mono" aria-hidden="true">${escape(h.name.trim().charAt(0) || 'ص')}</span>`;
}

/** What a paper may load: its own fonts and the hall's logo from this site, and nothing else. */
export const paperPolicy = (nonce: string) =>
  `default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`;

const ORDINAL = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];

const statusOf = (k: Account['booking']) =>
  k.status === 'confirmed' ? { text: 'حجز مؤكد', tone: 'ok' } : k.live ? { text: 'بانتظار التأكيد', tone: 'wait' } : { text: 'ملغى', tone: 'off' };

const whenLines = (k: Account['booking']) =>
  k.days.map((d, i) => `${k.days.length > 1 ? `<b>اليوم ${i + 1}:</b> ` : ''}${escape(longDate(d.date))} · ${escape(d.slotLabel ? `${d.slotLabel} · ` : '')}<span class="nw">${escape(clockText(d.startMin))} – ${escape(clockText(d.endMin))}</span>`);

/**
 * A signing place: a line that draws itself on screen (the paper is printed as it
 * stands), with the stamp's circle beside the hall's. Nothing is signed for anyone.
 */
const signBox = (title: string, lines: string[], stamp: boolean) => `
<div class="sign${stamp ? ' withstamp' : ''}">
  <div class="sign-title">${escape(title)}</div>
  ${lines.map((l) => `<div class="sign-line"><span>${escape(l)}</span><svg viewBox="0 0 200 6" preserveAspectRatio="none" aria-hidden="true"><line x1="200" y1="5" x2="0" y2="5"/></svg></div>`).join('')}
  ${stamp ? '<div class="stamp" aria-hidden="true"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="54"/><circle class="in" cx="60" cy="60" r="44"/></svg><span>مكان الختم</span></div>' : ''}
</div>`;

const STYLE = (accent: string) => `
  @font-face { font-family: 'Readex Pro'; font-weight: 160 700; font-display: swap; src: url('/fonts/readex-arabic.woff2') format('woff2-variations'); unicode-range: U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200E, U+FB50-FDFF, U+FE70-FEFC; }
  @font-face { font-family: 'Readex Pro'; font-weight: 160 700; font-display: swap; src: url('/fonts/readex-latin.woff2') format('woff2-variations'); unicode-range: U+0000-00FF, U+2000-206F, U+2212; }
  :root { --accent: ${accent}; --ink: #1E1B18; --ink2: #5F5850; --line: #E4DDD2; --soft: #F7F3EC; }
  * { box-sizing: border-box; }
  html { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; background: #ECE7DF; color: var(--ink); font: 14.5px/1.85 'Readex Pro', system-ui, 'Segoe UI', Tahoma, sans-serif; }
  .bar { max-width: 820px; margin: 16px auto 0; display: flex; gap: 10px; align-items: center; padding: 0 8px; flex-wrap: wrap; }
  .bar button { font: inherit; border: 0; border-radius: 999px; padding: 9px 20px; background: var(--accent); color: #fff; font-weight: 600; cursor: pointer; }
  .bar span { color: var(--ink2); font-size: 13px; }
  .sheet { position: relative; max-width: 820px; margin: 16px auto 28px; background: #fff; padding: 40px 46px 34px; border-radius: 6px; box-shadow: 0 1px 2px rgba(0,0,0,.06), 0 12px 32px rgba(40,30,20,.10); overflow: hidden; }
  .sheet::before { content: ''; position: absolute; inset: 0 0 auto 0; height: 6px; background: var(--accent); }
  header { display: flex; justify-content: space-between; align-items: center; gap: 18px; padding-bottom: 18px; border-bottom: 1px solid var(--line); }
  .who { display: flex; align-items: center; gap: 14px; min-width: 0; }
  .logo { width: 64px; height: 64px; border-radius: 14px; object-fit: contain; flex: none; background: #fff; }
  .logo.mono { display: grid; place-items: center; background: var(--accent); color: #fff; font-size: 30px; font-weight: 600; }
  .who h1 { margin: 0; font-size: 22px; line-height: 1.3; }
  .muted { color: var(--ink2); font-size: 12.5px; }
  .doc { text-align: left; flex: none; }
  .doc .kind { font-size: 20px; font-weight: 700; color: var(--accent); display: block; line-height: 1.3; }
  .ltr, .nw { direction: ltr; unicode-bidi: isolate; white-space: nowrap; }
  .nw { direction: rtl; }
  .state { display: inline-flex; align-items: center; gap: 6px; margin-top: 4px; padding: 2px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 600; }
  .state.ok { background: #E3F2EA; color: #1C6B45; }
  .state.wait { background: #FBF0D9; color: #7A5410; }
  .state.off { background: #F4E1DE; color: #8E2E22; }
  .void { position: absolute; inset: 0; display: grid; place-items: center; pointer-events: none; font-size: 120px; font-weight: 700; color: rgba(142,46,34,.07); transform: rotate(-24deg); }
  h2 { font-size: 15px; margin: 22px 0 8px; display: flex; align-items: center; gap: 8px; }
  h2::before { content: ''; width: 4px; height: 16px; border-radius: 4px; background: var(--accent); }
  .facts { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 28px; margin-top: 18px; }
  .fact { border-bottom: 1px dashed var(--line); padding-bottom: 6px; min-width: 0; }
  .fact .k { color: var(--ink2); font-size: 12px; display: block; }
  .fact .v { font-weight: 600; }
  .fact.wide { grid-column: 1 / -1; }
  .money { margin-top: 20px; display: grid; grid-template-columns: repeat(3, 1fr); border: 1px solid var(--line); border-radius: 14px; overflow: hidden; }
  .money > div { padding: 12px 16px; }
  .money > div + div { border-inline-start: 1px solid var(--line); }
  .money .k { color: var(--ink2); font-size: 12px; display: block; }
  .money .v { font-size: 18px; font-weight: 700; white-space: nowrap; }
  .money .left { background: var(--soft); }
  .meter { grid-column: 1 / -1; border-top: 1px solid var(--line); display: flex; align-items: center; gap: 12px; }
  .meter .track { flex: 1; height: 8px; border-radius: 99px; background: #EFE9E0; overflow: hidden; }
  .meter .track i { display: block; height: 100%; background: var(--accent); border-radius: 99px; }
  .meter b { font-size: 13px; white-space: nowrap; }
  table { width: 100%; border-collapse: collapse; }
  .lines th, .lines td { padding: 7px 6px; border-bottom: 1px solid var(--line); text-align: start; vertical-align: top; }
  .lines th { background: var(--soft); font-weight: 600; font-size: 12.5px; }
  .num { text-align: left !important; white-space: nowrap; }
  .lines tfoot td { font-weight: 700; border-bottom: 0; border-top: 2px solid var(--ink); }
  .note { font-size: 13px; color: #3A332E; background: var(--soft); border-radius: 12px; padding: 10px 14px; white-space: pre-wrap; }
  .clause { margin: 14px 0 0; }
  .clause h3 { margin: 0 0 4px; font-size: 14px; color: var(--accent); }
  .clause p { margin: 0; }
  .clause ol { margin: 4px 0 0; padding-inline-start: 22px; }
  .parties { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 10px; }
  .party { border: 1px solid var(--line); border-radius: 12px; padding: 10px 14px; }
  .party .k { color: var(--accent); font-weight: 700; font-size: 12.5px; display: block; }
  .signs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 26px; margin-top: 30px; break-inside: avoid; }
  .sign { position: relative; min-width: 0; border: 1px solid var(--line); border-radius: 14px; padding: 12px 16px 14px; min-height: 150px; }
  .sign-title { font-weight: 700; margin-bottom: 8px; }
  .sign-line { display: flex; align-items: flex-end; gap: 8px; margin-top: 16px; font-size: 12.5px; color: var(--ink2); }
  .sign-line span { white-space: nowrap; min-width: 92px; }
  .sign.withstamp .sign-line { margin-inline-end: 104px; }
  .sign-line svg { flex: 1 1 0; min-width: 0; width: 100%; height: 6px; overflow: visible; }
  .sign-line line { stroke: #8F877D; stroke-width: 1.2; stroke-dasharray: 200; stroke-dashoffset: 0; vector-effect: non-scaling-stroke; }
  .stamp { position: absolute; inset-inline-end: 14px; bottom: 12px; width: 86px; height: 86px; display: grid; place-items: center; }
  .stamp svg { position: absolute; inset: 0; }
  .stamp circle { fill: none; stroke: var(--accent); stroke-opacity: .45; stroke-width: 1.4; stroke-dasharray: 5 5; }
  .stamp circle.in { stroke-opacity: .25; stroke-dasharray: none; }
  .stamp span { font-size: 10.5px; color: var(--accent); opacity: .7; }
  .confirm-line { margin-top: 18px; font-size: 13px; color: var(--ink2); }
  footer { margin-top: 26px; padding-top: 10px; border-top: 1px solid var(--line); display: flex; justify-content: space-between; gap: 10px; color: var(--ink2); font-size: 11.5px; }
  @media (prefers-reduced-motion: no-preference) {
    @media screen {
      .sign-line line { animation: draw 1s cubic-bezier(.65,.05,.36,1) both; }
      .sign-line:nth-of-type(2) line { animation-delay: .25s; }
      .sign-line:nth-of-type(3) line { animation-delay: .5s; }
      .signs .sign + .sign .sign-line line { animation-delay: .7s; }
      .stamp svg { animation: turn 1.4s cubic-bezier(.2,.8,.2,1) .4s both; }
      .stamp circle { animation: dash 1.4s ease .4s both; }
      .state { animation: pop .5s cubic-bezier(.3,1.6,.5,1) .2s both; }
    }
  }
  @keyframes draw { from { stroke-dashoffset: 200; } to { stroke-dashoffset: 0; } }
  @keyframes dash { from { stroke-dashoffset: 340; opacity: 0; } to { stroke-dashoffset: 0; opacity: 1; } }
  @keyframes turn { from { transform: rotate(-90deg) scale(.8); } to { transform: none; } }
  @keyframes pop { from { transform: scale(.6); opacity: 0; } to { transform: none; opacity: 1; } }
  @media (max-width: 640px) {
    .sheet { margin: 0; border-radius: 0; padding: 26px 16px 22px; }
    header { flex-direction: column; align-items: flex-start; }
    .doc { text-align: start; }
    .facts, .parties, .signs { grid-template-columns: 1fr; }
    .money { grid-template-columns: 1fr; }
    .money > div + div { border-inline-start: 0; border-top: 1px solid var(--line); }
    .bar { padding: 12px 16px 0; }
  }
  @page { size: A4; margin: 12mm; }
  @media print {
    body { background: #fff; font-size: 13px; }
    .bar { display: none; }
    .sheet { box-shadow: none; margin: 0; max-width: none; padding: 18px 4px 0; border-radius: 0; }
    .sheet::before { inset: 0 0 auto 0; }
  }
`;

const page = (b: HallBundle, a: Account, title: string, nonce: string, inner: string) => `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escape(title)} ${escape(a.booking.code)} · ${escape(b.hall.name)}</title>
<style>${STYLE(accentOf(b))}</style>
</head>
<body>
<div class="bar"><button type="button" id="print">طباعة أو حفظ PDF</button><span>اختر «حفظ بصيغة PDF» من نافذة الطباعة لتحفظ نسخة.</span></div>
${inner}
<script nonce="${nonce}">document.getElementById('print').addEventListener('click', function () { window.print(); });</script>
</body></html>`;

const headerOf = (b: HallBundle, a: Account, kind: string, issued: ISO) => {
  const h = b.hall;
  const k = a.booking;
  const s = statusOf(k);
  return `<header>
  <div class="who">${logoMark(b)}<div><h1>${escape(h.name)}</h1><div class="muted">${escape([h.area, addressWords(h.address)].filter(Boolean).join(' · '))}</div>${h.phone ? `<div class="muted"><span class="ltr">${escape(h.phone)}</span></div>` : ''}</div></div>
  <div class="doc"><span class="kind">${escape(kind)}</span><div class="muted">رقم الحجز <span class="ltr">${escape(k.code)}</span> · صدر ${escape(longDate(issued))}</div><span class="state ${s.tone}">${escape(s.text)}</span></div>
</header>${k.live ? '' : '<div class="void" aria-hidden="true">ملغى</div>'}`;
};

const moneyBox = (b: HallBundle, a: Account) => {
  const t = a.totals;
  const pct = allowedFeatures(b.hall).depositPercent ? paidPercent(t.paid, t.bill) : null;
  const left = t.remaining < 0 ? 'للزبون عند الصالة' : t.remaining === 0 ? 'الحساب مسدَّد' : 'الباقي';
  return `<div class="money">
  <div><span class="k">قيمة الحجز</span><span class="v">${escape(moneyText(t.bill))}</span></div>
  <div><span class="k">المدفوع${pct !== null ? ' (العربون والدفعات)' : ''}</span><span class="v">${escape(moneyText(t.paid))}</span></div>
  <div class="left"><span class="k">${left}</span><span class="v">${escape(moneyText(Math.abs(t.remaining)))}</span></div>
  ${pct !== null ? `<div class="meter"><span class="muted">نسبة المدفوع</span><div class="track"><i style="width:${pct}%"></i></div><b>${pct}٪</b></div>` : ''}
</div>`;
};

const factsOf = (a: Account) => {
  const k = a.booking;
  const fact = (key: string, value: string, wide = false) => `<div class="fact${wide ? ' wide' : ''}"><span class="k">${escape(key)}</span><span class="v">${value}</span></div>`;
  return [
    fact('الزبون', escape(k.customerName)),
    k.customerPhone ? fact('هاتف الزبون', `<span class="ltr">${escape(k.customerPhone)}</span>`) : fact('المناسبة', escape(k.eventType || '—')),
    k.customerPhone ? fact('المناسبة', escape(k.eventType || '—')) : '',
    fact('الضيوف', escape(guestsWords(k.guests, k.guestsKind) || '—')),
    k.contacts.length ? fact(k.contacts.length > 1 ? 'المسؤولان عن المناسبة' : 'المسؤول عن المناسبة', k.contacts.map((x) => `${escape(x.name)}${x.phone ? ` · <span class="ltr">${escape(x.phone)}</span>` : ''}`).join('<br>'), true) : '',
    fact(k.days.length > 1 ? 'الأيام' : 'الموعد', whenLines(k).join('<br>'), true),
  ].join('');
};

/** One page the customer keeps: the booking, its money, and the two signatures. */
function confirmPage(b: HallBundle, a: Account, issued: ISO, nonce: string) {
  const cancel = (b.hall.cancellation ?? '').trim();
  return page(b, a, 'تأكيد حجز', nonce, `<main class="sheet">
${headerOf(b, a, 'تأكيد حجز', issued)}
<div class="facts">${factsOf(a)}</div>
${moneyBox(b, a)}
${cancel ? `<h2>سياسة الإلغاء</h2><div class="note">${escape(cancel)}</div>` : ''}
<p class="confirm-line">تؤكد ${escape(b.hall.name)} حجز الموعد أعلاه باسم الزبون، ويقرّ الزبون بصحة البيانات المذكورة.</p>
<div class="signs">
  ${signBox('اعتماد الصالة', ['الاسم', 'التوقيع'], true)}
  ${signBox('الزبون', ['الاسم', 'التوقيع'], false)}
</div>
<footer><span>صدرت من منظومة صالتي</span><span>رقم الحجز <span class="ltr">${escape(a.booking.code)}</span></span></footer>
</main>`);
}

/** The full contract: the two parties, what is booked, its price and payments, the terms, and the signatures. */
function contractPage(b: HallBundle, a: Account, issued: ISO, nonce: string) {
  const h = b.hall;
  const k = a.booking;
  const t = a.totals;
  const pct = allowedFeatures(h).depositPercent ? paidPercent(t.paid, t.bill) : null;
  const lines = a.lines
    .map((l, i) => `<tr><td>${i + 1}</td><td>${escape(l.label)}${l.detail && l.kind !== 'charge' ? `<div class="muted">${escape(l.detail)}</div>` : ''}</td><td class="num">${escape(moneyText(l.amount))}</td></tr>`)
    .join('');
  const pays = a.payments
    .map((p) => `<tr><td>${escape(longDate(p.date))}</td><td>${escape(p.note || (p.kind === 'refund' ? 'مُرجَع للزبون' : 'دفعة'))}</td><td class="num">${escape(moneyText(p.kind === 'refund' ? -p.amount : p.amount))}</td></tr>`)
    .join('');
  const terms = (h.contract_terms ?? '').split('\n').map((s) => s.replace(/^\s*(?:[-•*]|\d+[.)-])\s*/, '').trim()).filter(Boolean);
  const cancel = (h.cancellation ?? '').trim();
  const clauses: [string, string][] = [
    ['موضوع العقد', `<p>يحجز الطرف الثاني قاعة «${escape(h.name)}» لإقامة ${escape(k.eventType || 'مناسبة')}${k.guests ? ` لعدد ${escape(String(k.guests))} ضيف${k.guestsKind === 'women' ? ' من النساء' : k.guestsKind === 'men' ? ' من الرجال' : ''}` : ''}، في الموعد المذكور في البند التالي.</p>`],
    ['الموعد', `<p>${whenLines(k).join('<br>')}</p>`],
    ['القيمة', `<table class="lines"><thead><tr><th style="width:28px">ت</th><th>البند</th><th class="num">المبلغ</th></tr></thead><tbody>${lines || '<tr><td colspan="3" class="muted">لا بنود.</td></tr>'}</tbody><tfoot><tr><td></td><td>المجموع</td><td class="num">${escape(moneyText(t.bill))}</td></tr></tfoot></table>`],
    ['الدفعات', `${pays ? `<table class="lines"><thead><tr><th>التاريخ</th><th>البيان</th><th class="num">المبلغ</th></tr></thead><tbody>${pays}</tbody></table>` : ''}<p style="margin-top:6px">المدفوع حتى تاريخه ${escape(moneyText(t.paid))}${pct !== null ? ` (${pct}٪ من القيمة)` : ''}، ${t.remaining > 0 ? `والباقي على الطرف الثاني ${escape(moneyText(t.remaining))}.` : t.remaining < 0 ? `وللطرف الثاني عند الصالة ${escape(moneyText(-t.remaining))}.` : 'والحساب مسدَّد.'}</p>`],
    ...(cancel ? [['الإلغاء', `<p style="white-space:pre-wrap">${escape(cancel)}</p>`] as [string, string]] : []),
    ...(terms.length ? [['شروط الصالة', `<ol>${terms.map((x) => `<li>${escape(x)}</li>`).join('')}</ol>`] as [string, string]] : []),
    ['النسخ', '<p>حُرّر هذا العقد من نسختين، بيد كل طرف نسخة للعمل بموجبها.</p>'],
  ];
  return page(b, a, 'عقد حجز', nonce, `<main class="sheet">
${headerOf(b, a, 'عقد حجز قاعة', issued)}
<p style="margin:16px 0 0">حُرّر هذا العقد بتاريخ ${escape(longDate(issued))} بين:</p>
<div class="parties">
  <div class="party"><span class="k">الطرف الأول (الصالة)</span><b>${escape(h.name)}</b><div class="muted">${escape([h.area, addressWords(h.address)].filter(Boolean).join(' · '))}</div>${h.phone ? `<div class="muted"><span class="ltr">${escape(h.phone)}</span></div>` : ''}</div>
  <div class="party"><span class="k">الطرف الثاني (الزبون)</span><b>${escape(k.customerName)}</b>${k.customerPhone ? `<div class="muted"><span class="ltr">${escape(k.customerPhone)}</span></div>` : ''}${k.contacts.length ? `<div class="muted">${k.contacts.map((x) => escape(x.name)).join(' · ')}</div>` : ''}</div>
</div>
${clauses.map(([title, body], i) => `<div class="clause"><h3>البند ${ORDINAL[i] ?? i + 1}: ${escape(title)}</h3>${body}</div>`).join('')}
<div class="signs">
  ${signBox('الطرف الأول (الصالة)', ['الاسم', 'التوقيع'], true)}
  ${signBox('الطرف الثاني (الزبون)', ['الاسم', 'رقم إثبات الهوية', 'التوقيع'], false)}
</div>
<footer><span>صدر من منظومة صالتي</span><span>رقم الحجز <span class="ltr">${escape(k.code)}</span></span></footer>
</main>`);
}

export function paperPage(b: HallBundle, a: Account, issued: ISO, nonce: string, kind: 'confirm' | 'contract'): string {
  return kind === 'confirm' ? confirmPage(b, a, issued, nonce) : contractPage(b, a, issued, nonce);
}
