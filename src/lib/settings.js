'use strict';
/**
 * Website settings & content stored in the `settings` table (key/value), cached in memory.
 * Payment SECRETS are intentionally NOT here — they come from environment variables only.
 */
const db = require('../db');

const DEFAULTS = {
  site_name: 'InayaCorner',
  tagline_bn: 'আপনাদের পছন্দের সব সুন্দর ও প্রয়োজনীয় পণ্য নিয়ে আমাদের ছোট্ট আয়োজন।',
  tagline_en: 'Our little collection of all the beautiful and essential products you love.',
  owner_name: 'Umme Salma Lima',
  logo: '/img/logo.svg',
  logo_light: '/img/logo-light.svg',
  default_lang: 'bn',

  // Support / contact
  phone: '01851-791733',
  whatsapp: '01851-791733',
  email: 'ummesalmalima4@gmail.com',
  facebook_url: 'https://www.facebook.com/share/v/1CrRor8tri/',
  messenger_url: '',
  address_bn: 'দৌলখাড় বাজার, কুমিল্লা, বাংলাদেশ - ৩৫৮০',
  address_en: 'Daulkhar Bazar, Cumilla, Bangladesh - 3580',
  support_hours_bn: '২৪/৭ অনলাইন সাপোর্ট',
  support_hours_en: '24/7 Online Support',

  // Content
  announcement_bn: '৳২,৯৯৯+ অর্ডারে ফ্রি ডেলিভারি • সারা বাংলাদেশে ক্যাশ অন ডেলিভারি • ২৪/৭ অনলাইন সাপোর্ট',
  announcement_en: 'Free delivery on orders over ৳2,999 • Cash on Delivery all over Bangladesh • 24/7 online support',
  footer_about_bn: 'InayaCorner — নারী, পুরুষ ও শিশুদের ফ্যাশন, বিউটি, লাইফস্টাইল ও উপহার সামগ্রীর একটি বিশ্বস্ত অনলাইন মার্কেটপ্লেস। ভালোবাসা দিয়ে বাছাই করা প্রতিটি পণ্য।',
  footer_about_en: 'InayaCorner is a trusted online marketplace for women’s, men’s and kids’ fashion, beauty, lifestyle and gifts — every product picked with love.',
  brand_story_title_bn: 'ভালোবাসা দিয়ে সাজানো আপনার শপিং কর্নার',
  brand_story_title_en: 'Your shopping corner, curated with love',
  brand_story_text_bn: 'কুমিল্লার দৌলখাড় বাজার থেকে শুরু হওয়া আমাদের এই ছোট্ট উদ্যোগ — উম্মে সালমা লিমা’র হাত ধরে। প্রতিটি পণ্য আমরা নিজে যাচাই করে আপনার কাছে পৌঁছে দিই, যাতে আপনি নিশ্চিন্তে কেনাকাটা করতে পারেন।',
  brand_story_text_en: 'What began as a small venture at Daulkhar Bazar, Cumilla — founded by Umme Salma Lima — is now your trusted corner for fashion, beauty and gifts. We check every product ourselves so you can shop with complete peace of mind.',
  newsletter_title_bn: 'অফার আর নতুন কালেকশনের খবর সবার আগে পান',
  newsletter_title_en: 'Be the first to hear about offers & new arrivals',
  newsletter_text_bn: 'সাবস্ক্রাইব করুন এবং এক্সক্লুসিভ ডিসকাউন্ট কুপন পান।',
  newsletter_text_en: 'Subscribe and get exclusive discount coupons in your inbox.',
  meta_description_bn: 'InayaCorner — ফ্যাশন, বিউটি, লাইফস্টাইল ও উপহারের অনলাইন মার্কেটপ্লেস। সারা বাংলাদেশে ক্যাশ অন ডেলিভারি।',
  meta_description_en: 'InayaCorner — online marketplace for fashion, beauty, lifestyle and gifts. Cash on Delivery all over Bangladesh.',

  // Commerce
  shipping_local: '60',       // inside Cumilla
  shipping_dhaka: '100',
  shipping_outside: '130',
  free_shipping_min: '2999',  // 0 disables free shipping
  cod_enabled: '1',
  allow_guest_checkout: '1',
  seller_product_approval: '1',
  reviews_auto_approve: '0',
  low_stock_threshold: '5',

  // Loyalty
  points_per_100: '1',        // points earned for every ৳100 spent (delivered orders)
  point_value: '1',           // ৳ value of one point when redeeming
  max_points_percent: '20',   // max % of subtotal payable with points
  signup_bonus_points: '50',

  // Manual mobile-wallet payments (admin verifies the transaction ID). Empty = disabled.
  manual_bkash_number: '',
  manual_nagad_number: '',
  manual_rocket_number: '',

  // Marketing / analytics (IDs only — injected only when set)
  facebook_pixel_id: '',
  ga_measurement_id: '',
};

// Keys that only the Owner may change (website settings). Everything else is "content".
const OWNER_KEYS = [
  'site_name', 'logo', 'logo_light', 'default_lang', 'shipping_local', 'shipping_dhaka', 'shipping_outside',
  'free_shipping_min', 'cod_enabled', 'allow_guest_checkout', 'seller_product_approval', 'reviews_auto_approve',
  'low_stock_threshold', 'points_per_100', 'point_value', 'max_points_percent', 'signup_bonus_points',
  'manual_bkash_number', 'manual_nagad_number', 'manual_rocket_number', 'facebook_pixel_id', 'ga_measurement_id',
];

let cache = null;

function all() {
  if (!cache) {
    const loaded = { ...DEFAULTS };
    for (const row of db.all('SELECT key, value FROM settings')) loaded[row.key] = row.value ?? '';
    cache = loaded;
  }
  return cache;
}

const get = (key) => all()[key];
const getNum = (key, d = 0) => {
  const n = parseFloat(all()[key]);
  return Number.isFinite(n) ? n : d;
};
const getBool = (key) => String(all()[key]) === '1';

function set(values) {
  db.tx(() => {
    for (const [k, v] of Object.entries(values)) {
      db.run(
        'INSERT INTO settings(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        k,
        v === undefined || v === null ? '' : String(v),
      );
    }
  });
  cache = null;
}

function reset() {
  cache = null;
}

module.exports = { DEFAULTS, OWNER_KEYS, all, get, getNum, getBool, set, reset };
