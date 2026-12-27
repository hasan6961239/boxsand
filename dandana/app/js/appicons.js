// The app's icons to choose from (iPhone app). The big pictures are in the
// native project (Assets.xcassets/Icon-<id>.appiconset), the small ones here
// in icons/app/<id>.webp.
export const ICONS = [
  { name: 'آلات', icons: [['oud', 'العود'], ['rosette', 'زخرفة العود'], ['qanun', 'القانون'], ['darbuka', 'الدربوكة'], ['nay', 'الناي'], ['riq', 'الرق'], ['strings', 'الأوتار'], ['piano', 'البيانو']] },
  { name: 'نغمات وموجات', icons: [['bars', 'أعمدة الصوت'], ['circlewave', 'الدائرة النابضة'], ['ribbon', 'شريط النغمة'], ['sines', 'موجات البحر'], ['ripples', 'نقطة وصداها'], ['clef', 'مفتاح صول'], ['playwave', 'موجة التشغيل'], ['ladder', 'سلّم الألوان']] },
  { name: 'سماعات وأسطوانات', icons: [['headphones', 'السماعات'], ['vinyl', 'الأسطوانة'], ['cassette', 'الكاسيت'], ['sleeve', 'الغلاف والأسطوانة'], ['radio', 'راديو زمان'], ['gramophone', 'الجرامافون'], ['mic', 'ميكروفون الطرب']] },
  { name: 'خط عربي', icons: [['ruqaa', 'دندنة ذهبية'], ['nastaliq', 'حبر على ورق'], ['rakkas', 'ملصق سينما'], ['pop', 'دندنة بوب'], ['kufi', 'كوفي هندسي'], ['pixel', 'لعبة قديمة'], ['ringtext', 'دائرة الدندنة'], ['noon', 'نون ونقطتها نغمة'], ['bigdal', 'دال'], ['stack', 'دن دن دن'], ['ink', 'دندنة عصرية']] },
  { name: 'ليبي', icons: [['flag', 'علم وهلال'], ['desert', 'صحراء ونخلة'], ['leptis', 'لبدة'], ['carpet', 'مرقوم ليبي'], ['tea', 'شاهي بالرغوة'], ['ghadames', 'غدامس'], ['tripoli', 'بحر طرابلس']] },
  { name: 'ليل ونجوم', icons: [['crescent', 'هلال ونغمة'], ['constellation', 'نجوم النغمة'], ['phases', 'أوجه القمر'], ['shooting', 'شهاب على السلّم'], ['aurora', 'شفق'], ['eclipse', 'كسوف']] },
  { name: 'زجاج ونيون', icons: [['neonnote', 'نغمة نيون'], ['neontext', 'لوحة نيون'], ['glassplay', 'زجاج'], ['glasstiles', 'ألواح زجاج'], ['chrome', 'كروم سائل'], ['mesh', 'هولوغرام'], ['synth', 'غروب الثمانينات']] },
  { name: 'بسيط', icons: [['white', 'أبيض'], ['black', 'أسود'], ['split', 'نصفين'], ['dot', 'نقطة'], ['staff', 'خمسة سطور'], ['arc', 'أقواس'], ['playgrad', 'تشغيل'], ['heart', 'قلب يغني']] },
  { name: 'مناسبات', icons: [['ramadan', 'فانوس رمضان'], ['eid', 'عيد سعيد'], ['adha', 'خروف العيد'], ['independence', 'عيد الاستقلال'], ['mawlid', 'المولد'], ['newyear', 'سنة جديدة']] },
];

export const thumb = (id) => (id ? `icons/app/${id}.webp` : 'icons/icon-192.png');
