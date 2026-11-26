-- InayaCorner database schema (SQLite). Idempotent: safe to run on every start.
-- All timestamps are stored in UTC as 'YYYY-MM-DD HH:MM:SS' and shown in Asia/Dhaka time.

CREATE TABLE IF NOT EXISTS users (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  role            TEXT NOT NULL CHECK (role IN ('owner','admin','seller','customer')),
  name            TEXT NOT NULL,
  email           TEXT UNIQUE,
  phone           TEXT UNIQUE,
  password_hash   TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','blocked')),
  permissions     TEXT NOT NULL DEFAULT '[]',
  loyalty_points  INTEGER NOT NULL DEFAULT 0,
  is_demo         INTEGER NOT NULL DEFAULT 0,
  last_login_at   TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);

CREATE TABLE IF NOT EXISTS seller_profiles (
  user_id          INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  shop_name        TEXT NOT NULL,
  shop_slug        TEXT NOT NULL UNIQUE,
  description_bn   TEXT,
  description_en   TEXT,
  logo             TEXT,
  commission_rate  REAL NOT NULL DEFAULT 10,
  is_official      INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS addresses (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label         TEXT,
  full_name     TEXT NOT NULL,
  phone         TEXT NOT NULL,
  district      TEXT NOT NULL,
  area          TEXT NOT NULL,
  address_line  TEXT NOT NULL,
  is_default    INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_addresses_user ON addresses(user_id);

CREATE TABLE IF NOT EXISTS categories (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  parent_id       INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  slug            TEXT NOT NULL UNIQUE,
  name_bn         TEXT NOT NULL,
  name_en         TEXT NOT NULL,
  description_bn  TEXT,
  description_en  TEXT,
  image           TEXT,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  is_featured     INTEGER NOT NULL DEFAULT 0,
  is_active       INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_categories_parent ON categories(parent_id);

CREATE TABLE IF NOT EXISTS products (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  seller_id       INTEGER NOT NULL REFERENCES users(id),
  category_id     INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  slug            TEXT NOT NULL UNIQUE,
  sku             TEXT,
  name_bn         TEXT NOT NULL,
  name_en         TEXT NOT NULL,
  short_desc_bn   TEXT,
  short_desc_en   TEXT,
  description_bn  TEXT,
  description_en  TEXT,
  brand           TEXT,
  tags            TEXT,
  price           REAL NOT NULL CHECK (price >= 0),
  compare_price   REAL,
  stock           INTEGER NOT NULL DEFAULT 0,
  has_variants    INTEGER NOT NULL DEFAULT 0,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','pending','active','inactive','rejected')),
  review_note     TEXT,
  is_featured     INTEGER NOT NULL DEFAULT 0,
  is_trending     INTEGER NOT NULL DEFAULT 0,
  sold_count      INTEGER NOT NULL DEFAULT 0,
  view_count      INTEGER NOT NULL DEFAULT 0,
  rating_avg      REAL NOT NULL DEFAULT 0,
  rating_count    INTEGER NOT NULL DEFAULT 0,
  is_demo         INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_seller ON products(seller_id);
CREATE INDEX IF NOT EXISTS idx_products_status ON products(status);

CREATE TABLE IF NOT EXISTS product_images (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  path        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images(product_id);

CREATE TABLE IF NOT EXISTS product_variants (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size        TEXT,
  color       TEXT,
  color_hex   TEXT,
  sku         TEXT,
  price       REAL,
  stock       INTEGER NOT NULL DEFAULT 0,
  is_active   INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);

-- variant_id = 0 means "no variant" (keeps the UNIQUE constraint meaningful)
CREATE TABLE IF NOT EXISTS cart_items (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  variant_id  INTEGER NOT NULL DEFAULT 0,
  quantity    INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, product_id, variant_id)
);

CREATE TABLE IF NOT EXISTS wishlist (
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_number     TEXT NOT NULL UNIQUE,
  user_id          INTEGER REFERENCES users(id) ON DELETE SET NULL,
  customer_name    TEXT NOT NULL,
  customer_phone   TEXT NOT NULL,
  customer_email   TEXT,
  ship_district    TEXT NOT NULL,
  ship_area        TEXT NOT NULL,
  ship_address     TEXT NOT NULL,
  ship_zone        TEXT NOT NULL,
  note             TEXT,
  subtotal         REAL NOT NULL,
  shipping_fee     REAL NOT NULL DEFAULT 0,
  discount         REAL NOT NULL DEFAULT 0,
  coupon_code      TEXT,
  points_used      INTEGER NOT NULL DEFAULT 0,
  points_discount  REAL NOT NULL DEFAULT 0,
  total            REAL NOT NULL,
  payment_method   TEXT NOT NULL,
  payment_mode     TEXT NOT NULL DEFAULT 'offline',
  payment_status   TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid','pending','paid','failed','refunded')),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','processing','shipped','delivered','cancelled')),
  points_earned    INTEGER NOT NULL DEFAULT 0,
  stock_restored   INTEGER NOT NULL DEFAULT 0,
  courier          TEXT,
  tracking_code    TEXT,
  cancel_reason    TEXT,
  lang             TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id         INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       INTEGER REFERENCES products(id) ON DELETE SET NULL,
  variant_id       INTEGER NOT NULL DEFAULT 0,
  seller_id        INTEGER REFERENCES users(id) ON DELETE SET NULL,
  flash_item_id    INTEGER,
  name_bn          TEXT NOT NULL,
  name_en          TEXT NOT NULL,
  variant_label    TEXT,
  image            TEXT,
  unit_price       REAL NOT NULL,
  quantity         INTEGER NOT NULL CHECK (quantity > 0),
  line_total       REAL NOT NULL,
  commission_rate  REAL NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_seller ON order_items(seller_id);

CREATE TABLE IF NOT EXISTS order_status_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  status      TEXT NOT NULL,
  note        TEXT,
  changed_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_history_order ON order_status_history(order_id);

CREATE TABLE IF NOT EXISTS payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  method         TEXT NOT NULL,
  provider       TEXT NOT NULL,
  mode           TEXT NOT NULL,
  amount         REAL NOT NULL,
  currency       TEXT NOT NULL DEFAULT 'BDT',
  status         TEXT NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','pending','paid','failed','cancelled','refunded')),
  tran_id        TEXT NOT NULL UNIQUE,
  provider_ref   TEXT,
  provider_trx   TEXT,
  payer_account  TEXT,
  raw            TEXT,
  verified_by    INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_ref ON payments(provider_ref);

CREATE TABLE IF NOT EXISTS coupons (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT NOT NULL UNIQUE,
  description_bn  TEXT,
  description_en  TEXT,
  type            TEXT NOT NULL CHECK (type IN ('percent','fixed')),
  value           REAL NOT NULL CHECK (value > 0),
  min_order       REAL NOT NULL DEFAULT 0,
  max_discount    REAL,
  usage_limit     INTEGER,
  per_user_limit  INTEGER,
  used_count      INTEGER NOT NULL DEFAULT 0,
  starts_at       TEXT,
  ends_at         TEXT,
  is_active       INTEGER NOT NULL DEFAULT 1,
  is_demo         INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS coupon_usages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  coupon_id   INTEGER NOT NULL REFERENCES coupons(id) ON DELETE CASCADE,
  order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  user_id     INTEGER,
  phone       TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS flash_sales (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  title_bn    TEXT NOT NULL,
  title_en    TEXT NOT NULL,
  starts_at   TEXT NOT NULL,
  ends_at     TEXT NOT NULL,
  is_active   INTEGER NOT NULL DEFAULT 1,
  is_demo     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS flash_sale_items (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  flash_sale_id     INTEGER NOT NULL REFERENCES flash_sales(id) ON DELETE CASCADE,
  product_id        INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  discount_percent  REAL NOT NULL CHECK (discount_percent > 0 AND discount_percent < 100),
  quantity_limit    INTEGER,
  sold              INTEGER NOT NULL DEFAULT 0,
  UNIQUE (flash_sale_id, product_id)
);

-- One row per product that is currently in a running flash sale (best discount wins).
DROP VIEW IF EXISTS v_active_flash;
CREATE VIEW v_active_flash AS
SELECT fi.product_id            AS product_id,
       MAX(fi.discount_percent) AS flash_pct,
       fi.id                    AS flash_item_id,
       fs.ends_at               AS flash_ends,
       fi.quantity_limit        AS flash_limit,
       fi.sold                  AS flash_sold
FROM flash_sale_items fi
JOIN flash_sales fs ON fs.id = fi.flash_sale_id
WHERE fs.is_active = 1
  AND fs.starts_at <= datetime('now')
  AND fs.ends_at > datetime('now')
  AND (fi.quantity_limit IS NULL OR fi.sold < fi.quantity_limit)
GROUP BY fi.product_id;

CREATE TABLE IF NOT EXISTS banners (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  position      TEXT NOT NULL DEFAULT 'hero' CHECK (position IN ('hero','promo')),
  title_bn      TEXT,
  title_en      TEXT,
  subtitle_bn   TEXT,
  subtitle_en   TEXT,
  button_bn     TEXT,
  button_en     TEXT,
  link          TEXT,
  image         TEXT NOT NULL,
  theme         TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark','light')),
  sort_order    INTEGER NOT NULL DEFAULT 0,
  is_active     INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reviews (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id   INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  author_name  TEXT NOT NULL,
  rating       INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment      TEXT,
  is_verified  INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  is_featured  INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_reviews_user_product ON reviews(product_id, user_id) WHERE user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS pages (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  slug            TEXT NOT NULL UNIQUE,
  title_bn        TEXT NOT NULL,
  title_en        TEXT NOT NULL,
  content_bn      TEXT,
  content_en      TEXT,
  is_active       INTEGER NOT NULL DEFAULT 1,
  show_in_footer  INTEGER NOT NULL DEFAULT 1,
  sort_order      INTEGER NOT NULL DEFAULT 0,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key    TEXT PRIMARY KEY,
  value  TEXT
);

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  email       TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL,
  contact     TEXT NOT NULL,
  message     TEXT NOT NULL,
  is_read     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS loyalty_transactions (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  order_id    INTEGER REFERENCES orders(id) ON DELETE SET NULL,
  points      INTEGER NOT NULL,
  reason      TEXT NOT NULL,
  note        TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_loyalty_user ON loyalty_transactions(user_id);

CREATE TABLE IF NOT EXISTS password_resets (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  used        INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sessions (
  sid      TEXT PRIMARY KEY,
  sess     TEXT NOT NULL,
  expires  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires);

CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER,
  action      TEXT NOT NULL,
  entity      TEXT,
  entity_id   INTEGER,
  details     TEXT,
  ip          TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log(created_at);
