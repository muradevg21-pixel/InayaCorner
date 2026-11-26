'use strict';
/**
 * Bangla / English support.
 * - tt('English', 'বাংলা') picks the string for the current language (used inline in views).
 * - L(row, 'name') reads row.name_bn / row.name_en with graceful fallback.
 * - Shared vocabularies (statuses, payment methods, districts, colours) live here.
 */
const h = require('./helpers');

const LANGS = ['bn', 'en'];

const ORDER_STATUSES = {
  pending: ['Pending', 'অপেক্ষমাণ'],
  confirmed: ['Confirmed', 'নিশ্চিত করা হয়েছে'],
  processing: ['Processing', 'প্রস্তুত হচ্ছে'],
  shipped: ['Shipped', 'পাঠানো হয়েছে'],
  delivered: ['Delivered', 'ডেলিভারি সম্পন্ন'],
  cancelled: ['Cancelled', 'বাতিল'],
};

const PAYMENT_STATUSES = {
  unpaid: ['Unpaid', 'পরিশোধ হয়নি'],
  pending: ['Awaiting verification', 'যাচাই চলছে'],
  paid: ['Paid', 'পরিশোধিত'],
  failed: ['Failed', 'ব্যর্থ'],
  refunded: ['Refunded', 'ফেরত দেওয়া হয়েছে'],
};

const PAYMENT_METHODS = {
  cod: ['Cash on Delivery', 'ক্যাশ অন ডেলিভারি'],
  bkash: ['bKash', 'বিকাশ'],
  nagad: ['Nagad', 'নগদ'],
  rocket: ['Rocket', 'রকেট'],
  card: ['Debit / Credit Card', 'ডেবিট / ক্রেডিট কার্ড'],
  gateway: ['Online Payment Gateway', 'অনলাইন পেমেন্ট গেটওয়ে'],
};

const PRODUCT_STATUSES = {
  draft: ['Draft', 'খসড়া'],
  pending: ['Pending approval', 'অনুমোদনের অপেক্ষায়'],
  active: ['Active', 'সক্রিয়'],
  inactive: ['Inactive', 'নিষ্ক্রিয়'],
  rejected: ['Rejected', 'বাতিলকৃত'],
};

const ROLES = {
  owner: ['Owner / Super Admin', 'মালিক / সুপার অ্যাডমিন'],
  admin: ['Admin', 'অ্যাডমিন'],
  seller: ['Seller', 'সেলার'],
  customer: ['Customer', 'কাস্টমার'],
};

// [English, Bangla] — all 64 districts of Bangladesh.
const DISTRICTS = [
  ['Bagerhat', 'বাগেরহাট'], ['Bandarban', 'বান্দরবান'], ['Barguna', 'বরগুনা'], ['Barishal', 'বরিশাল'],
  ['Bhola', 'ভোলা'], ['Bogura', 'বগুড়া'], ['Brahmanbaria', 'ব্রাহ্মণবাড়িয়া'], ['Chandpur', 'চাঁদপুর'],
  ['Chapainawabganj', 'চাঁপাইনবাবগঞ্জ'], ['Chattogram', 'চট্টগ্রাম'], ['Chuadanga', 'চুয়াডাঙ্গা'], ["Cox's Bazar", 'কক্সবাজার'],
  ['Cumilla', 'কুমিল্লা'], ['Dhaka', 'ঢাকা'], ['Dinajpur', 'দিনাজপুর'], ['Faridpur', 'ফরিদপুর'],
  ['Feni', 'ফেনী'], ['Gaibandha', 'গাইবান্ধা'], ['Gazipur', 'গাজীপুর'], ['Gopalganj', 'গোপালগঞ্জ'],
  ['Habiganj', 'হবিগঞ্জ'], ['Jamalpur', 'জামালপুর'], ['Jashore', 'যশোর'], ['Jhalokati', 'ঝালকাঠি'],
  ['Jhenaidah', 'ঝিনাইদহ'], ['Joypurhat', 'জয়পুরহাট'], ['Khagrachhari', 'খাগড়াছড়ি'], ['Khulna', 'খুলনা'],
  ['Kishoreganj', 'কিশোরগঞ্জ'], ['Kurigram', 'কুড়িগ্রাম'], ['Kushtia', 'কুষ্টিয়া'], ['Lakshmipur', 'লক্ষ্মীপুর'],
  ['Lalmonirhat', 'লালমনিরহাট'], ['Madaripur', 'মাদারীপুর'], ['Magura', 'মাগুরা'], ['Manikganj', 'মানিকগঞ্জ'],
  ['Meherpur', 'মেহেরপুর'], ['Moulvibazar', 'মৌলভীবাজার'], ['Munshiganj', 'মুন্সীগঞ্জ'], ['Mymensingh', 'ময়মনসিংহ'],
  ['Naogaon', 'নওগাঁ'], ['Narail', 'নড়াইল'], ['Narayanganj', 'নারায়ণগঞ্জ'], ['Narsingdi', 'নরসিংদী'],
  ['Natore', 'নাটোর'], ['Netrokona', 'নেত্রকোণা'], ['Nilphamari', 'নীলফামারী'], ['Noakhali', 'নোয়াখালী'],
  ['Pabna', 'পাবনা'], ['Panchagarh', 'পঞ্চগড়'], ['Patuakhali', 'পটুয়াখালী'], ['Pirojpur', 'পিরোজপুর'],
  ['Rajbari', 'রাজবাড়ী'], ['Rajshahi', 'রাজশাহী'], ['Rangamati', 'রাঙ্গামাটি'], ['Rangpur', 'রংপুর'],
  ['Satkhira', 'সাতক্ষীরা'], ['Shariatpur', 'শরীয়তপুর'], ['Sherpur', 'শেরপুর'], ['Sirajganj', 'সিরাজগঞ্জ'],
  ['Sunamganj', 'সুনামগঞ্জ'], ['Sylhet', 'সিলেট'], ['Tangail', 'টাঙ্গাইল'], ['Thakurgaon', 'ঠাকুরগাঁও'],
];
const DISTRICT_SET = new Set(DISTRICTS.map((d) => d[0]));

const COLORS = {
  black: 'কালো', white: 'সাদা', pink: 'গোলাপি', 'baby pink': 'বেবি পিংক', 'hot pink': 'হট পিংক', red: 'লাল',
  maroon: 'মেরুন', blue: 'নীল', navy: 'নেভি ব্লু', 'sky blue': 'আকাশি', green: 'সবুজ', olive: 'জলপাই',
  mint: 'মিন্ট', yellow: 'হলুদ', mustard: 'সরিষা হলুদ', golden: 'সোনালি', gold: 'সোনালি', silver: 'রুপালি',
  'rose gold': 'রোজ গোল্ড', purple: 'বেগুনি', lavender: 'ল্যাভেন্ডার', brown: 'বাদামি', tan: 'ট্যান',
  beige: 'বেইজ', cream: 'ক্রিম', grey: 'ধূসর', gray: 'ধূসর', orange: 'কমলা', peach: 'পিচ', teal: 'টিল',
  nude: 'নুড', coral: 'কোরাল', wine: 'ওয়াইন', multicolor: 'মাল্টিকালার',
};

function pick(pair, lang) {
  if (!pair) return '';
  return lang === 'bn' ? pair[1] || pair[0] : pair[0];
}

function makeI18n(lang) {
  const tt = (en, bn) => (lang === 'bn' ? (bn ?? en) : en);
  const L = (row, field) => {
    if (!row) return '';
    const primary = row[`${field}_${lang}`];
    if (primary !== undefined && primary !== null && String(primary).trim() !== '') return primary;
    return row[`${field}_en`] || row[`${field}_bn`] || row[field] || '';
  };
  return {
    lang,
    tt,
    L,
    n: (v) => h.num(v, lang),
    money: (v) => h.money(v, lang),
    date: (s) => h.fmtDate(s, lang),
    dateTime: (s) => h.fmtDate(s, lang, true),
    digits: (s) => (lang === 'bn' ? h.toBnDigits(s) : String(s)),
    statusLabel: (s) => pick(ORDER_STATUSES[s], lang) || s,
    payStatusLabel: (s) => pick(PAYMENT_STATUSES[s], lang) || s,
    payMethodLabel: (s) => pick(PAYMENT_METHODS[s], lang) || s,
    productStatusLabel: (s) => pick(PRODUCT_STATUSES[s], lang) || s,
    roleLabel: (s) => pick(ROLES[s], lang) || s,
    districtLabel: (en) => {
      const d = DISTRICTS.find((x) => x[0] === en);
      return d ? pick(d, lang) : en;
    },
    colorLabel: (c) => {
      if (!c) return '';
      if (lang !== 'bn') return c;
      return COLORS[String(c).toLowerCase()] || c;
    },
  };
}

module.exports = {
  LANGS, ORDER_STATUSES, PAYMENT_STATUSES, PAYMENT_METHODS, PRODUCT_STATUSES, ROLES,
  DISTRICTS, DISTRICT_SET, COLORS, makeI18n,
};
