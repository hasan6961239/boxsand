// Every feature and its switch, in one list. The settings pages and «خيارات
// المطوّر» are both drawn from it, so a feature that isn't here has no switch:
// add new ones here, with `since` = the version they first appear in.

/**
 * key: name in lib.settings. opts: a choice instead of a switch. range: [from, to, unit],
 * a number. needs: the switch it belongs to (hidden while that one is off). ios: only in the iPhone app.
 */
export const GROUPS = [
  { id: 'home', name: 'الرئيسية', icon: 'home', items: [
    { key: 'homeHello', label: 'التحية', sub: 'صباح الخير، مساء الخير، سهرة طرب' },
    { key: 'helloArt', label: 'صورة متحركة بجنب التحية', sub: 'شمس الصبح، المغرب، القمر', since: '2.0.0' },
    { key: 'homeQuick', label: 'الأزرار الثلاثة', sub: 'عشوائي، على ذوقي، ريلز' },
    { key: 'homeRecent', label: 'استمعت مؤخراً' },
    { key: 'homeTaste', label: 'اكتشف على ذوقك' },
    { key: 'homeTop', label: 'الأكثر استماعاً' },
    { key: 'homeArtists', label: 'فنانينك' },
    { key: 'homeAdded', label: 'أُضيفت حديثاً' },
    { key: 'homePlaylists', label: 'قوائمك' },
    { key: 'homeStations', label: 'محطاتك' },
  ] },
  { id: 'occasions', name: 'المناسبات', icon: 'sparkle', items: [
    { key: 'occasions', label: 'المناسبات', sub: 'صورة وتحية في أيامها', since: '2.0.0' },
    { key: 'occTint', label: 'ألوان المناسبة', sub: 'تلوين خفيف على الثيم', needs: 'occasions', since: '2.0.0' },
    { key: 'occRamadan', label: 'رمضان', needs: 'occasions', since: '2.0.0' },
    { key: 'occEid', label: 'عيد الفطر وعيد الأضحى', needs: 'occasions', since: '2.0.0' },
    { key: 'occHijri', label: 'المولد ورأس السنة الهجرية', needs: 'occasions', since: '2.0.0' },
    { key: 'occNational', label: 'أعياد ليبيا', sub: '17 فبراير، العمال، يوم الشهيد، التحرير، الاستقلال', needs: 'occasions', since: '2.0.0' },
    { key: 'occNewYear', label: 'رأس السنة', needs: 'occasions', since: '2.0.0' },
    { key: 'hijriShift', label: 'تعديل التاريخ الهجري', range: [-2, 2, 'يوم'], needs: 'occasions', since: '2.0.0' },
  ] },
  { id: 'motion', name: 'الحركات', icon: 'wave', items: [
    { key: 'motion', label: 'كل الحركات', sub: 'اطفيها كلها مرة وحدة. ولو «تقليل الحركة» مفعّل في الآيفون تنطفي وحدها', since: '2.0.0' },
    { key: 'mTabs', label: 'حلقة الضوء في التبويبات', sub: 'تتمطط بين التبويبات، وتقدر تسحبها بصبعك', needs: 'motion', since: '2.0.0' },
    { key: 'mTabColors', label: 'لون لكل تبويب', needs: 'mTabs', since: '2.0.0' },
    { key: 'mHeart', label: 'قلب المفضلة ينط', needs: 'motion', since: '2.0.0' },
    { key: 'mDelete', label: 'سلة الحذف تاكل الحروف', needs: 'motion', since: '2.0.0' },
    { key: 'mTide', label: 'موجة التنزيل', sub: 'كل ما التنزيل أسرع تعلى الموجة', needs: 'motion', since: '2.0.0' },
    { key: 'mWait', label: 'حلقة الانتظار', needs: 'motion', since: '2.0.0' },
    { key: 'mTheme', label: 'الثيم يتبدل بدائرة', sub: 'تتوسع من مكان صبعك', needs: 'motion', since: '2.0.0' },
    { key: 'mLabels', label: 'كتابة الأزرار تنط', needs: 'motion', since: '2.0.0' },
    { key: 'mModes', label: 'أقسام المكتبة تنزلق', needs: 'motion', since: '2.0.0' },
    { key: 'mSearch', label: 'خانة البحث تنفتح', needs: 'motion', since: '2.0.0' },
    { key: 'mShare', label: 'المشاركة على قوس', sub: 'الملف، الاسم، الكلمات، الرابط', needs: 'motion', since: '2.0.0' },
    { key: 'mFly', label: 'الغلاف يطير لمكتبتك', sub: 'لما تضيف أغنية لقائمة', needs: 'motion', since: '2.0.0' },
    { key: 'mEmpty', label: 'أسطوانة زعلانة في الصفحات الفاضية', needs: 'motion', since: '2.0.0' },
  ] },
  { id: 'tabs', name: 'التبويبات تحت', icon: 'grip', items: [
    { key: 'tabDiscover', label: 'تنزيل' },
    { key: 'tabReels', label: 'ريلز' },
    { key: 'tabRadio', label: 'راديو' },
  ] },
  { id: 'library', name: 'مكتبتي والبحث', icon: 'library', items: [
    { key: 'nearSearch', label: 'بحث يفهم الغلط', sub: 'حرف أو حرفين غلط، والاسم بالعربي أو بالإنجليزي' },
    { key: 'tabReset', label: 'ضغطتين على «مكتبتي»', sub: 'تمسح البحث وترجع لأول الصفحة' },
    { key: 'libVideos', label: 'قسم الفيديو' },
    { key: 'libArtists', label: 'قسم الفنانين' },
    { key: 'libAlbums', label: 'قسم الألبومات' },
    { key: 'autoArt', label: 'يجيب صورة للأغنية الجديدة', sub: 'لو ما عندهاش صورة' },
    { key: 'autoInbox', label: 'يلقى الأغاني الجديدة وحده', sub: 'اللي تحطها في مجلد دندنة', native: true },
    { key: 'similar', label: 'أغاني مشابهة', sub: 'في قائمة كل أغنية' },
  ] },
  { id: 'play', name: 'التشغيل', icon: 'play', items: [
    { key: 'resumeLast', label: 'يرجع لآخر أغنية', sub: 'لما تفتح دندنة تلقاها وين وقفت' },
    { key: 'videoMode', label: 'صورة الفيديو في المشغّل' },
    { key: 'bgAudio', label: 'الفيديو يكمل كصوت', sub: 'لما تقفل الشاشة' },
    { key: 'sponsorSkip', label: 'يتخطى اللي مش غناء', sub: 'المقدمات والكلام في أغاني يوتيوب' },
    { key: 'mixNew', label: 'أغاني جديدة داخل «على ذوقي»' },
    { key: 'crossfade', label: 'انتقال ناعم بين الأغاني', sub: 'الأغنية تخفت واللي بعدها تدخل عليها', since: '1.9.0', ios: true },
    { key: 'crossfadeSec', label: 'مدة الانتقال', range: [1, 12, 'ثانية'], needs: 'crossfade', since: '1.9.0', ios: true },
    { key: 'npTint', label: 'لون الغلاف ورا المشغّل' },
    { key: 'npSwipe', label: 'السحب يفتح المشغّل ويسكّره' },
    { key: 'npQueue', label: 'زر قائمة الانتظار' },
    { key: 'npSleep', label: 'زر مؤقت النوم' },
    { key: 'npSpeed', label: 'زر السرعة' },
  ] },
  { id: 'car', name: 'السيارة', icon: 'radio', items: [
    { key: 'carButtons', label: 'أزرار السيارة والسماعات', opts: [['tracks', 'الأغنية التالية / السابقة'], ['seek', 'تقديم / ترجيع 10 ثواني']] },
    { key: 'voiceFirst', label: 'الفويس والمكالمات أول', sub: 'الأغنية ما ترجعش لين يكمّل الفويس', ios: true },
    { key: 'quietVoice', label: 'تجربة: السيارة ما تسكتش وقت الفويس', sub: 'لو شاشة السيارة تكتم الصوت لما يبدا الفويس، جرّبه', since: '1.9.0', ios: true },
    { key: 'carLyrics', label: 'الكلمات في «قيد التشغيل» وشاشة القفل', sub: 'للراكب، مش للسايق', ios: true },
    { key: 'carWidget', label: 'ودجت دندنة', sub: 'في CarPlay والشاشة الرئيسية', ios: true },
    { key: 'widgetLyrics', label: 'الكلمات في الودجت', sub: 'مطفي: يوري اسم الأغنية وصورتها', since: '1.9.0', ios: true },
  ] },
  { id: 'lyrics', name: 'الكلمات والترجمة', icon: 'mic', items: [
    { key: 'npLyrics', label: 'زر الكلمات في المشغّل' },
    { key: 'aiAuto', label: 'يجهّز الكلمات وحده', sub: 'للأغنية اللي تشتغل واللي بعدها' },
    { key: 'trAuto', label: 'يترجم الأغاني الأجنبية وحده' },
    { key: 'lyrLang', label: 'لغة الكلمات', sub: 'هني وفي CarPlay والودجت', opts: [['both', 'الأصلية وتحتها العربي'], ['ar', 'العربي بس'], ['orig', 'الأصلية بس (إنجليزي…)']] },
    { key: 'bothNames', label: 'يدوّر بالاسم العربي والإنجليزي', sub: 'يلقى كلمات وصور أكثر. يحتاج مفتاح Claude أو Gemini' },
    { key: 'lyrTap', label: 'الضغط على سطر ينقلك له' },
    { key: 'aiProvider', label: 'اللي يسمع ويكتب الكلمات', opts: [['gemini', 'Gemini'], ['groq', 'Groq']] },
  ] },
  { id: 'claude', name: 'Claude', icon: 'sparkle', items: [
    { key: 'aiNames', label: 'رتّب الأسماء' },
    { key: 'aiPlaylists', label: 'قائمة بالكلام' },
    { key: 'aiExplain', label: 'اشرح الأغنية' },
    { key: 'aiRecs', label: 'اقتراحات في «على ذوقي»' },
  ] },
  { id: 'work', name: 'الشغل الطويل', icon: 'clock', items: [
    { key: 'bgJobs', label: 'يكمّل في الخلفية', since: '2.1.0', sub: 'الصور والكلمات والأسماء تكمّل وانت تتصفح، وزر صغير فوق يوريك لوين وصلت' },
  ] },
  { id: 'radio', name: 'الراديو', icon: 'radio', items: [
    { key: 'radioNow', label: 'اسم الأغنية اللي في المحطة' },
  ] },
  { id: 'download', name: 'التنزيل', icon: 'download', items: [
    { key: 'audioFormat', label: 'صيغة الصوت', since: '1.9.0', opts: [['m4a', 'الأصلية (M4A)'], ['mp3', 'MP3']], ios: true },
    { key: 'videoQuality', label: 'جودة الفيديو', opts: [['360', '360p'], ['480', '480p'], ['720', '720p HD'], ['1080', '1080p Full HD']] },
    { key: 'dlPhone', label: 'ينزّل من يوتيوب مباشرة', since: '1.9.0', sub: 'أسرع وبالجودة الأصلية. لو تعطّل يجرّب الخوادم المجانية', ios: true },
  ] },
];

// had a switch before this list was made
const OLD = ['videoMode', 'bgAudio', 'sponsorSkip', 'mixNew', 'carButtons', 'voiceFirst', 'carLyrics', 'aiAuto', 'trAuto', 'aiProvider', 'videoQuality'];
const ALL = GROUPS.flatMap((g) => g.items.map((f) => ({ ...f, since: f.since || (OLD.includes(f.key) ? '1.7.0' : '1.8.0'), group: g })));
export const feature = (key) => ALL.find((f) => f.key === key);
export const all = () => ALL;
