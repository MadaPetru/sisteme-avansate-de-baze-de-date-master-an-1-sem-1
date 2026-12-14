CREATE DATABASE IF NOT EXISTS zilnic
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE zilnic;

CREATE TABLE customers (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  full_name     VARCHAR(120) NOT NULL,
  phone         VARCHAR(20)  NOT NULL,
  email         VARCHAR(160) NULL,
  loyalty_code  VARCHAR(16)  NOT NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT uq_customers_phone UNIQUE (phone),
  CONSTRAINT uq_customers_loyalty UNIQUE (loyalty_code),
  CONSTRAINT uq_customers_email UNIQUE (email),
  CONSTRAINT chk_customers_phone CHECK (phone REGEXP '^[0-9+][0-9 ]{7,18}$')
) ENGINE=InnoDB;

CREATE TABLE products (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  sku           VARCHAR(32)  NOT NULL,
  name          VARCHAR(160) NOT NULL,
  category      VARCHAR(64)  NOT NULL,
  unit          VARCHAR(16)  NOT NULL DEFAULT 'buc',
  unit_price    DECIMAL(10,2) NOT NULL,
  vat_rate      DECIMAL(4,2)  NOT NULL DEFAULT 0.09,
  is_active     TINYINT(1)    NOT NULL DEFAULT 1,
  CONSTRAINT uq_products_sku UNIQUE (sku),
  CONSTRAINT chk_products_price CHECK (unit_price >= 0),
  CONSTRAINT chk_products_vat CHECK (vat_rate IN (0.00, 0.05, 0.09, 0.19)),
  CONSTRAINT chk_products_category CHECK (category IN (
    'lactate', 'panificatie', 'fructe_legume', 'carne', 'bauturi', 'conserve', 'igiena'
  ))
) ENGINE=InnoDB;

CREATE TABLE inventory (
  id            INT UNSIGNED NOT NULL PRIMARY KEY,
  quantity      INT          NOT NULL DEFAULT 0,
  reorder_level INT          NOT NULL DEFAULT 8,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_inventory_product
    FOREIGN KEY (id) REFERENCES products(id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_inventory_qty CHECK (quantity >= 0),
  CONSTRAINT chk_inventory_reorder CHECK (reorder_level >= 0)
) ENGINE=InnoDB;

CREATE TABLE orders (
  id              INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id     INT UNSIGNED NOT NULL,
  channel         VARCHAR(32)  NOT NULL DEFAULT 'click_collect',
  status          VARCHAR(32)  NOT NULL DEFAULT 'draft',
  total_amount    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  discount_amount DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  pickup_slot     DATETIME     NULL,
  notes           VARCHAR(255) NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_orders_customer
    FOREIGN KEY (customer_id) REFERENCES customers(id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT chk_orders_channel CHECK (channel IN ('click_collect', 'casa', 'laborator')),
  CONSTRAINT chk_orders_status CHECK (status IN (
    'draft', 'awaiting_payment', 'paid', 'picking', 'ready', 'collected', 'cancelled'
  )),
  CONSTRAINT chk_orders_total CHECK (total_amount >= 0),
  CONSTRAINT chk_orders_discount CHECK (discount_amount >= 0),
  INDEX idx_orders_status_created (status, created_at),
  INDEX idx_orders_customer (customer_id)
) ENGINE=InnoDB;

CREATE TABLE order_items (
  id          INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id    INT UNSIGNED NOT NULL,
  product_id  INT UNSIGNED NOT NULL,
  quantity    INT          NOT NULL,
  unit_price  DECIMAL(10,2) NOT NULL,
  line_total  DECIMAL(12,2) NOT NULL,
  CONSTRAINT fk_items_order
    FOREIGN KEY (order_id) REFERENCES orders(id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT fk_items_product
    FOREIGN KEY (product_id) REFERENCES products(id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT uq_items_order_product UNIQUE (order_id, product_id),
  CONSTRAINT chk_items_qty CHECK (quantity > 0),
  CONSTRAINT chk_items_price CHECK (unit_price >= 0),
  INDEX idx_items_product (product_id)
) ENGINE=InnoDB;

CREATE TABLE payments (
  id             INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id       INT UNSIGNED NOT NULL,
  method         VARCHAR(32)  NOT NULL,
  amount         DECIMAL(12,2) NOT NULL,
  status         VARCHAR(32)  NOT NULL DEFAULT 'captured',
  paid_at        DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_payments_order
    FOREIGN KEY (order_id) REFERENCES orders(id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CONSTRAINT uq_payments_order UNIQUE (order_id),
  CONSTRAINT chk_payments_method CHECK (method IN ('card', 'cash', 'voucher')),
  CONSTRAINT chk_payments_status CHECK (status IN ('captured', 'refunded')),
  CONSTRAINT chk_payments_amount CHECK (amount > 0)
) ENGINE=InnoDB;
