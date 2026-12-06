// ملف العرض (PDF): غلاف + هوية + طريقة العمل + صفحة لكل شاشة + ملخص
const fs = require('fs');
const path = require('path');
const { icon, mark, markMono, lockCss, C } = require('./lib/ui.cjs');
const { label } = require('./lib/label.cjs');
const { sweet } = require('./lib/sweets.cjs');

// ---------- الصفحات التي تعرض شاشات: العلامات المرقمة + التكبير ----------
// mark: [selector, corner]  —  corner: tr (أعلى يمين) أو tl (أعلى يسار)
const PAGES = [
  {
    id: 'st-pick', frame: 'station', scale: 0.62, kick: 'جهاز التجهيز · خلف الفترينة', title: 'اختيار القطع وتجهيز الصندوق',
    lead: 'شاشة لمس بأزرار كبيرة وواضحة، مصمَّمة للعمل السريع وقت الزحمة: يختار الموظف ما وضعه في الصندوق ثم يطبع الملصق.',
    marks: [['.cats', 'tr'], ['.tiles .tile:nth-child(5)', 'tr'], ['.st-box', 'tr', 5, -1], ['.st-box .bigbtn', 'tr']],
    notes: [['أقسام حسب طريقة البيع', 'كيك بالقطعة، تورتات كاملة، وبقلاوة وحلو بالوزن.'], ['المتوفر ظاهر على كل صنف', 'يعرف الموظف ما بقي في الفترينة، ويُنبَّه عند آخر القطع أو نفاد الصنف.'], ['الصندوق الحالي', 'كل ما وُضع في الصندوق بكميته وسعره، ويمكن تعديله قبل الطباعة.'], ['طباعة الملصق بلمسة واحدة', 'يخرج الملصق من طابعة الجهاز نفسه ويُلصق على الصندوق.']],
  },
  {
    id: 'st-weight', frame: 'station', scale: 0.62, kick: 'جهاز التجهيز · الأصناف بالوزن', title: 'البقلاوة والحلو بالكيلو — بميزان عادي',
    lead: 'لا حاجة إلى ميزان خاص أو ربطه بالجهاز: يوزن الموظف على الميزان الموجود في المحل ثم يكتب الرقم كما يظهر.',
    marks: [['.modal .inp.focus', 'tr', 6, 0], ['.modal .quick', 'tr', 6, 0], ['.modal .calc', 'tr', 6, 0]],
    notes: [['كتابة الوزن من الميزان', 'لوحة أرقام كبيرة على الشاشة، بدون لوحة مفاتيح.'], ['أزرار للأوزان المعتادة', 'ربع كيلو، نصف، ثلاثة أرباع، وكيلو — بلمسة واحدة.'], ['السعر يُحسب تلقائياً', 'الوزن × سعر الكيلو. يُطبع الوزن والسعر معاً على الملصق.']],
    cols: 3,
  },
  {
    id: 'pc-pos', frame: 'monitor', kick: 'الجهاز الرئيسي · الكاشير', title: 'قراءة الباركود والدفع',
    lead: 'يقرأ الكاشير ملصق الصندوق فتُضاف محتوياته إلى الفاتورة بأسعارها وأوزانها، دون كتابة أي شيء.',
    marks: [['.scanbar', 'tr'], ['.inv .bx', 'tr', 8, 0], ['.pay', 'TR'], ['aside .card:nth-child(2)', 'TR']],
    notes: [['قراءة باركود الصندوق', 'قراءة واحدة تُدخل كل أصناف الصندوق في الفاتورة.'], ['من جهّز الصندوق؟', 'اسم الموظف والجهاز والوقت يظهر مع كل صندوق.'], ['الدفع وحساب الباقي', 'نقدي أو بطاقة أو تحويل، ثم تُطبع الفاتورة وتُسجَّل الأصناف مباعة.'], ['صناديق بانتظار الدفع', 'أي صندوق طُبع ملصقه ولم يُدفع يظهر هنا، ويُنبَّه عليه إذا تأخر.']],
    zoom: { sel: '.pay', scale: 0.74, cap: 'لوحة الدفع' },
  },
  {
    id: 'pc-items', frame: 'monitor', kick: 'الجهاز الرئيسي · الأصناف', title: 'إضافة الحلويات الجديدة',
    lead: 'يضيف صاحب المحل أي صنف جديد في أقل من دقيقة، فيظهر مباشرة في أجهزة التجهيز وعند الكاشير.',
    marks: [['.g2 > .card:first-child', 'TR'], ['.card-b > .field:nth-child(3)', 'ro'], ['.card-b > .field:nth-child(4)', 'ro'], ['.card-b > .row:nth-child(5)', 'ro']],
    notes: [['كل الأصناف في قائمة واحدة', 'السعر، مدة الصلاحية، والمتوفر في الفترينة الآن.'], ['ثلاث طرق بيع', 'بالقطعة، كيكة كاملة، أو بالوزن (كيلو).'], ['أحجام وأنواع التورتات', 'وسط، كبير، باللوز… ولكل حجم سعره.'], ['مدة الصلاحية', 'تُحسب منها تواريخ الانتهاء وتنبيهات التالف.']],
    zoom: { sel: '.g2 > .card:last-child', scale: 0.66, h: 470, cap: 'نموذج إضافة صنف' },
  },
  {
    id: 'pc-production', frame: 'monitor', kick: 'الجهاز الرئيسي · المصنع', title: 'إنتاج اليوم',
    lead: 'كل ما يخرج من المصنع يُسجَّل بضغطة، ويدخل الفترينة بتاريخ إنتاج وتاريخ انتهاء محسوب تلقائياً.',
    marks: [['.content > .col > .card', 'TR'], ['.g2 > .card:first-child', 'TR'], ['.g2 > .card:last-child', 'TR']],
    notes: [['تسجيل دفعة جديدة', 'الصنف والكمية والمسؤول، والمنظومة تحسب تاريخ الانتهاء.'], ['دفعات اليوم والمتبقي منها', 'كم أُنتج من كل صنف، وكم بقي منه في الفترينة.'], ['ينتهي قريباً', 'تنبيه مبكر بما تنتهي صلاحيته اليوم وغداً.']],
    zoom: { sel: '.g2 > .card:last-child', scale: 0.8, h: 318, cap: 'تنبيه قرب انتهاء الصلاحية' },
  },
  {
    id: 'pc-waste', frame: 'monitor', kick: 'الجهاز الرئيسي · التالف', title: 'التالف لا يضيع من الحساب',
    lead: 'الكيك الذي تجاوز مدته يُسجَّل بمحضر، يُخصم من المخزون، وتُعرف قيمته — فيعرف صاحب المحل كم يخسر ومن أي صنف.',
    marks: [['.g2 > .card:first-child', 'TR'], ['table.t tr:nth-child(6) td:last-child', 'ml'], ['.g2 > .card:last-child', 'TR'], ['.stats .card:nth-child(3)', 'TR']],
    notes: [['قائمة جاهزة بما انتهت صلاحيته', 'المنظومة تحسب عمر كل دفعة من تاريخ إنتاجها.'], ['سبب التلف', 'انتهاء صلاحية، سقوط أثناء العرض، خطأ تصنيع…'], ['محضر تالف باعتماد المدير', 'لا يُسجَّل التالف إلا برمز المدير.'], ['نسبة التالف من الإنتاج', 'لمعرفة الأصناف التي تُنتَج أكثر من حاجتها.']],
    zoom: { sel: '.g2 > .card:last-child', scale: 0.74, h: 380, cap: 'محضر التالف' },
  },
  {
    id: 'pc-purchases', frame: 'monitor', kick: 'الجهاز الرئيسي · المخزن', title: 'المشتريات والمواد الخام',
    lead: 'فواتير السكر والطحين والسميد وغيرها تُسجَّل وتدخل المخزن، مع متابعة ما بقي للمورّدين على المحل.',
    marks: [['.g2 > .card:first-child', 'TR'], ['.g2 > .card:first-child > .row.nowrap', 'tr', 8, -2], ['.g2 > .card:last-child', 'TR']],
    notes: [['فاتورة المشتريات', 'المورّد، المواد، الكميات والأسعار — نقداً أو بالآجل.'], ['المدفوع والباقي', 'يعرف صاحب المحل ما دُفع وما بقي لكل مورّد.'], ['مخزون المواد الخام', 'الكمية المتوفرة من كل مادة، وتنبيه عند النقص.']],
    zoom: { sel: '.g2 > .card:last-child', scale: 0.7, h: 440, cap: 'مخزون المواد الخام' },
  },
  {
    id: 'pc-attendance', frame: 'monitor', kick: 'الجهاز الرئيسي · الموظفون', title: 'الحضور والانصراف بالبصمة',
    lead: 'يُربط جهاز البصمة ZKT بالمنظومة، فيُسجَّل دخول وخروج كل موظف تلقائياً ويراه صاحب المحل من المنظومة نفسها.',
    marks: [['.content > .col > div:first-child > .card:first-child', 'TR'], ['.content > .col > .card', 'TR'], ['table.t tr:nth-child(4) td:last-child .pill', 'ml', -8, 0]],
    notes: [['ربط مباشر بجهاز البصمة', 'تُسحب البصمات تلقائياً عبر الشبكة، بدون إدخال يدوي.'], ['حضور اليوم', 'وقت الدخول والخروج وساعات العمل لكل موظف.'], ['التأخير والغياب', 'يظهر المتأخر والغائب فوراً، مع سجل آخر سبعة أيام.']],
    cols: 3,
    zoom: { sel: '.content > .col > .card', scale: 0.676, h: 278, wide: true, cap: 'سجل حضور اليوم' },
  },
  {
    id: 'pc-home', frame: 'monitor', kick: 'الجهاز الرئيسي · الرئيسية', title: 'ملخص اليوم في شاشة واحدة',
    lead: 'أول ما يفتح صاحب المحل المنظومة يرى مبيعات اليوم، أوقات الزحمة، الأكثر مبيعاً، وما يحتاج إلى انتباهه.',
    marks: [['.stats .card:first-child', 'TR'], ['.g2 > .card:first-child', 'TR'], ['.g2.grow > .card:first-child', 'TR'], ['.g2.grow > .card:last-child', 'TR']],
    notes: [['مبيعات اليوم', 'الإجمالي، عدد الفواتير، ومتوسط الفاتورة.'], ['المبيعات حسب الساعة', 'تُظهر أوقات الزحمة لتنظيم الإنتاج والموظفين.'], ['تنبيهات', 'صلاحية منتهية، مواد ناقصة، صندوق لم يُدفع، تأخير موظف.'], ['آخر الحركات', 'كل فاتورة وملصق وإنتاج ومشتريات لحظة حدوثها.']],
    zoom: { sel: '.g2.grow > .card:first-child', scale: 0.62, cap: 'التنبيهات' },
  },
];

const css = `
@page{size:210mm 297mm;margin:0}
html{background:#fff}
body{margin:0;background:#fff!important;overflow:visible!important;font-size:13px;line-height:1.65;color:#24150F}
.page{width:210mm;height:297mm;position:relative;overflow:hidden;break-after:page;background:#FFFBF3;padding:42px 52px 36px;display:flex;flex-direction:column}
.pg-h{display:flex;align-items:center;gap:9px;padding-bottom:11px;border-bottom:1px solid #EFE4CE;font-size:10.5px;color:#9A887B;flex:none}
.pg-h .m{width:25px;line-height:0}.pg-h .n{font:400 19px/1 "Rakkas";color:#24150F}
.pg-h .r{margin-inline-start:auto}
.pg-f{margin-top:auto;display:flex;justify-content:space-between;font-size:10px;color:#A89A8F;padding-top:9px;border-top:1px solid #EFE4CE;flex:none}
.pg-f .pn{direction:ltr;unicode-bidi:isolate;font-family:"IBM Plex Mono",monospace}
.kick{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:600;color:#8A5A1A;margin-top:20px}
.kick .no{font:600 12px "IBM Plex Mono",monospace;color:#B8771A;direction:ltr}
h1.t{font:700 29px/1.3 "El Messiri";margin:3px 0 5px}
.lead{font-size:13.5px;color:#5D4A3F;max-width:610px;line-height:1.75;margin:0}
.stage{margin-top:16px;text-align:center;line-height:0;flex:none}
.shot{position:relative;overflow:hidden;background:#fff;direction:ltr;text-align:left;line-height:normal}
.shot iframe{position:absolute;top:0;left:0;border:0;transform-origin:0 0;display:block}
.wrap{position:relative;display:inline-block;line-height:0;direction:ltr}
.mk{position:absolute;width:20px;height:20px;border-radius:50%;background:#B5382F;color:#fff;font:700 11px/20px "Readex Pro";text-align:center;box-shadow:0 0 0 2px #fff;z-index:3;direction:ltr}
.mkl{position:absolute;z-index:3;width:0;height:0}
.mon-b{background:#1B1310;border-radius:11px;padding:8px;position:relative}
.mon-b .shot{border-radius:3px}
.mon-neck{width:84px;height:12px;margin:0 auto;background:#3D302A}
.mon-foot{width:200px;height:6px;margin:0 auto;border-radius:5px 5px 0 0;background:#3D302A}
.stn{background:#161110;border-radius:17px;padding:11px 11px 0;position:relative}
.stn .shot{border-radius:4px}
.stn-chin{height:42px;display:flex;align-items:center;justify-content:center;gap:12px;color:#7B6F68;font:500 8.500px/1 "IBM Plex Mono",monospace;letter-spacing:.42em}
.scanwin{width:36px;height:24px;border-radius:5px;background:#EDEAE6;position:relative;display:inline-block}
.scanwin::after{content:"";position:absolute;inset:7px 12px;border-radius:3px;background:#3A2E28}
.phn{background:#161110;border-radius:31px;padding:7px;position:relative;display:inline-block;line-height:0}
.phn .shot{border-radius:25px}
.phn .isl{position:absolute;top:14px;left:50%;margin-left:-27px;width:54px;height:15px;border-radius:9px;background:#161110;z-index:2}
.mon-b.sm{padding:5px;border-radius:8px}.mon-neck.sm{width:54px;height:9px}.mon-foot.sm{width:124px;height:5px}
.stn.sm{padding:6px 6px 0;border-radius:10px}.stn.sm .stn-chin{height:22px;font-size:5px;gap:7px}.stn.sm .scanwin{width:20px;height:13px;border-radius:3px}.stn.sm .scanwin::after{inset:4px 7px;border-radius:2px}
.phn.sm{padding:4px;border-radius:17px}.phn.sm .shot{border-radius:13px}.phn.sm .isl{top:8px;width:30px;height:8px;margin-left:-15px}
.family{display:flex;align-items:flex-end;justify-content:center;margin-top:20px;direction:ltr;line-height:0;flex:none}
.family>div{position:relative}
.below{display:flex;gap:22px;margin-top:20px;align-items:flex-start;flex:none}
.notes{display:grid;gap:13px 22px;flex:1;min-width:0}
.nt{display:flex;gap:10px;align-items:flex-start}
.nt .mk{position:static;flex:none;margin-top:2px;box-shadow:none}
.nt b{font-size:13.5px;font-weight:600;display:block;line-height:1.45}
.nt p{margin:1px 0 0;font-size:12px;color:#6B574B;line-height:1.65}
.zoom{flex:none;text-align:center}
.zoom .shot{border-radius:12px;box-shadow:0 0 0 1px #E6DAC4}
.zoom .fade{position:absolute;left:0;right:0;bottom:0;height:34px;background:linear-gradient(#fff0,#fff);z-index:2}
.zoomw{margin-top:18px;text-align:center;flex:none}
.zoomw .zoom{display:inline-block}
.zoom .cap{font-size:10.5px;color:#9A887B;margin-top:6px;line-height:1.3}
.zoom .cap svg{vertical-align:-3px;margin-inline-end:3px}

/* الغلاف */
.cover{background:#2A1810;color:#FFF6E2;padding:0}
.cover .pat{position:absolute;inset:0;width:100%;height:100%}
.cover .in{position:relative;z-index:1;height:100%;display:flex;flex-direction:column;padding:54px 60px 50px}
.cv-top{display:flex;justify-content:space-between;font-size:11.5px;color:#BFA896;letter-spacing:.02em}
.cv-logo{margin-top:120px;display:flex;flex-direction:column;align-items:center;text-align:center}
.cv-logo .m{width:150px;line-height:0}
.cv-logo .k{font:600 21px/1 "Readex Pro";color:#E0A234;margin-top:26px}
.cv-logo .n{font:400 132px/1 "Rakkas";margin-top:6px}
.cv-logo .l{font:500 11.5px/1 "Readex Pro";letter-spacing:.5em;color:#BFA896;direction:ltr;margin-top:22px}
.cv-title{margin-top:96px;text-align:center}
.cv-title .rule{width:54px;height:3px;background:#E0A234;margin:0 auto 22px;border-radius:2px}
.cv-title h1{font:700 35px/1.3 "El Messiri";margin:0}
.cv-title p{font-size:14px;color:#D8C6B6;margin:12px auto 0;max-width:470px;line-height:1.9}
.cv-bot{margin-top:auto;display:flex;justify-content:space-between;align-items:flex-end;border-top:1px solid #4A3024;padding-top:18px}
.cv-bot .l{font-size:11px;color:#BFA896}
.cv-bot .v{font-size:17px;font-weight:600;margin-top:2px}

/* صفحة الهوية */
.brand-hero{margin-top:18px;background:#fff;border:1px solid #EFE4CE;border-radius:18px;height:290px;display:grid;place-items:center}
.vars{display:grid;grid-template-columns:1.5fr 1fr 1fr;gap:14px;margin-top:14px}
.var{border-radius:16px;height:168px;display:grid;place-items:center;position:relative;border:1px solid #EFE4CE}
.var .c{position:absolute;bottom:9px;inset-inline-start:13px;font-size:10px;color:#9A887B}
.sw-row{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-top:10px}
.swt{border-radius:13px;height:74px;padding:9px 11px;display:flex;flex-direction:column;justify-content:flex-end;font-size:11px;line-height:1.35}
.swt b{font-size:12px;font-weight:600}.swt span{font-family:"IBM Plex Mono",monospace;font-size:9.500px;direction:ltr;text-align:right;opacity:.8}
.h2{font:700 16px/1.3 "El Messiri";margin:24px 0 0;flex:none}
.idea{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:10px}
.idea div{font-size:12px;color:#5D4A3F;line-height:1.7}
.idea b{display:block;color:#24150F;font-size:13px;margin-bottom:1px}

/* كيف تعمل */
.steps{display:grid;grid-template-columns:repeat(4,1fr);gap:0;margin-top:26px;direction:rtl;flex:none}
.step{position:relative;padding:0 9px}
.step .sic{width:62px;height:62px;border-radius:18px;background:#2A1810;color:#E0A234;display:grid;place-items:center;margin-bottom:12px;position:relative}
.step .sic .n{position:absolute;top:-7px;inset-inline-end:-7px;width:22px;height:22px;border-radius:50%;background:#E0A234;color:#2A1810;font:700 11.500px/22px "Readex Pro";text-align:center;box-shadow:0 0 0 3px #FFFBF3}
.step b{font-size:14px;font-weight:600;display:block;line-height:1.4}
.step p{font-size:11.800px;color:#6B574B;margin:3px 0 0;line-height:1.7}
.step .ar{position:absolute;top:20px;left:-4px;right:84px;height:22px;color:#CDB383;display:flex;align-items:center;gap:0}
.step .ar i{flex:1;border-top:1.6px dashed #D9C39A;margin-inline-end:-7px}
.net{position:relative;height:290px;margin-top:16px;direction:ltr;flex:none}
.net svg.ln{position:absolute;inset:0;width:100%;height:100%}
.node{position:absolute;background:#fff;border:1px solid #E6DAC4;border-radius:14px;padding:0 12px;height:70px;display:flex;gap:9px;align-items:center;direction:rtl}
.node.hub{height:76px}
.node.hub{background:#2A1810;border-color:#2A1810;color:#FFF6E2}
.node .ni{width:36px;height:36px;border-radius:10px;background:#FBEFD2;color:#8A5A1A;display:grid;place-items:center;flex:none}
.node.hub .ni{background:#3F271B;color:#E0A234}
.node b{font-size:13px;font-weight:600;display:block;line-height:1.35}
.node span{font-size:10.800px;color:#7A685C;line-height:1.5;display:block}
.node.hub span{color:#CDB9A8}
.lnl{position:absolute;font-size:10px;color:#8A7468;background:#FFFBF3;padding:0 6px;line-height:1.4;direction:rtl}

/* صفحة الملصق */
.lab-wrap{position:relative;display:inline-block;flex:none}
.lab-wrap .ldr{position:absolute;left:-40px;width:36px;height:0;border-top:1.5px solid #D2BE98}
.lab-wrap .ldr::after{content:"";position:absolute;right:-3px;top:-4px;width:6px;height:6px;border-radius:50%;background:#B8771A}
.lab-row{display:flex;gap:44px;margin-top:14px;align-items:flex-start;flex:none}
.lab-row .notes{flex:1;gap:0}
.lab-row .nt{position:absolute;inset-inline:0}
.lab-wrap .label{box-shadow:0 0 0 1px #DDD2C3}
.lab-list{display:grid;gap:11px}

/* الهواتف */
.phones{display:flex;justify-content:center;gap:20px;margin-top:20px;direction:rtl}
.phones .pc{text-align:center;width:214px}
.phones .pc b{display:block;font-size:13px;font-weight:600;margin-top:11px;line-height:1.4}
.phones .pc p{font-size:11.500px;color:#6B574B;margin:2px 0 0;line-height:1.6}

/* الملخص */
.sum{display:grid;grid-template-columns:1.15fr 1fr;gap:20px;margin-top:20px}
.box{background:#fff;border:1px solid #EFE4CE;border-radius:16px;padding:16px 18px}
.box h3{font:700 16px/1.3 "El Messiri";margin:0 0 9px}
.li{display:flex;gap:9px;align-items:flex-start;padding:6.500px 0;border-bottom:1px solid #F3EBDB;font-size:12.500px;line-height:1.55}
.li:last-child{border-bottom:0}
.li .ck{width:18px;height:18px;border-radius:50%;background:#E8F0D6;color:#4A6621;display:grid;place-items:center;flex:none;margin-top:1px}
.li .dv{width:28px;height:28px;border-radius:9px;background:#FBEFD2;color:#8A5A1A;display:grid;place-items:center;flex:none}
.li small{display:block;color:#7A685C;font-size:11px}
.fine{margin-top:16px;font-size:11.500px;color:#6B574B;background:#FBF3DF;border:1px solid #F0E0B8;border-radius:13px;padding:11px 14px;line-height:1.75;display:flex;gap:10px}

/* الفاتورة — أبيض وأسود فقط */
.page.fx{background:#fff;color:#000;padding:38px 52px 28px;font-size:12.5px}
.fx-top{display:flex;justify-content:space-between;align-items:flex-end;padding-bottom:13px;border-bottom:2.5px solid #000;flex:none}
.fx-title{font:700 42px/1 "El Messiri"}
.fx-sub{font-size:12px;margin-top:9px;color:#222}
.fx-meta{font-size:11.5px;line-height:1.95}
.fx-meta span{color:#444;display:inline-block;min-width:52px}
.fx-meta b{font-weight:600}
.fx-to{display:flex;gap:56px;padding:9px 0 11px;flex:none}
.fx-to span{display:block;font-size:10.5px;color:#444;line-height:1.5}
.fx-to b{font-size:14.5px;font-weight:600;line-height:1.5}
.fx-to i{font-style:normal;font-size:12px;color:#222;margin-inline-start:6px}
table.fx-t{width:100%;border-collapse:collapse;flex:none}
.fx-t th{font-size:10.800px;font-weight:600;padding:6px 8px;border-top:1.5px solid #000;border-bottom:1.5px solid #000;text-align:start;white-space:nowrap}
.fx-t td{padding:4px 8px;border-bottom:.75px solid #9A9A9A;vertical-align:middle}
.fx-t tr.g td{font-weight:700;font-size:11.500px;padding:8px 2px 4px;border-bottom:1px solid #000}
.fx-t .c{text-align:center}.fx-t .e{text-align:left}
.fx-t td.no{width:20px;color:#333;font-size:11px;padding-inline:2px 4px}
.fx-t td.i{width:36px;padding-inline:2px 6px}
.fx-ib{width:28px;height:28px;border:1px solid #000;border-radius:7px;display:grid;place-items:center}
.fx-t td b{font-weight:600;font-size:12.600px;display:block;line-height:1.38}
.fx-t td p{margin:0;font-size:10.500px;color:#333;line-height:1.42}
.fx-t td.q{width:50px}.fx-t td.u{width:78px}.fx-t td.s{width:88px;font-weight:600}
.fxn{direction:ltr;unicode-bidi:isolate;font-variant-numeric:tabular-nums;white-space:nowrap;display:inline-block}
.fx-bot{display:flex;gap:30px;margin-top:12px;align-items:flex-start;flex:none}
.fx-notes{flex:1;min-width:0;font-size:11.200px;line-height:1.62}
.fx-notes h4{font:700 14px/1.3 "El Messiri";margin:0 0 5px}
.fx-notes div{display:flex;gap:7px}.fx-notes div::before{content:"";width:4px;height:4px;background:#000;border-radius:50%;flex:none;margin-top:7px}
.fx-sum{width:268px;flex:none;border:1.5px solid #000}
.fx-sum div{display:flex;justify-content:space-between;align-items:baseline;padding:5px 12px;border-bottom:.75px solid #9A9A9A;font-size:12px}
.fx-sum .tot{background:#000;color:#fff;font-weight:700;font-size:14px;padding:7px 12px;border:0}
.fx-sum .tot .fxn{font-size:19px}
.fx-words{margin-top:11px;font-size:12px;border:1px dashed #000;padding:6px 12px;flex:none}
.fx-words span{color:#444;margin-inline-end:6px}
.fx-sign{display:flex;justify-content:space-between;margin-top:auto;padding:4px 0 12px;flex:none}
.fx-sign div{width:210px;font-size:11.500px}
.fx-sign i{display:block;border-bottom:1px solid #000;height:30px}
.fx-sign small{display:block;font-size:10px;color:#444;margin-top:4px}
.page.fx .pg-f{margin-top:0;color:#000;border-top:1px solid #000}
${lockCss}
`;

function lattice() {
  // شبكة تقطيع البقلاوة — خلفية الغلاف
  const W = 794, H = 1123, dx = 64, dy = 40;
  let d = '';
  for (let x = -H; x < W + H; x += dx) { d += `M${x} 0 L${x + H * dx / dy / 2} ${H} `; d += `M${x} 0 L${x - H * dx / dy / 2} ${H} `; }
  const fills = [[3, 4], [9, 7], [5, 13], [10, 19], [2, 22], [7, 25]].map(([i, j]) => { const cx = i * dx + (j % 2 ? dx / 2 : 0) - 16, cy = j * dy; return `<path d="M${cx} ${cy - dy} L${cx + dx / 2} ${cy} L${cx} ${cy + dy} L${cx - dx / 2} ${cy} Z" fill="#33201570"/>`; }).join('');
  return `<svg class="pat" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><defs><radialGradient id="cvg" cx="50%" cy="40%" r="62%"><stop offset="0" stop-color="#2A1810" stop-opacity="1"/><stop offset=".55" stop-color="#2A1810" stop-opacity=".86"/><stop offset="1" stop-color="#2A1810" stop-opacity=".25"/></radialGradient></defs>
  ${fills}<path d="${d}" stroke="#3E271B" stroke-width="1" fill="none"/><rect width="${W}" height="${H}" fill="url(#cvg)"/></svg>`;
}

async function buildOffer({ browser, ROOT, OUT, screens }) {
  const SC = Object.fromEntries(screens.map(s => [s.id, s]));

  // 1) قياس مواضع العناصر داخل كل شاشة (للعلامات المرقمة والتكبير)
  const geom = {};
  for (const p of PAGES) {
    const s = SC[p.id];
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h } });
    await page.goto('file://' + path.join(OUT, 'screens', s.id + '.html'));
    await page.evaluate(() => document.fonts.ready);
    const sels = [...(p.marks || []).map(m => m[0]), ...(p.zoom ? [p.zoom.sel] : [])];
    geom[p.id] = await page.evaluate((sels) => sels.map(sel => { const el = document.querySelector(sel); if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }), sels);
    geom[p.id].forEach((g, i) => { if (!g) console.log(`   !! لم يُعثر على العنصر: ${p.id} → ${sels[i]}`); });
    await page.close();
  }

  const shot = (id, scale) => { const s = SC[id]; return `<div class="shot" style="width:${(s.w * scale).toFixed(1)}px;height:${(s.h * scale).toFixed(1)}px"><iframe src="screens/${id}.html" scrolling="no" style="width:${s.w}px;height:${s.h}px;transform:scale(${scale})"></iframe></div>`; };
  // موضع العلامة: tr/tl داخل الزاوية، TR/TL على الزاوية من الخارج، ro يمين العنصر عند سطره الأول، ml منتصف الحافة اليسرى
  const PLACE = {
    tr: g => [g.r - 4, g.t + 4], tl: g => [g.l + 4, g.t + 4],
    TR: g => [g.r + 3, g.t - 3], TL: g => [g.l - 3, g.t - 3],
    ro: g => [g.r + 12, g.t + 5], ml: g => [g.l - 6, (g.t + g.b) / 2],
  };
  const marksHtml = (p, scale, pad) => `<div class="mkl" style="left:${pad}px;top:${pad}px">${(p.marks || []).map(([sel, place, dx = 0, dy = 0], i) => { const g0 = geom[p.id][i]; if (!g0) return ''; const g = { l: g0.l * scale, r: g0.r * scale, t: g0.t * scale, b: g0.b * scale }; const [cx, cy] = PLACE[place](g); return `<span class="mk" style="left:${(cx + dx - 10).toFixed(1)}px;top:${(cy + dy - 10).toFixed(1)}px">${i + 1}</span>`; }).join('')}</div>`;
  const monitor = (p, scale = (690 - 16) / 1280, sm = '') => `<div class="wrap"><div class="mon-b ${sm}">${shot(p.id, scale)}${sm ? '' : marksHtml(p, scale, 8)}</div><div class="mon-neck ${sm}"></div><div class="mon-foot ${sm}"></div></div>`;
  const stationF = (p, scale = p.scale, sm = '') => `<div class="wrap"><div class="stn ${sm}">${shot(p.id, scale)}${sm ? '' : marksHtml(p, scale, 11)}<div class="stn-chin"><span>SCAN</span><span class="scanwin"></span><span>SCAN</span></div></div></div>`;
  const phoneF = (id, scale, sm = '') => `<div class="phn ${sm}"><span class="isl"></span>${shot(id, scale)}</div>`;
  const zoomHtml = (p) => {
    if (!p.zoom) return ''; const g = geom[p.id][(p.marks || []).length]; if (!g) return '';
    const z = p.zoom, s = SC[p.id], w = (g.r - g.l), full = g.b - g.t, h = Math.min(z.h || full, full);
    return `<div class="zoom"><div class="shot" style="width:${(w * z.scale).toFixed(1)}px;height:${(h * z.scale).toFixed(1)}px"><iframe src="screens/${p.id}.html" scrolling="no" style="width:${s.w}px;height:${s.h}px;transform:scale(${z.scale});left:${(-g.l * z.scale).toFixed(1)}px;top:${(-g.t * z.scale).toFixed(1)}px"></iframe>${h < full - 4 ? '<span class="fade"></span>' : ''}</div><div class="cap">${icon('search', 13)}تكبير: ${z.cap}</div></div>`;
  };
  const notes = (p) => `<div class="notes" style="grid-template-columns:repeat(${p.zoom && !p.zoom.wide ? 1 : (p.cols || 2)},minmax(0,1fr))">${p.notes.map(([t, d], i) => `<div class="nt"><span class="mk">${i + 1}</span><div><b>${t}</b><p>${d}</p></div></div>`).join('')}</div>`;

  // بيانات الفاتورة (ملف محلي خارج المستودع). إن لم يوجد يُبنى العرض بدون صفحة الفاتورة
  const invFile = path.join(ROOT, 'invoice.local.json');
  const INV = fs.existsSync(invFile) ? JSON.parse(fs.readFileSync(invFile, 'utf8')) : null;
  let pn = 0;
  const TOTAL = PAGES.length + 6 + (INV ? 1 : 0);
  const hdr = () => `<div class="pg-h"><span class="m">${mark()}</span><span class="n">الفردوس</span><span class="r">عرض منظومة إدارة المبيعات والإنتاج</span></div>`;
  const ftr = () => `<div class="pg-f"><span>حلويات الفردوس — مصراتة</span><span class="pn">${String(pn).padStart(2, '0')} / ${String(TOTAL).padStart(2, '0')}</span></div>`;
  const pageWrap = (inner, cls = '') => { pn++; return `<section class="page ${cls}">${hdr()}${inner}${ftr()}</section>`; };
  const titleBlock = (kick, title, lead) => `<div class="kick"><span class="dia"></span><span class="no">${String(pn + 1).padStart(2, '0')}</span>${kick}</div><h1 class="t">${title}</h1><p class="lead">${lead}</p>`;

  // ---------- الغلاف ----------
  pn++;
  const cover = `<section class="page cover">${lattice()}<div class="in">
    <div class="cv-top"><span>${INV ? 'عرض فني ومالي' : 'عرض فني'}</span><span>ديسمبر 2026</span></div>
    <div class="cv-logo"><div class="m">${mark({ side2: '#7C4A0E' })}</div><div class="k">حلويات</div><div class="n">الفردوس</div><div class="l">ALFERDOOS SWEETS</div></div>
    <div class="cv-title"><div class="rule"></div><h1>منظومة إدارة المبيعات والإنتاج</h1><p>نقطة بيع بالباركود · أجهزة تجهيز خلف الفترينة · إنتاج يومي وتالف · مشتريات ومواد خام · حضور الموظفين بالبصمة · متابعة من الهاتف</p></div>
    <div class="cv-bot"><div><div class="l">مقدَّم إلى</div><div class="v">حلويات الفردوس</div></div><div style="text-align:left"><div class="l">المدينة</div><div class="v">مصراتة، ليبيا</div></div></div>
  </div></section>`;

  // ---------- الهوية ----------
  const lock = (dark, s) => `<div class="fd-lock" style="--s:${s}"><div class="fd-lock-m">${mark(dark ? { side2: '#7C4A0E' } : {})}</div><div class="fd-lock-t"><div class="fd-k" style="color:${dark ? '#E0A234' : '#8A5A1A'}">حلويات</div><div class="fd-n" style="color:${dark ? '#FFF6E2' : '#24150F'}">الفردوس</div><div class="fd-l" style="color:${dark ? '#BCA596' : '#7A5B4B'}">ALFERDOOS SWEETS</div></div></div>`;
  const brand = pageWrap(`${titleBlock('الهوية البصرية', 'شعار مقترح لحلويات الفردوس', 'شعار مبدئي صُمِّم خصيصاً لهذا العرض، ويظهر على الفواتير والملصقات وشاشات المنظومة. يمكن تعديله أو استبداله بشعاركم الحالي.')}
    <div class="brand-hero">${lock(false, 1.65)}</div>
    <div class="vars">
      <div class="var" style="background:#2A1810;border-color:#2A1810">${lock(true, .92)}<span class="c" style="color:#A8917F">على الخلفية الداكنة</span></div>
      <div class="var" style="background:#fff"><div style="display:flex;flex-direction:column;align-items:center;gap:7px"><span style="width:58px;display:block;line-height:0">${markMono('#111', '#fff')}</span><span style="font:400 30px/1 Rakkas;color:#111">الفردوس</span></div><span class="c">لون واحد — للملصقات والفواتير</span></div>
      <div class="var" style="background:#FBEFD2;border-color:#F2E2B8"><div style="width:84px;height:84px;border-radius:22px;background:#2A1810;display:grid;place-items:center"><span style="width:58px;display:block;line-height:0">${mark({ side2: '#7C4A0E' })}</span></div><span class="c">أيقونة المنظومة</span></div>
    </div>
    <div class="h2">فكرة الشعار</div>
    <div class="idea"><div><b>قطعة البقلاوة</b>الشكل المعيَّن لقطعة البقلاوة، أشهر ما في الفترينة، بطبقاتها الظاهرة من الجانب.</div><div><b>اللوزة</b>اللوزة التي تتوسط القطعة مرسومة على هيئة ورقة شجر، إشارة إلى معنى «الفردوس».</div><div><b>الاسم</b>كتابة عربية بروح لافتات المحلات المعروفة، واضحة من بعيد وعلى الملصق الصغير.</div></div>
    <div class="h2">الألوان</div>
    <div class="sw-row">
      <div class="swt" style="background:#E0A234;color:#2A1810"><b>عسل</b><span>#E0A234</span></div>
      <div class="swt" style="background:#B8771A;color:#fff"><b>كراميل</b><span>#B8771A</span></div>
      <div class="swt" style="background:#2A1810;color:#FFF6E2"><b>كاكاو</b><span>#2A1810</span></div>
      <div class="swt" style="background:#FFF6E2;color:#2A1810;box-shadow:inset 0 0 0 1px #EADFC9"><b>لوز</b><span>#FFF6E2</span></div>
      <div class="swt" style="background:#5E7F2B;color:#fff"><b>فستق</b><span>#5E7F2B</span></div>
    </div>`);

  // ---------- كيف تعمل ----------
  const step = (n, ic, t, d, last) => `<div class="step"><div class="sic">${ic}<span class="n">${n}</span></div>${last ? '' : `<span class="ar"><i></i>${icon('chevL', 18)}</span>`}<b>${t}</b><p>${d}</p></div>`;
  const node = (cls, x, y, w, ic, t, d) => `<div class="node ${cls}" style="left:${x}px;top:${y}px;width:${w}px"><span class="ni">${icon(ic, 20)}</span><div><b>${t}</b><span>${d}</span></div></div>`;
  const how = pageWrap(`${titleBlock('نظرة عامة', 'كيف تعمل المنظومة', 'من لحظة اختيار الزبون للقطع من الفترينة إلى وصول الحركة لهاتف صاحب المحل — أربع خطوات دون أي كتابة يدوية عند الكاشير.')}
    <div class="steps">
      ${step(1, `<span style="width:40px;display:block;line-height:0">${sweet('slice-cheese')}</span>`, 'الزبون يختار', 'يختار من الفترينة، والموظف يضع القطع في الصندوق.')}
      ${step(2, icon('tag', 30), 'جهاز التجهيز يطبع الملصق', 'يختار الموظف الأصناف (ويكتب الوزن إن وُجد) فيخرج ملصق واحد للصندوق.')}
      ${step(3, icon('scan', 30), 'الكاشير يقرأ الباركود', 'تظهر محتويات الصندوق وسعره فوراً، ويدفع الزبون.')}
      ${step(4, icon('phone', 30), 'كل شيء يُسجَّل', 'يُخصم المباع من الفترينة وتظهر الحركة في التقارير وعلى هاتف صاحب المحل.', true)}
    </div>
    <div class="h2" style="margin-top:40px">الأجهزة وطريقة الربط</div>
    <div class="net">
      <svg class="ln" viewBox="0 0 690 290"><g fill="none" stroke="#C9B48E" stroke-width="1.6"><path d="M345 100 V160"/><path d="M186 160 H504"/><path d="M186 160 V200"/><path d="M504 160 V200"/><path d="M458 62 H502"/></g><path d="M188 62 H232" fill="none" stroke="#C9B48E" stroke-width="1.6" stroke-dasharray="4 4"/>
        <g fill="#C9B48E"><circle cx="345" cy="160" r="4"/><circle cx="186" cy="160" r="3"/><circle cx="504" cy="160" r="3"/></g></svg>
      ${node('hub', 232, 24, 226, 'scan', 'الجهاز الرئيسي · الكاشير', 'كمبيوتر ويندوز · طابعة فواتير · قارئ باركود')}
      ${node('', 502, 27, 188, 'finger', 'جهاز البصمة ZKT', 'حضور وانصراف الموظفين')}
      ${node('', 0, 27, 188, 'phone', 'هاتف صاحب المحل', 'صفحة متابعة من أي مكان')}
      ${node('', 66, 200, 240, 'tag', 'جهاز التجهيز 1', 'جهاز ويندوز صغير بشاشة لمس · طابعة ملصقات')}
      ${node('', 384, 200, 240, 'tag', 'جهاز التجهيز 2', 'جهاز ويندوز صغير بشاشة لمس · طابعة ملصقات')}
      <span class="lnl" style="left:313px;top:122px">كابل شبكة</span><span class="lnl" style="left:188px;top:41px;width:44px;text-align:center;padding:0">إنترنت</span><span class="lnl" style="left:458px;top:41px;width:44px;text-align:center;padding:0">شبكة</span>
    </div>
    <div class="fine" style="margin-top:10px">${icon('link', 17)}<span>الأجهزة الثلاثة مربوطة بكابل شبكة داخل المحل، فالملصق المطبوع خلف الفترينة يصل إلى الكاشير في اللحظة نفسها. الميزان عادي وغير مربوط بأي جهاز.</span></div>`);

  // ---------- صفحات الشاشات ----------
  const screenPage = (p) => pageWrap(`${titleBlock(p.kick, p.title, p.lead)}
    <div class="stage">${p.frame === 'station' ? stationF(p) : monitor(p)}</div>
    <div class="below">${notes(p)}${p.zoom && p.zoom.wide ? '' : zoomHtml(p)}</div>${p.zoom && p.zoom.wide ? `<div class="zoomw">${zoomHtml(p)}</div>` : ''}`);

  // صفحة الملصق
  const labelPage = () => {
    const p = { id: 'st-printed', marks: [] };
    const parts = [['.lh', 'رقم الصندوق واسم المحل', 'رقم متسلسل لكل صندوق يسهّل الرجوع إليه.'], ['table', 'الأصناف بكمياتها وأوزانها', 'القطع بالعدد، والبقلاوة والحلو بالوزن والسعر.'], ['.lt', 'الإجمالي', 'يراه الزبون قبل أن يصل إلى الكاشير.'], ['.bc', 'باركود واحد للصندوق كله', 'يُقرأ مرة واحدة فقط — بعد الدفع لا يُقبل مرة ثانية.'], ['.lf', 'من جهّزه ومتى', 'اسم الموظف، رقم الجهاز، التاريخ والوقت.']];
    return pageWrap(`${titleBlock('جهاز التجهيز · الملصق', 'ملصق واحد لكل صندوق', 'مهما تنوعت القطع داخل الصندوق، يخرج ملصق واحد يحمل كل الأصناف وباركوداً واحداً يقرؤه الكاشير.')}
    <div class="stage">${stationF(p, 0.47)}</div>
    <div class="h2">ماذا يحمل الملصق؟</div>
    <div class="lab-row">
      <div class="lab-wrap" id="labwrap">${label()}</div>
      <div class="notes" id="labnotes" style="position:relative">${parts.map(([sel, t, d], i) => `<div class="nt" data-at="${sel}"><span class="mk">${i + 1}</span><div><b>${t}</b><p>${d}</p></div></div>`).join('')}</div>
    </div>
    <div class="fine">${icon('lock', 17)}<span>كل ملصق يُطبع يُسجَّل في المنظومة. الصندوق الذي لم يصل إلى الكاشير يبقى ظاهراً في قائمة «بانتظار الدفع»، فلا يخرج صندوق من المحل دون حساب.</span></div>`);
  };

  // صفحة الهواتف
  const phonesPage = () => pageWrap(`${titleBlock('صاحب المحل · من الهاتف', 'متابعة المحل من أي مكان', 'رابط خاص بصاحب المحل يفتح من أي هاتف — دون تنزيل تطبيق — ويعرض المبيعات والحركات وحضور الموظفين أولاً بأول.')}
    <div class="phones">
      ${[['ph-home', 'المبيعات والحركات', 'مبيعات اليوم لحظة بلحظة، وكل فاتورة وتالف ومشتريات فور تسجيلها.'], ['ph-att', 'حضور وانصراف الموظفين', 'من حضر، من تأخر، ومن غاب — كما سجّلها جهاز البصمة.'], ['ph-acc', 'الحسابات', 'المبيعات والمشتريات والتالف، وطرق الدفع، لليوم أو الأسبوع أو الشهر.']].map(([id, t, d]) => `<div class="pc">${phoneF(id, 198 / 390)}<b>${t}</b><p>${d}</p></div>`).join('')}
    </div>
    <div class="fine" style="margin-top:24px">${icon('wifi', 17)}<span>صفحة المتابعة محمية بكلمة سر خاصة بصاحب المحل، وتحتاج إلى اتصال إنترنت في المحل لتتحدّث البيانات. أجهزة المحل نفسها تعمل عبر الشبكة الداخلية حتى لو انقطع الإنترنت.</span></div>`);

  // صفحة الملخص
  const li = (t) => `<div class="li"><span class="ck">${icon('check', 12, 'stroke-width="3"')}</span><span>${t}</span></div>`;
  const dv = (ic, t, d) => `<div class="li" style="align-items:center"><span class="dv">${icon(ic, 17)}</span><span>${t}<small>${d}</small></span></div>`;
  const summary = () => pageWrap(`${titleBlock('الخلاصة', 'ما تشمله المنظومة', 'منظومة واحدة تجمع البيع والمصنع والمخزن والموظفين، مصمَّمة على طريقة عمل حلويات الفردوس.')}
    <div class="family"><div style="z-index:2;margin-right:-44px">${phoneF('ph-home', 0.27, 'sm')}</div><div>${monitor({ id: 'pc-home' }, 0.33, 'sm')}</div><div style="z-index:2;margin-left:-64px">${stationF({ id: 'st-pick' }, 0.225, 'sm')}</div></div>
    <div class="sum">
      <div class="box"><h3>البرنامج</h3>
        ${['نقطة بيع بالباركود على الجهاز الرئيسي', 'جهازا تجهيز خلف الفترينة مع طباعة الملصقات', 'الأصناف بالقطعة، كيكة كاملة بأحجامها، وبالوزن', 'تسجيل الإنتاج اليومي وتواريخ الصلاحية', 'التالف بمحاضر واعتماد المدير', 'المشتريات ومخزون المواد الخام والمورّدون', 'الحضور والانصراف من جهاز البصمة ZKT', 'تقارير المبيعات والحسابات', 'صفحة متابعة لصاحب المحل من الهاتف', 'صلاحيات لكل مستخدم: كاشير، موظف تجهيز، مدير'].map(li).join('')}
      </div>
      <div class="box"><h3>الأجهزة</h3>
        ${dv('scan', 'الجهاز الرئيسي', 'كمبيوتر ويندوز + طابعة فواتير + قارئ باركود')}
        ${dv('tag', 'جهازا التجهيز (2)', 'جهاز ويندوز صغير بشاشة لمس + طابعة ملصقات لكل جهاز')}
        ${dv('link', 'الشبكة', 'ربط الأجهزة الثلاثة بكابل شبكة')}
        ${dv('scale', 'الميزان', 'ميزان عادي — غير مربوط')}
        ${dv('finger', 'جهاز البصمة', 'ZKT مربوط بالمنظومة')}
        ${dv('wifi', 'الإنترنت', 'لصفحة المتابعة من الهاتف')}
      </div>
    </div>
    <div class="fine">${icon('alert', 17)}<span>الأصناف والأسعار وأسماء الموظفين الظاهرة في صور هذا العرض أمثلة للتوضيح فقط؛ تُدخَل بيانات المحل الحقيقية عند التركيب. الشعار والألوان اقتراح أولي قابل للتعديل.</span></div>`);

  // صفحة الفاتورة — أبيض وأسود
  const invoicePage = (inv, solo = false) => {
    if (!solo) pn++;
    const nf = (n) => Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 3 });
    const N = (n) => `<span class="fxn">${nf(n)}</span>`;
    const line = (it) => it.lump ? it.price : it.qty * it.price;
    let no = 0;
    const rows = inv.groups.map(g => `<tr class="g"><td colspan="6">${g.title}</td></tr>` + g.items.map(it => `<tr><td class="no"><span class="fxn">${++no}</span></td><td class="i"><span class="fx-ib">${icon(it.icon, 19, 'stroke-width="1.6"')}</span></td><td><b>${it.name}</b><p>${it.desc}</p></td><td class="c q">${it.lump ? '—' : `${N(it.qty)}${it.unit ? ' ' + it.unit : ''}`}</td><td class="c u">${it.lump ? '—' : N(it.price)}</td><td class="e s">${N(line(it))}</td></tr>`).join('')).join('');
    const subs = inv.groups.map(g => [g.title, g.items.reduce((s, it) => s + line(it), 0)]);
    const total = subs.reduce((s, x) => s + x[1], 0);
    const words = (inv.words || {})[String(total)];
    if (!words) console.log(`   !! الفاتورة: لا يوجد تفقيط للإجمالي ${total}`);
    if (!solo) console.log(`   الفاتورة: ${subs.map(x => x[0] + ' ' + nf(x[1])).join(' · ')} · الإجمالي ${nf(total)}`);
    return `<section class="page fx">
    <div class="fx-top"><div><div class="fx-title">فاتورة</div><div class="fx-sub">عرض سعر · منظومة إدارة المبيعات والإنتاج</div></div>
      <div class="fx-meta"><div><span>التاريخ</span><b class="fxn">${inv.date}</b></div><div><span>العملة</span><b>دينار ليبي (د.ل)</b></div></div></div>
    <div class="fx-to"><div><span>السادة</span><b>${inv.client}</b><i>${inv.city}</i></div><div><span>البيان</span><b>${inv.subject}</b></div></div>
    <table class="fx-t"><thead><tr><th class="c">م</th><th colspan="2">الصنف ووظيفته</th><th class="c">العدد</th><th class="c">سعر الوحدة</th><th class="e">الإجمالي (د.ل)</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="fx-bot">
      <div class="fx-notes"><h4>ملاحظات</h4>${inv.notes.map(n => `<div><span>${n}</span></div>`).join('')}</div>
      <div class="fx-sum">${subs.map(([t, v]) => `<div><span>${t}</span>${N(v)}</div>`).join('')}<div class="tot"><span>الإجمالي</span><span>${N(total)} د.ل</span></div></div>
    </div>
    ${words ? `<div class="fx-words"><span>المبلغ كتابةً:</span>فقط ${words} لا غير.</div>` : ''}
    <div class="fx-sign"><div>مقدّم العرض<i></i><small>الاسم والتوقيع</small></div><div>العميل — ${inv.client}<i></i><small>الاسم والتوقيع والختم</small></div></div>
    <div class="pg-f"><span>${inv.client} — ${inv.city.split('،')[0]}</span>${solo ? '' : `<span class="pn">${String(pn).padStart(2, '0')} / ${String(TOTAL).padStart(2, '0')}</span>`}</div>
  </section>`;
  };

  const body = [cover, brand, how, screenPage(PAGES[0]), screenPage(PAGES[1]), labelPage(), ...PAGES.slice(2).map(screenPage), phonesPage(), summary(), ...(INV ? [invoicePage(INV)] : [])].join('\n');
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>عرض منظومة حلويات الفردوس</title>
<link rel="stylesheet" href="assets/fonts.css"><link rel="stylesheet" href="assets/app.css"><style>${css}</style></head><body>${body}</body></html>`;
  fs.writeFileSync(path.join(OUT, 'offer.html'), html);

  // 2) الطباعة إلى PDF
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto('file://' + path.join(OUT, 'offer.html'), { waitUntil: 'load' });
  for (const f of page.frames()) await f.evaluate(() => document.fonts.ready).catch(() => {});
  // علامات الملصق: رقم على حافة الملصق مقابل كل جزء، والملاحظة بمحاذاته
  await page.evaluate(() => {
    const wrap = document.getElementById('labwrap'), notes = document.getElementById('labnotes'); if (!wrap) return;
    const wr = wrap.getBoundingClientRect(); let prevBottom = 0;
    notes.querySelectorAll('[data-at]').forEach((n, i) => {
      const el = wrap.querySelector(n.dataset.at); if (!el) return;
      const r = el.getBoundingClientRect(); const cy = r.top - wr.top + r.height / 2;
      const m = document.createElement('i'); m.className = 'ldr'; m.style.top = cy + 'px'; wrap.appendChild(m);
      const top = Math.max(cy - 12, prevBottom + 8); n.style.top = top + 'px'; prevBottom = top + n.getBoundingClientRect().height;
    });
    notes.style.height = Math.max(prevBottom, wr.height) + 'px';
  });
  // فحص: هل محتوى أي صفحة يتجاوز ارتفاعها؟
  const over = await page.evaluate(() => [...document.querySelectorAll('.page')].map((p, i) => { const pr = p.getBoundingClientRect(); let max = 0; p.querySelectorAll(':scope > *:not(.pat)').forEach(c => { const r = c.getBoundingClientRect(); max = Math.max(max, r.bottom - pr.top); }); const f = p.querySelector(p.classList.contains('fx') ? '.fx-sign' : '.pg-f'); const prev = f && f.previousElementSibling; const gap = f && prev ? f.getBoundingClientRect().top - prev.getBoundingClientRect().bottom : 99; return { i: i + 1, h: Math.round(pr.height), max: Math.round(max), gap: Math.round(gap) }; }).filter(x => x.max > x.h + 1 || x.gap < 6));
  over.forEach(o => console.log(`   !! صفحة ${o.i}: المحتوى ${o.max}px من ${o.h}px · الفراغ قبل التذييل ${o.gap}px`));
  await page.pdf({ path: path.join(OUT, 'firdaws-offer.pdf'), width: '210mm', height: '297mm', printBackground: true, preferCSSPageSize: true });
  await page.close();
  console.log('PDF ← out/firdaws-offer.pdf' + (errs.length ? '  !! ' + errs.join(' | ') : ''));

  // 3) الفاتورة وحدها في ملف مستقل (بدون ترقيم صفحات العرض)
  if (INV) {
    const head = html.slice(0, html.indexOf('<body>')).replace('<title>عرض منظومة حلويات الفردوس</title>', `<title>فاتورة — ${INV.client}</title>`);
    fs.writeFileSync(path.join(OUT, 'invoice.html'), `${head}<body>${invoicePage(INV, true)}</body></html>`);
    const ip = await browser.newPage({ viewport: { width: 794, height: 1123 } });
    await ip.goto('file://' + path.join(OUT, 'invoice.html'), { waitUntil: 'load' });
    await ip.evaluate(() => document.fonts.ready);
    await ip.pdf({ path: path.join(OUT, 'firdaws-invoice.pdf'), width: '210mm', height: '297mm', printBackground: true, preferCSSPageSize: true });
    await ip.close();
    console.log('PDF ← out/firdaws-invoice.pdf');
  }
}
module.exports = { buildOffer };
