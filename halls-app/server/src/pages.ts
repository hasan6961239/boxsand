import { legalDocs, type LegalDoc } from '../../src/data/legal';
import type { App } from './app';

/**
 * Public pages for people who do not have the app open: the privacy policy and
 * the terms (Google's sign-in screen and the stores link to them), how to
 * delete an account, and a short page about the app. The text is the one the
 * app shows (src/data/legal.ts).
 */
const APP_NAME = 'صالتي';
const TAGLINE = 'حجز صالات الأفراح في ليبيا';

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · ${APP_NAME}</title>
<style>
  :root { color-scheme: light dark; --bg: #FAF7F2; --ink: #1F1A17; --ink2: #5E5650; --line: #E7DFD3; --brand: #8C2F45; }
  @media (prefers-color-scheme: dark) { :root { --bg: #171311; --ink: #F4EEE6; --ink2: #B9AEA4; --line: #3A322C; --brand: #E58FA4; } }
  body { margin: 0; background: var(--bg); color: var(--ink); font: 16px/1.9 system-ui, "Segoe UI", Tahoma, sans-serif; }
  main { max-width: 720px; margin: 0 auto; padding: 32px 20px 64px; }
  header { display: flex; align-items: center; gap: 10px; margin-bottom: 28px; }
  header a { color: var(--ink); text-decoration: none; font-weight: 700; font-size: 20px; }
  .mark { width: 34px; height: 34px; border-radius: 10px; background: #8C2F45; display: inline-block; }
  h1 { font-size: 26px; line-height: 1.5; margin: 0 0 4px; }
  h2 { font-size: 18px; margin: 28px 0 6px; }
  p { margin: 0 0 10px; color: var(--ink2); }
  .muted { color: var(--ink2); font-size: 14px; }
  nav { margin-top: 40px; padding-top: 16px; border-top: 1px solid var(--line); display: flex; gap: 18px; flex-wrap: wrap; }
  nav a, a { color: var(--brand); }
</style>
</head>
<body><main>
<header><span class="mark" aria-hidden="true"></span><a href="/app">${APP_NAME}</a></header>
${body}
<nav><a href="/app">عن التطبيق</a><a href="/privacy">سياسة الخصوصية</a><a href="/terms">شروط الاستخدام</a><a href="/delete-account">حذف الحساب</a></nav>
</main></body></html>`;
}

function docPage(doc: LegalDoc): string {
  const sections = doc.sections.map((s) => `<h2>${escape(s.h)}</h2>${s.p.map((p) => `<p>${escape(p)}</p>`).join('')}`).join('\n');
  return page(doc.title, `<h1>${escape(doc.title)}</h1>${doc.updated ? `<p class="muted">${escape(doc.updated)}</p>` : ''}\n${sections}`);
}

const ABOUT = page(
  APP_NAME,
  `<h1>${APP_NAME}</h1><p class="muted">${TAGLINE}</p>
<p>${APP_NAME} يعرض صالات الأفراح ومواعيدها المتاحة، ويسمح بحجز فترة أو ساعات حجزاً مبدئياً، ثم تأكيده بتحويل العربون مباشرة إلى حساب الصالة وإرسال الإيصال من التطبيق.</p>
<p>لكل صالة جانبها الخاص في التطبيق: تستقبل طلبات الحجز وتقبلها أو ترفضها، وتدير تقويمها وأسعارها وصورها بنفسها.</p>
<p>التطبيق لا يستلم أموالاً: العربون يذهب من الزبون إلى الصالة مباشرة.</p>`,
);

const DELETE = page(
  'حذف الحساب',
  `<h1>حذف الحساب في ${APP_NAME}</h1>
<h2>من داخل التطبيق</h2>
<p>افتح التطبيق، ثم «حسابي»، ثم «حذف الحساب»، وأكّد الحذف. يُحذف الحساب فوراً.</p>
<h2>ما الذي يُحذف وما الذي يبقى</h2>
<p>يُحذف فوراً: الحساب (الاسم، البريد، صورة الملف، رقم الهاتف)، والصالات المحفوظة، والإشعارات، وربط الهاتف بالحساب، والحجوزات المنتهية والملغاة.</p>
<p>الحجوزات المبدئية تُلغى ويعود موعدها متاحاً. الطلب الذي ينتظر ردّ الصالة يُلغى وتُبلَّغ الصالة بإرجاع العربون.</p>
<p>الحجز المؤكد يبقى في سجل الصالة بالاسم ورقم الهاتف اللذين أُعطيا له، دون ربطه بأي حساب، لأن الصالة تحتاجهما للمناسبة. بعد مرور المناسبة يُمحى الاسم والرقم من ذلك السجل.</p>
<h2>إن لم يعد التطبيق على هاتفك</h2>
<p>ثبّت التطبيق من جديد وادخل بحساب Google نفسه، ثم احذف الحساب كما في الأعلى؛ أو راسلنا عبر وسيلة التواصل المذكورة في صفحة التطبيق على المتجر وسنحذفه لك.</p>`,
);

const html = (body: string) =>
  new Response(body, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
    },
  });

export function publicPages(app: App) {
  const docs = legalDocs(APP_NAME, '');
  const privacy = docPage(docs.privacy);
  const terms = docPage(docs.terms);
  app.get('/app', () => html(ABOUT));
  app.get('/privacy', () => html(privacy));
  app.get('/terms', () => html(terms));
  app.get('/delete-account', () => html(DELETE));
}
