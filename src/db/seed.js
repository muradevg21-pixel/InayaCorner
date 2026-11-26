'use strict';
/**
 * Seeds InayaCorner.
 *   node src/db/seed.js            -> seed if empty (demo data in development)
 *   node src/db/seed.js --fresh    -> delete the database and start over
 *   node src/db/seed.js --no-demo  -> only owner, categories, banners & pages (production start)
 *
 * Base data (always): Owner account + official store, categories, banners, CMS pages.
 * Demo data (development only, flagged is_demo): sellers, admin, customers, products, reviews, orders,
 * coupons and a running flash sale. The Owner can remove all demo data from Admin → Settings.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const args = process.argv.slice(2);
const isCli = require.main === module;

if (isCli && args.includes('--fresh')) {
  const config = require('../config');
  for (const suffix of ['', '-wal', '-shm']) {
    try { fs.unlinkSync(config.dbPath + suffix); } catch (_) { /* not there */ }
  }
  console.log('Removed existing database.');
}

const config = require('../config');
const db = require('./index');
const migrate = require('./migrate');
const auth = require('../lib/auth');
const h = require('../lib/helpers');
const { CATEGORIES, FEATURES, PRODUCTS } = require('./catalog-data');

const daysAgo = (d, hours = 0) => h.sqlDate(new Date(Date.now() - d * 86400000 - hours * 3600000));

/* ------------------------------- Base data ------------------------------- */
async function seedOwner() {
  if (db.get("SELECT id FROM users WHERE role = 'owner'")) return null;
  const password = config.owner.password || crypto.randomBytes(9).toString('base64url') + '#Ic9';
  const hash = await auth.hashPassword(password);
  const { lastInsertRowid: id } = db.run(
    "INSERT INTO users (role, name, email, phone, password_hash) VALUES ('owner', ?, ?, ?, ?)",
    config.owner.name, config.owner.email, h.normalizePhone(config.owner.phone) || null, hash,
  );
  db.run(
    `INSERT INTO seller_profiles (user_id, shop_name, shop_slug, description_bn, description_en, commission_rate, is_official)
     VALUES (?, 'InayaCorner Official', 'inayacorner-official', ?, ?, 0, 1)`,
    id,
    'InayaCorner-এর নিজস্ব অফিসিয়াল স্টোর — মালিক নিজে বাছাই করা পণ্য।',
    "InayaCorner's own official store — products hand-picked by the founder.",
  );
  if (!config.owner.password) {
    const file = path.join(config.dataDir, 'initial-owner-password.txt');
    fs.writeFileSync(file, `InayaCorner Owner login\nEmail: ${config.owner.email}\nPassword: ${password}\n\nChange this password after your first login (Admin → My profile), then delete this file.\n`);
    console.log(`\n  Owner account created: ${config.owner.email}\n  Initial password saved to: ${file}\n`);
  } else {
    console.log(`\n  Owner account created: ${config.owner.email} (password from OWNER_PASSWORD)\n`);
  }
  return id;
}

function seedCategories() {
  if (db.value('SELECT COUNT(*) FROM categories')) return;
  const ids = {};
  const { CATEGORY_ART } = require('./catalog-data');
  CATEGORIES.forEach(([slug, en, bn, parent, featured, den, dbn], i) => {
    const image = CATEGORY_ART[slug] ? `/img/categories/${slug}.svg` : null;
    const r = db.run(
      'INSERT INTO categories (parent_id, slug, name_bn, name_en, description_bn, description_en, image, sort_order, is_featured) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      parent ? ids[parent] : null, slug, bn, en, dbn || null, den || null, image, i, featured ? 1 : 0,
    );
    ids[slug] = r.lastInsertRowid;
  });
}

function seedBanners() {
  if (db.value('SELECT COUNT(*) FROM banners')) return;
  const rows = [
    ['hero', 'নতুন সিজনের কালেকশন', 'New Season Collection', 'শাড়ি, থ্রি-পিস ও পার্টি ওয়্যারে ৩০% পর্যন্ত ছাড়', 'Sarees, three-pieces & party wear — up to 30% off', 'এখনই কিনুন', 'Shop now', '/category/women-fashion', '/img/banners/hero-1.svg', 'dark'],
    ['hero', 'ফ্ল্যাশ সেল চলছে!', 'Flash Sale is Live!', 'বেস্টসেলার পণ্যে সীমিত সময়ের অফার — শেষ হওয়ার আগেই লুফে নিন', 'Limited-time deals on bestsellers — grab them before they are gone', 'অফার দেখুন', 'Grab the deals', '/flash-sale', '/img/banners/hero-2.svg', 'light'],
    ['hero', 'বিউটি এসেনশিয়ালসে নিজেকে সাজান', 'Glow Up with Beauty Essentials', 'আপনার পছন্দের লিপস্টিক, সিরাম ও সুগন্ধি', 'Lipsticks, serums & fragrances you will love', 'বিউটি দেখুন', 'Explore beauty', '/category/beauty', '/img/banners/hero-3.svg', 'dark'],
    ['hero', 'প্রিয়জনের জন্য ভালোবাসার উপহার', 'Gifts for Your Loved Ones', 'গিফট বক্স, ফুল ও টেডি — ভালোবাসায় মোড়ানো', 'Gift boxes, flowers & teddies — wrapped with love', 'উপহার খুঁজুন', 'Find a gift', '/category/gifts', '/img/banners/hero-4.svg', 'light'],
    ['promo', '৳৫৫০ থেকে জুয়েলারি', 'Jewelry from ৳550', 'ঝুমকা, নেকলেস ও চুড়ি', 'Jhumkas, necklaces & bangles', 'দেখুন', 'Shop', '/category/jewelry', '/img/banners/promo-1.svg', 'dark'],
    ['promo', 'ছেলেদের পাঞ্জাবি কালেকশন', "Men's Panjabi Collection", 'প্রতিটি উৎসবের জন্য', 'Festive styles for every occasion', 'দেখুন', 'Shop', '/category/panjabi', '/img/banners/promo-2.svg', 'light'],
    ['promo', '৳২,৯৯৯+ অর্ডারে ফ্রি ডেলিভারি', 'Free delivery over ৳2,999', 'সারা বাংলাদেশে ক্যাশ অন ডেলিভারি', 'Cash on Delivery all over Bangladesh', 'কেনাকাটা করুন', 'Shop now', '/shop', '/img/banners/promo-3.svg', 'dark'],
  ];
  rows.forEach((r, i) => db.run(
    'INSERT INTO banners (position, title_bn, title_en, subtitle_bn, subtitle_en, button_bn, button_en, link, image, theme, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ...r, i,
  ));
}

const PAGES = [
  ['about-us', 'আমাদের সম্পর্কে', 'About us',
    `## আমাদের গল্প
InayaCorner একটি ছোট্ট স্বপ্ন থেকে শুরু — কুমিল্লার দৌলখাড় বাজার থেকে, প্রতিষ্ঠাতা **উম্মে সালমা লিমা**-র হাত ধরে। আমাদের লক্ষ্য খুব সহজ: আপনাদের পছন্দের সব সুন্দর ও প্রয়োজনীয় পণ্য এক জায়গায়, বিশ্বস্ততার সাথে পৌঁছে দেওয়া।

## আমরা যা করি
- নারী, পুরুষ ও শিশুদের ফ্যাশন, জুতা, ব্যাগ, ঘড়ি ও জুয়েলারি
- বিউটি, পার্সোনাল কেয়ার ও লাইফস্টাইল পণ্য
- প্রিয়জনের জন্য বাছাই করা উপহার

## কেন InayaCorner?
- প্রতিটি পণ্য নিজে যাচাই করে পাঠানো হয়
- সারা বাংলাদেশে ক্যাশ অন ডেলিভারি
- ২৪/৭ অনলাইন সাপোর্ট — হোয়াটসঅ্যাপ ও ফেসবুকে`,
    `## Our story
InayaCorner started as a small dream at Daulkhar Bazar, Cumilla — founded by **Umme Salma Lima**. Our goal is simple: bring all the beautiful and essential products you love together in one trusted place.

## What we offer
- Women's, men's and kids' fashion, shoes, bags, watches and jewelry
- Beauty, personal care and lifestyle products
- Thoughtfully curated gifts for your loved ones

## Why InayaCorner?
- Every product is checked before it is shipped
- Cash on Delivery all over Bangladesh
- 24/7 online support on WhatsApp and Facebook`],
  ['shipping-delivery', 'শিপিং ও ডেলিভারি', 'Shipping & delivery',
    `## ডেলিভারি চার্জ
- কুমিল্লা জেলার ভেতরে: ৳৬০
- ঢাকা: ৳১০০
- বাংলাদেশের অন্যান্য জেলা: ৳১৩০
- ৳২,৯৯৯ বা তার বেশি অর্ডারে ডেলিভারি ফ্রি

## ডেলিভারির সময়
- কুমিল্লার ভেতরে: ১–২ কার্যদিবস
- ঢাকা ও অন্যান্য জেলা: ২–৫ কার্যদিবস

অর্ডার কনফার্ম হওয়ার পর আমরা ফোন/হোয়াটসঅ্যাপে আপনার সাথে যোগাযোগ করি। "অর্ডার ট্র্যাক করুন" পেজ থেকে যেকোনো সময় অর্ডারের অবস্থা দেখতে পারবেন।`,
    `## Delivery charges
- Inside Cumilla district: ৳60
- Dhaka: ৳100
- Other districts of Bangladesh: ৳130
- FREE delivery on orders of ৳2,999 or more

## Delivery time
- Inside Cumilla: 1–2 working days
- Dhaka and other districts: 2–5 working days

After your order is confirmed we contact you by phone/WhatsApp. You can check your order status any time on the "Track order" page.`],
  ['return-refund-policy', 'রিটার্ন ও রিফান্ড নীতি', 'Return & refund policy',
    `## রিটার্নের শর্ত
- পণ্য হাতে পাওয়ার ৩ দিনের মধ্যে রিটার্ন রিকোয়েস্ট করতে হবে
- পণ্যটি অব্যবহৃত, ট্যাগসহ ও মূল প্যাকেটে থাকতে হবে
- ভুল, ত্রুটিপূর্ণ বা ক্ষতিগ্রস্ত পণ্য পেলে আমরা বিনা খরচে পরিবর্তন করে দেব

## যেসব পণ্য ফেরতযোগ্য নয়
- ব্যবহৃত কসমেটিকস ও পার্সোনাল কেয়ার পণ্য
- কানের দুল ও অন্তর্বাস (স্বাস্থ্যগত কারণে)

## রিফান্ড
অনুমোদিত রিফান্ড ৭ কার্যদিবসের মধ্যে আপনার বিকাশ/নগদ/রকেট বা ব্যাংক অ্যাকাউন্টে পাঠানো হয়। রিটার্নের জন্য হোয়াটসঅ্যাপে আপনার অর্ডার নম্বরসহ যোগাযোগ করুন।`,
    `## Return conditions
- Request a return within 3 days of receiving your order
- Items must be unused, with tags and in the original packaging
- Wrong, defective or damaged items are replaced free of charge

## Non-returnable items
- Opened cosmetics and personal care products
- Earrings and innerwear (for hygiene reasons)

## Refunds
Approved refunds are sent within 7 working days to your bKash/Nagad/Rocket or bank account. To start a return, message us on WhatsApp with your order number.`],
  ['privacy-policy', 'প্রাইভেসি পলিসি', 'Privacy policy',
    `## আমরা কী তথ্য সংগ্রহ করি
অর্ডার সম্পন্ন করতে প্রয়োজনীয় তথ্য — নাম, মোবাইল নম্বর, ইমেইল (ঐচ্ছিক) ও ডেলিভারি ঠিকানা।

## তথ্যের ব্যবহার
- অর্ডার প্রসেস ও ডেলিভারি করতে
- অর্ডারের আপডেট জানাতে
- আপনার অনুমতি থাকলে অফার ও নতুন কালেকশনের খবর দিতে

## তথ্যের নিরাপত্তা
আপনার পাসওয়ার্ড এনক্রিপ্ট করে সংরক্ষণ করা হয়। আমরা কখনো আপনার কার্ড বা মোবাইল ওয়ালেটের পিন সংরক্ষণ করি না — অনলাইন পেমেন্ট সরাসরি পেমেন্ট প্রোভাইডারের নিরাপদ পেজে সম্পন্ন হয়। আমরা আপনার তথ্য কোনো তৃতীয় পক্ষের কাছে বিক্রি করি না।`,
    `## Information we collect
What we need to complete your order — name, mobile number, email (optional) and delivery address.

## How we use it
- To process and deliver your orders
- To send you order updates
- With your consent, to tell you about offers and new arrivals

## Security
Passwords are stored encrypted. We never store your card details or mobile-wallet PIN — online payments are completed on the payment provider's secure page. We never sell your information to third parties.`],
  ['terms-and-conditions', 'শর্তাবলি', 'Terms & conditions',
    `## সাধারণ শর্ত
- পণ্যের ছবি ও রং বাস্তবের সাথে সামান্য ভিন্ন হতে পারে (স্ক্রিন ও আলোর কারণে)
- দাম ও অফার পূর্ব ঘোষণা ছাড়াই পরিবর্তন হতে পারে
- ভুয়া বা সন্দেহজনক অর্ডার বাতিল করার অধিকার InayaCorner সংরক্ষণ করে

## মার্কেটপ্লেস
InayaCorner-এ আমাদের নিজস্ব অফিসিয়াল স্টোরের পাশাপাশি যাচাই করা সেলাররাও পণ্য বিক্রি করেন। প্রতিটি পণ্যের পেজে বিক্রেতার নাম দেওয়া থাকে।

## পেমেন্ট
ক্যাশ অন ডেলিভারি, বিকাশ, নগদ, রকেট ও কার্ডে পেমেন্ট করা যায়। প্রোভাইডারের নিশ্চিতকরণ ছাড়া কোনো অনলাইন পেমেন্ট সফল হিসেবে গণ্য হয় না।`,
    `## General
- Product photos and colours may differ slightly from the real item (screen and lighting)
- Prices and offers may change without prior notice
- InayaCorner may cancel fake or suspicious orders

## Marketplace
Alongside our own official store, verified sellers also sell on InayaCorner. The seller's name is shown on every product page.

## Payments
You can pay with Cash on Delivery, bKash, Nagad, Rocket or card. An online payment is only treated as successful after the payment provider confirms it.`],
  ['faq', 'সাধারণ জিজ্ঞাসা', 'FAQ',
    `## কীভাবে অর্ডার করব?
পছন্দের পণ্য কার্টে যোগ করুন, চেকআউটে ঠিকানা দিন এবং পেমেন্ট পদ্ধতি বেছে নিয়ে অর্ডার কনফার্ম করুন। অ্যাকাউন্ট ছাড়াও অর্ডার করা যায়।

## ক্যাশ অন ডেলিভারি আছে?
হ্যাঁ, সারা বাংলাদেশে ক্যাশ অন ডেলিভারি সুবিধা আছে।

## অর্ডার কীভাবে ট্র্যাক করব?
"অর্ডার ট্র্যাক করুন" পেজে অর্ডার নম্বর ও মোবাইল নম্বর দিন।

## রিওয়ার্ড পয়েন্ট কী?
প্রতি ৳১০০ কেনাকাটায় ১ পয়েন্ট পাবেন (ডেলিভারির পর)। পরের অর্ডারে প্রতি পয়েন্ট ৳১ হিসেবে ব্যবহার করতে পারবেন।

## সাপোর্টে কীভাবে যোগাযোগ করব?
হোয়াটসঅ্যাপে 01851-791733 নম্বরে অথবা ফেসবুক পেজে মেসেজ দিন — আমরা ২৪/৭ অনলাইনে আছি।`,
    `## How do I order?
Add products to your cart, enter your address at checkout, choose a payment method and confirm. You can order without an account.

## Is Cash on Delivery available?
Yes — Cash on Delivery is available all over Bangladesh.

## How do I track my order?
Open the "Track order" page and enter your order number and mobile number.

## What are reward points?
You earn 1 point for every ৳100 spent (after delivery). Use them on your next order — each point is worth ৳1.

## How can I contact support?
Message us on WhatsApp at 01851-791733 or on our Facebook page — we are online 24/7.`],
];

function seedPages() {
  if (db.value('SELECT COUNT(*) FROM pages')) return;
  PAGES.forEach(([slug, tbn, ten, cbn, cen], i) => db.run(
    'INSERT INTO pages (slug, title_bn, title_en, content_bn, content_en, sort_order) VALUES (?, ?, ?, ?, ?, ?)',
    slug, tbn, ten, cbn, cen, i,
  ));
}

/* ------------------------------- Demo data ------------------------------- */
const REVIEWERS = [
  ['Tahmina Akter', 'ছবির মতোই সুন্দর! কাপড়ের মান অসাধারণ, ডেলিভারিও খুব দ্রুত পেয়েছি।', 5],
  ['Nusrat Jahan', 'Exactly as shown in the pictures. The packaging was beautiful — will order again!', 5],
  ['Rafiq Hasan', 'দাম অনুযায়ী খুব ভালো প্রোডাক্ট। সাইজ একদম ঠিকঠাক হয়েছে।', 4],
  ['Sumaiya Islam', 'Bought it as a gift for my sister and she loved it. Thank you InayaCorner! 💖', 5],
  ['Mehedi Hasan', 'Good quality and quick Cash on Delivery service.', 4],
  ['Farzana Rahman', 'কালার আর ফিনিশিং দুটোই দারুণ। সাপোর্ট টিমও খুব আন্তরিক।', 5],
  ['Sadia Afrin', 'Premium feel at a fair price. Highly recommended!', 5],
  ['Arif Chowdhury', 'প্যাকেজিং ভালো ছিল, প্রোডাক্টও বর্ণনার সাথে মিলেছে।', 4],
  ['Jannatul Ferdous', 'আমার মেয়ের জন্য নিয়েছিলাম, খুবই কিউট! আবার অর্ডার করব।', 5],
  ['Tanvir Ahmed', 'Nice product, but delivery took one extra day.', 3],
  ['Mim Akter', 'অসাধারণ! প্রতিটা জিনিস খুব যত্ন করে প্যাক করা ছিল।', 5],
  ['Raisa Chowdhury', 'Love the quality — this is my third order from InayaCorner!', 5],
];

async function seedDemo(ownerId) {
  if (db.value('SELECT COUNT(*) FROM products')) return;
  const orders = require('../lib/orders');
  const cart = require('../lib/cart');
  const catalog = require('../lib/catalog');
  const { makeI18n } = require('../lib/i18n');

  const owner = ownerId || db.value("SELECT id FROM users WHERE role = 'owner'");
  const pw = (s) => auth.hashPassword(s);

  // Demo staff & sellers (clearly marked; remove before launch)
  const adminHash = await pw('DemoAdmin@2026');
  db.run(
    "INSERT INTO users (role, name, email, phone, password_hash, permissions, is_demo) VALUES ('admin', 'Demo Admin', 'admin@inayacorner.test', '01700000010', ?, ?, 1)",
    adminHash, JSON.stringify(['orders', 'products', 'customers', 'reviews', 'reports']),
  );
  const sellerHash = await pw('DemoSeller@2026');
  const sellers = { official: owner };
  for (const [key, name, email, phone, shop, slug, rate, dbn, den] of [
    ['rupkotha', 'Nusrat Karim', 'rupkotha@inayacorner.test', '01700000020', 'Rupkotha Fashion House', 'rupkotha-fashion-house', 12, 'দেশীয় ফ্যাশন ও লাইফস্টাইলের বিশ্বস্ত সেলার।', 'A trusted seller of deshi fashion and lifestyle.'],
    ['glowgrace', 'Sadia Rahman', 'glowgrace@inayacorner.test', '01700000030', 'Glow & Grace Beauty', 'glow-and-grace-beauty', 15, 'বিউটি, স্কিনকেয়ার ও জুয়েলারির শপ।', 'Beauty, skincare and jewelry shop.'],
  ]) {
    const r = db.run("INSERT INTO users (role, name, email, phone, password_hash, is_demo) VALUES ('seller', ?, ?, ?, ?, 1)", name, email, phone, sellerHash);
    db.run('INSERT INTO seller_profiles (user_id, shop_name, shop_slug, description_bn, description_en, commission_rate) VALUES (?, ?, ?, ?, ?, ?)', r.lastInsertRowid, shop, slug, dbn, den, rate);
    sellers[key] = r.lastInsertRowid;
  }

  // Demo customers
  const custHash = await pw('DemoCustomer@2026');
  const customers = [];
  const main = db.run(
    "INSERT INTO users (role, name, email, phone, password_hash, loyalty_points, is_demo) VALUES ('customer', 'Demo Customer', 'customer@inayacorner.test', '01700000001', ?, 50, 1)",
    custHash,
  );
  customers.push(main.lastInsertRowid);
  db.run("INSERT INTO loyalty_transactions (user_id, points, reason) VALUES (?, 50, 'signup')", main.lastInsertRowid);
  db.run(
    "INSERT INTO addresses (user_id, label, full_name, phone, district, area, address_line, is_default) VALUES (?, 'Home', 'Demo Customer', '01700000001', 'Cumilla', 'Nangalkot', 'House 12, Daulkhar Bazar Road', 1)",
    main.lastInsertRowid,
  );
  REVIEWERS.forEach(([name], i) => {
    const r = db.run(
      "INSERT INTO users (role, name, phone, password_hash, is_demo) VALUES ('customer', ?, ?, ?, 1)",
      name, '0181' + String(1000000 + i * 7919).slice(-7), custHash,
    );
    customers.push(r.lastInsertRowid);
  });

  // Products
  const catIds = Object.fromEntries(db.all('SELECT slug, id FROM categories').map((c) => [c.slug, c.id]));
  PRODUCTS.forEach((p, i) => {
    const feats = FEATURES[p.type] || [];
    const descEn = `${p.sen}\n\n## Highlights\n${feats.map((f) => '- ' + f[0]).join('\n')}\n\n**Delivery:** Cash on Delivery available all over Bangladesh.`;
    const descBn = `${p.sbn}\n\n## বৈশিষ্ট্য\n${feats.map((f) => '- ' + f[1]).join('\n')}\n\n**ডেলিভারি:** সারা বাংলাদেশে ক্যাশ অন ডেলিভারি সুবিধা।`;
    const hasVariants = p.variants && p.variants.length ? 1 : 0;
    const stock = hasVariants ? p.variants.reduce((s, x) => s + x.stock, 0) : p.stock || 20;
    const ageDays = (i * 37) % 58 + (i % 5) * 0.3;
    const r = db.run(
      `INSERT INTO products (seller_id, category_id, slug, sku, name_bn, name_en, short_desc_bn, short_desc_en, description_bn, description_en,
        brand, tags, price, compare_price, stock, has_variants, status, is_featured, is_trending, sold_count, view_count, is_demo, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, 1, ?, ?)`,
      sellers[p.seller], catIds[p.cat], p.slug, 'IC-' + String(1001 + i), p.bn, p.en, p.sbn, p.sen, descBn, descEn,
      p.brand || null, [p.type, p.cat.replace(/-/g, ' ')].join(', '), p.price, p.compare || null, stock, hasVariants,
      p.featured ? 1 : 0, p.trending ? 1 : 0, p.sold || 0, (p.sold || 10) * 9 + (i * 13) % 50, daysAgo(ageDays), daysAgo(ageDays),
    );
    const pid = r.lastInsertRowid;
    for (let n = 1; n <= 3; n++) db.run('INSERT INTO product_images (product_id, path, sort_order) VALUES (?, ?, ?)', pid, `/img/products/${p.slug}-${n}.svg`, n - 1);
    if (hasVariants) {
      for (const x of p.variants) {
        db.run('INSERT INTO product_variants (product_id, size, color, color_hex, price, stock) VALUES (?, ?, ?, ?, ?, ?)', pid, x.size, x.color, x.color_hex, x.price, x.stock);
      }
    }
  });

  // Reviews (approved, from demo customers)
  const productIds = db.all('SELECT id FROM products ORDER BY id').map((r) => r.id);
  productIds.forEach((pid, i) => {
    const count = i % 4 === 3 ? 0 : (i % 3) + 1;
    for (let j = 0; j < count; j++) {
      const ri = (i * 7 + j * 5) % REVIEWERS.length;
      const [name, comment, rating] = REVIEWERS[ri];
      const userId = customers[ri + 1];
      const featured = rating === 5 && comment.length > 55 && (i + j) % 5 === 0 ? 1 : 0;
      db.run(
        "INSERT OR IGNORE INTO reviews (product_id, user_id, author_name, rating, comment, is_verified, status, is_featured, created_at) VALUES (?, ?, ?, ?, ?, 1, 'approved', ?, ?)",
        pid, userId, name, rating, comment, featured, daysAgo((i * 3 + j * 2) % 40 + 1),
      );
    }
    catalog.refreshRating(pid);
  });
  if (db.value('SELECT COUNT(*) FROM reviews WHERE is_featured = 1') < 4) {
    db.run("UPDATE reviews SET is_featured = 1 WHERE id IN (SELECT id FROM reviews WHERE rating = 5 ORDER BY LENGTH(comment) DESC LIMIT 6)");
  }

  // Demo orders over the last two weeks (real order flow, then backdated)
  const i18n = makeI18n('en');
  const plan = [
    [0, ['delivered'], 13, 'cod'], [1, ['delivered'], 12, 'cod'], [2, ['delivered'], 11, 'bkash'], [3, ['delivered'], 10, 'cod'],
    [4, ['delivered'], 9, 'cod'], [5, ['shipped'], 7, 'cod'], [6, ['delivered'], 8, 'cod'], [7, ['cancelled'], 6, 'cod'],
    [8, ['processing'], 4, 'cod'], [9, ['shipped'], 3, 'nagad'], [10, ['confirmed'], 2, 'cod'], [11, ['delivered'], 6, 'cod'],
    [0, ['pending'], 1, 'cod'], [3, ['confirmed'], 1, 'cod'], [12, ['pending'], 0, 'cod'], [5, ['pending'], 0, 'bkash'],
  ];
  const districts = ['Cumilla', 'Dhaka', 'Chattogram', 'Sylhet', 'Cumilla', 'Feni', 'Dhaka', 'Rajshahi', 'Cumilla', 'Khulna', 'Noakhali', 'Dhaka', 'Cumilla'];
  plan.forEach(([ci, statuses, ago, method], k) => {
    const userId = customers[ci];
    const user = db.get('SELECT * FROM users WHERE id = ?', userId);
    const picks = [productIds[(k * 11) % productIds.length], productIds[(k * 17 + 5) % productIds.length]].slice(0, 1 + (k % 2));
    for (const pid of picks) {
      const variant = db.get('SELECT id FROM product_variants WHERE product_id = ? AND stock > 0 ORDER BY id LIMIT 1', pid);
      db.run('INSERT OR IGNORE INTO cart_items (user_id, product_id, variant_id, quantity) VALUES (?, ?, ?, ?)', userId, pid, variant ? variant.id : 0, 1 + (k % 2));
    }
    const fakeReq = { user, session: {} };
    const c = cart.load(fakeReq, i18n);
    if (!c.items.length) return;
    const district = districts[k % districts.length];
    const totals = orders.computeTotals({ cart: c, district, user });
    const placed = orders.placeOrder({
      user, cart: c, totals, method, mode: method === 'cod' ? 'offline' : 'demo', lang: k % 2 ? 'en' : 'bn',
      customer: { name: user.name, phone: user.phone, email: user.email, district, area: district === 'Cumilla' ? 'Kotwali' : 'Sadar', address: `House ${10 + k}, Road ${3 + (k % 7)}` },
    });
    cart.clear(fakeReq);
    const order = db.get('SELECT * FROM orders WHERE id = ?', placed.id);
    orders.createPayment(order, { method, provider: method === 'cod' ? 'cod' : 'demo', mode: method === 'cod' ? 'offline' : 'demo', tranId: `${order.order_number}-SEED` });
    if (method !== 'cod') {
      const p = db.get('SELECT id FROM payments WHERE order_id = ?', order.id);
      orders.setPaymentStatus(p.id, 'paid', { providerTrx: 'TEST-SEED' + k, raw: { demo: true } });
    }
    const target = statuses[0];
    const path = { pending: [], confirmed: ['confirmed'], processing: ['confirmed', 'processing'], shipped: ['confirmed', 'processing', 'shipped'], delivered: ['confirmed', 'processing', 'shipped', 'delivered'], cancelled: ['cancelled'] }[target];
    for (const s of path) orders.updateStatus(order.id, s, { by: owner, note: s === 'cancelled' ? 'Customer changed mind' : null });
    const created = daysAgo(ago, (k * 5) % 11);
    db.run('UPDATE orders SET created_at = ?, updated_at = ? WHERE id = ?', created, created, order.id);
    const hist = db.all('SELECT id FROM order_status_history WHERE order_id = ? ORDER BY id', order.id);
    hist.forEach((hst, idx) => db.run('UPDATE order_status_history SET created_at = ? WHERE id = ?', daysAgo(Math.max(0, ago - idx * 0.6), (k * 5) % 11), hst.id));
  });

  // Coupons & a running flash sale
  db.run("INSERT INTO coupons (code, description_bn, description_en, type, value, min_order, max_discount, is_active, is_demo) VALUES ('WELCOME10', 'প্রথম অর্ডারে ১০% ছাড় (সর্বোচ্চ ৳৩০০)', '10% off your first order (max ৳300)', 'percent', 10, 1000, 300, 1, 1)");
  db.run("INSERT INTO coupons (code, description_bn, description_en, type, value, min_order, per_user_limit, is_active, is_demo) VALUES ('INAYA200', '৳২,৫০০+ অর্ডারে ৳২০০ ছাড়', '৳200 off orders over ৳2,500', 'fixed', 200, 2500, 2, 1, 1)");
  const fs1 = db.run(
    "INSERT INTO flash_sales (title_bn, title_en, starts_at, ends_at, is_active, is_demo) VALUES ('উইকেন্ড ফ্ল্যাশ সেল', 'Weekend Flash Sale', ?, ?, 1, 1)",
    daysAgo(0, 2), h.sqlDate(new Date(Date.now() + 2 * 86400000 + 7 * 3600000)),
  );
  const flashSlugs = [['velvet-matte-lipstick', 25, 60, 34], ['traditional-golden-jhumka', 30, 50, 31], ['everyday-comfort-sneakers', 20, 30, 12], ['structured-leather-handbag', 25, 25, 9], ['smart-fitness-watch', 35, 40, 27], ['love-heart-ceramic-mug', 20, 80, 41], ['premium-graphic-tshirt', 30, 100, 63], ['luxury-surprise-gift-box', 15, 30, 8]];
  for (const [slug, pct, limit, sold] of flashSlugs) {
    const pid = db.value('SELECT id FROM products WHERE slug = ?', slug);
    if (pid) db.run('INSERT INTO flash_sale_items (flash_sale_id, product_id, discount_percent, quantity_limit, sold) VALUES (?, ?, ?, ?, ?)', fs1.lastInsertRowid, pid, pct, limit, sold);
  }
  console.log(`  Demo data: ${PRODUCTS.length} products, ${plan.length} orders, 2 demo sellers, 1 demo admin, ${customers.length} demo customers.`);
}

async function run({ demo = !config.isProd } = {}) {
  migrate();
  const ownerId = await seedOwner();
  seedCategories();
  seedBanners();
  seedPages();
  if (demo) await seedDemo(ownerId);
}

module.exports = { run };

if (isCli) {
  const demo = args.includes('--no-demo') ? false : args.includes('--demo') ? true : !config.isProd;
  run({ demo })
    .then(() => { console.log('Seed complete.'); process.exit(0); })
    .catch((err) => { console.error(err); process.exit(1); });
}
