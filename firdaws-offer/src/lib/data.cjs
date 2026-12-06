// بيانات تجريبية للعرض — الأسماء والأسعار للتوضيح فقط
const pieces = [
  { k: 'slice-choc', n: 'كيكة شوكولاتة', p: 9, stock: 14 },
  { k: 'slice-cheese', n: 'تشيز كيك فراولة', p: 10, stock: 9 },
  { k: 'slice-redvelvet', n: 'ريد فلفت', p: 9.5, stock: 11 },
  { k: 'slice-lotus', n: 'كيكة لوتس', p: 10.5, stock: 6 },
  { k: 'slice-pist', n: 'كيكة فستق', p: 12, stock: 2 },
  { k: 'tiramisu', n: 'تيراميسو', p: 11, stock: 8 },
  { k: 'eclair', n: 'إكلير شوكولاتة', p: 6, stock: 17 },
  { k: 'tart', n: 'تارت فواكه', p: 8.5, stock: 5 },
  { k: 'roll', n: 'سويسرول', p: 5.5, stock: 12 },
  { k: 'cupcake', n: 'كب كيك', p: 4.5, stock: 0 },
];
const weighed = [
  { k: 'baklava', n: 'بقلاوة لوز', p: 85, stock: 11.4 },
  { k: 'baklava-pist', n: 'بقلاوة فستق', p: 140, stock: 6.2 },
  { k: 'baklava-cashew', n: 'بقلاوة كاجو', p: 110, stock: 4.8 },
  { k: 'makroudh', n: 'مقروض', p: 45, stock: 9.5 },
  { k: 'ghriba', n: 'غريبة', p: 50, stock: 7.1 },
  { k: 'abambar', n: 'عبمبر', p: 95, stock: 1.3 },
  { k: 'kaak', n: 'كعك حلو', p: 38, stock: 8.0 },
  { k: 'basbousa', n: 'بسبوسة باللوز', p: 40, stock: 5.6 },
  { k: 'kunafa', n: 'كنافة', p: 60, stock: 3.9 },
  { k: 'mixed', n: 'مشكّل فاخر', p: 90, stock: 12.0 },
];
const tortas = [
  { k: 'torta', v: {}, n: 'تورتة شوكولاتة', sizes: [['وسط', 120], ['كبير', 180]] },
  { k: 'torta', v: { deco: 'fruit', a: '#FFF3DC', top: '#FFFBF3', b: '#E3BD82' }, n: 'تورتة فواكه', sizes: [['وسط', 130], ['كبير', 195]] },
  { k: 'torta', v: { deco: 'almond', a: '#F4DCA8', top: '#E0A234', b: '#E3BD82' }, n: 'تورتة باللوز', sizes: [['وسط', 150], ['كبير', 220]] },
  { k: 'torta', v: { deco: 'candle', a: '#F4BDB4', top: '#FFFBF3', b: '#C2413B' }, n: 'تورتة عيد ميلاد', sizes: [['وسط', 140], ['كبير', 210]] },
];
module.exports = { pieces, weighed, tortas };
