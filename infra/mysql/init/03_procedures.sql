USE zilnic;

DELIMITER $$

DROP PROCEDURE IF EXISTS sp_create_order$$
CREATE PROCEDURE sp_create_order(
  IN p_customer_id INT UNSIGNED,
  IN p_channel VARCHAR(32),
  IN p_notes VARCHAR(255)
)
BEGIN
  DECLARE v_exists INT DEFAULT 0;
  DECLARE v_order_id INT UNSIGNED;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT COUNT(*) INTO v_exists FROM customers WHERE id = p_customer_id;
  IF v_exists = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Clientul nu există.';
  END IF;

  INSERT INTO orders (customer_id, channel, status, notes, pickup_slot)
  VALUES (
    p_customer_id,
    IFNULL(p_channel, 'click_collect'),
    'draft',
    p_notes,
    DATE_ADD(NOW(), INTERVAL 2 HOUR)
  );

  SET v_order_id = LAST_INSERT_ID();
  COMMIT;

  SELECT o.*, c.full_name, c.phone
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
   WHERE o.id = v_order_id;
END$$

DROP PROCEDURE IF EXISTS sp_add_order_item$$
CREATE PROCEDURE sp_add_order_item(
  IN p_order_id INT UNSIGNED,
  IN p_product_id INT UNSIGNED,
  IN p_quantity INT
)
BEGIN
  DECLARE v_status VARCHAR(32);
  DECLARE v_price DECIMAL(10,2);
  DECLARE v_stock INT;
  DECLARE v_active TINYINT;
  DECLARE v_existing INT DEFAULT 0;
  DECLARE v_new_qty INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT status INTO v_status FROM orders WHERE id = p_order_id FOR UPDATE;
  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda nu există.';
  END IF;
  IF v_status NOT IN ('draft', 'awaiting_payment') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda nu mai poate fi modificată.';
  END IF;
  IF p_quantity <= 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Cantitatea trebuie să fie pozitivă.';
  END IF;

  SELECT unit_price, is_active INTO v_price, v_active
    FROM products WHERE id = p_product_id;
  IF v_price IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Produsul nu există.';
  END IF;
  IF v_active = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Produsul este inactiv.';
  END IF;

  SET v_stock = fn_available_stock(p_product_id);

  SELECT quantity INTO v_existing
    FROM order_items
   WHERE order_id = p_order_id AND product_id = p_product_id;

  SET v_new_qty = IFNULL(v_existing, 0) + p_quantity;
  IF v_new_qty > v_stock THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stoc insuficient pentru produsul ales.';
  END IF;

  INSERT INTO order_items (order_id, product_id, quantity, unit_price, line_total)
  VALUES (p_order_id, p_product_id, p_quantity, v_price, p_quantity * v_price)
  ON DUPLICATE KEY UPDATE
    quantity = order_items.quantity + VALUES(quantity),
    unit_price = VALUES(unit_price),
    line_total = quantity * VALUES(unit_price);

  UPDATE orders
     SET total_amount = fn_order_total(p_order_id),
         status = 'awaiting_payment'
   WHERE id = p_order_id;

  COMMIT;

  SELECT oi.*, p.name AS product_name, p.sku
    FROM order_items oi
    JOIN products p ON p.id = oi.product_id
   WHERE oi.order_id = p_order_id;
END$$

DROP PROCEDURE IF EXISTS sp_finalize_order$$
CREATE PROCEDURE sp_finalize_order(
  IN p_order_id INT UNSIGNED,
  IN p_method VARCHAR(32)
)
BEGIN
  DECLARE v_status VARCHAR(32);
  DECLARE v_customer INT UNSIGNED;
  DECLARE v_gross DECIMAL(12,2);
  DECLARE v_rate DECIMAL(5,2);
  DECLARE v_discount DECIMAL(12,2);
  DECLARE v_payable DECIMAL(12,2);
  DECLARE v_done INT DEFAULT 0;
  DECLARE v_item_id INT UNSIGNED;
  DECLARE v_product_id INT UNSIGNED;
  DECLARE v_qty INT;
  DECLARE v_stock INT;

  DECLARE cur_items CURSOR FOR
    SELECT id, product_id, quantity
      FROM order_items
     WHERE order_id = p_order_id;

  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT status, customer_id, total_amount
    INTO v_status, v_customer, v_gross
    FROM orders
   WHERE id = p_order_id
   FOR UPDATE;

  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda nu există.';
  END IF;
  IF v_status NOT IN ('draft', 'awaiting_payment') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda a fost deja finalizată sau anulată.';
  END IF;
  IF v_gross IS NULL OR v_gross <= 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda nu are produse.';
  END IF;

  OPEN cur_items;
  read_loop: LOOP
    FETCH cur_items INTO v_item_id, v_product_id, v_qty;
    IF v_done = 1 THEN
      LEAVE read_loop;
    END IF;

    SELECT quantity INTO v_stock FROM inventory WHERE id = v_product_id FOR UPDATE;
    IF v_stock < v_qty THEN
      SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Stocul s-a epuizat în timpul plății.';
    END IF;

    UPDATE inventory
       SET quantity = quantity - v_qty
     WHERE id = v_product_id;
  END LOOP;
  CLOSE cur_items;

  SET v_rate = fn_customer_discount(v_customer);
  SET v_discount = ROUND(v_gross * v_rate, 2);
  SET v_payable = v_gross - v_discount;
  IF v_payable <= 0 THEN
    SET v_payable = 0.01;
  END IF;

  INSERT INTO payments (order_id, method, amount, status)
  VALUES (p_order_id, p_method, v_payable, 'captured');

  UPDATE orders
     SET status = 'paid',
         discount_amount = v_discount,
         total_amount = v_payable
   WHERE id = p_order_id;

  COMMIT;

  SELECT o.*, p.method AS payment_method, p.amount AS paid_amount
    FROM orders o
    JOIN payments p ON p.order_id = o.id
   WHERE o.id = p_order_id;
END$$

DROP PROCEDURE IF EXISTS sp_cancel_order$$
CREATE PROCEDURE sp_cancel_order(IN p_order_id INT UNSIGNED)
BEGIN
  DECLARE v_status VARCHAR(32);
  DECLARE v_done INT DEFAULT 0;
  DECLARE v_product_id INT UNSIGNED;
  DECLARE v_qty INT;

  DECLARE cur_restore CURSOR FOR
    SELECT product_id, quantity
      FROM order_items
     WHERE order_id = p_order_id;

  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT status INTO v_status FROM orders WHERE id = p_order_id FOR UPDATE;
  IF v_status IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda nu există.';
  END IF;
  IF v_status IN ('collected', 'cancelled') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda nu mai poate fi anulată.';
  END IF;

  IF v_status IN ('paid', 'picking', 'ready') THEN
    OPEN cur_restore;
    restore_loop: LOOP
      FETCH cur_restore INTO v_product_id, v_qty;
      IF v_done = 1 THEN
        LEAVE restore_loop;
      END IF;
      UPDATE inventory
         SET quantity = quantity + v_qty
       WHERE id = v_product_id;
    END LOOP;
    CLOSE cur_restore;

    UPDATE payments SET status = 'refunded' WHERE order_id = p_order_id;
  END IF;

  UPDATE orders SET status = 'cancelled' WHERE id = p_order_id;
  COMMIT;

  SELECT * FROM orders WHERE id = p_order_id;
END$$

DROP PROCEDURE IF EXISTS sp_adjust_inventory$$
CREATE PROCEDURE sp_adjust_inventory(
  IN p_product_id INT UNSIGNED,
  IN p_delta INT,
  IN p_reason VARCHAR(128)
)
BEGIN
  DECLARE v_qty INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;

  SELECT quantity INTO v_qty FROM inventory WHERE id = p_product_id FOR UPDATE;
  IF v_qty IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Nu există stoc pentru produs.';
  END IF;
  IF v_qty + p_delta < 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Ajustarea ar duce stocul sub zero.';
  END IF;
  IF p_delta = 0 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Delta trebuie să fie diferit de zero.';
  END IF;

  UPDATE inventory
     SET quantity = quantity + p_delta
   WHERE id = p_product_id;

  COMMIT;

  SELECT i.*, p.name, p.sku, p_reason AS reason
    FROM inventory i
    JOIN products p ON p.id = i.id
   WHERE i.id = p_product_id;
END$$

DROP PROCEDURE IF EXISTS sp_daily_sales_report$$
CREATE PROCEDURE sp_daily_sales_report(IN p_date DATE)
BEGIN
  DECLARE v_done INT DEFAULT 0;
  DECLARE v_order_id INT UNSIGNED;
  DECLARE v_total DECIMAL(12,2);
  DECLARE v_count INT DEFAULT 0;
  DECLARE v_sum DECIMAL(12,2) DEFAULT 0.00;
  DECLARE v_cancelled INT DEFAULT 0;

  DECLARE cur_sales CURSOR FOR
    SELECT id, total_amount
      FROM orders
     WHERE DATE(created_at) = p_date
       AND status IN ('paid', 'picking', 'ready', 'collected');

  DECLARE CONTINUE HANDLER FOR NOT FOUND SET v_done = 1;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    RESIGNAL;
  END;

  OPEN cur_sales;
  sales_loop: LOOP
    FETCH cur_sales INTO v_order_id, v_total;
    IF v_done = 1 THEN
      LEAVE sales_loop;
    END IF;
    SET v_count = v_count + 1;
    SET v_sum = v_sum + v_total;
  END LOOP;
  CLOSE cur_sales;

  SELECT COUNT(*) INTO v_cancelled
    FROM orders
   WHERE DATE(created_at) = p_date AND status = 'cancelled';

  SELECT
    p_date AS report_date,
    v_count AS paid_orders,
    v_sum AS paid_amount,
    v_cancelled AS cancelled_orders,
    CASE WHEN v_count = 0 THEN 0 ELSE ROUND(v_sum / v_count, 2) END AS avg_ticket;
END$$

DROP PROCEDURE IF EXISTS sp_list_customers$$
CREATE PROCEDURE sp_list_customers()
BEGIN
  SELECT id, full_name, phone, email, loyalty_code, created_at,
         fn_customer_discount(id) AS discount_rate
    FROM customers
   ORDER BY full_name;
END$$

DROP PROCEDURE IF EXISTS sp_list_products$$
CREATE PROCEDURE sp_list_products()
BEGIN
  SELECT p.id, p.sku, p.name, p.category, p.unit, p.unit_price, p.vat_rate, p.is_active,
         i.quantity, i.reorder_level,
         fn_available_stock(p.id) AS available_stock
    FROM products p
    JOIN inventory i ON i.id = p.id
   ORDER BY p.category, p.name;
END$$

DROP PROCEDURE IF EXISTS sp_list_inventory$$
CREATE PROCEDURE sp_list_inventory()
BEGIN
  SELECT p.id AS product_id, p.sku, p.name, p.category, i.quantity, i.reorder_level, i.updated_at,
         CASE WHEN i.quantity <= i.reorder_level THEN 1 ELSE 0 END AS is_low
    FROM inventory i
    JOIN products p ON p.id = i.id
   ORDER BY is_low DESC, i.quantity ASC, p.name;
END$$

DROP PROCEDURE IF EXISTS sp_list_orders$$
CREATE PROCEDURE sp_list_orders()
BEGIN
  SELECT o.id, o.customer_id, c.full_name, c.phone, o.channel, o.status,
         o.total_amount, o.discount_amount, o.pickup_slot, o.notes, o.created_at, o.updated_at
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
   ORDER BY o.created_at DESC
   LIMIT 200;
END$$

DROP PROCEDURE IF EXISTS sp_get_order_details$$
CREATE PROCEDURE sp_get_order_details(IN p_order_id INT UNSIGNED)
BEGIN
  SELECT o.*, c.full_name, c.phone, c.loyalty_code
    FROM orders o
    JOIN customers c ON c.id = o.customer_id
   WHERE o.id = p_order_id;

  SELECT oi.*, p.name AS product_name, p.sku, p.category
    FROM order_items oi
    JOIN products p ON p.id = oi.product_id
   WHERE oi.order_id = p_order_id
   ORDER BY oi.id;

  SELECT * FROM payments WHERE order_id = p_order_id;
END$$

DROP PROCEDURE IF EXISTS sp_mark_order_status$$
CREATE PROCEDURE sp_mark_order_status(
  IN p_order_id INT UNSIGNED,
  IN p_status VARCHAR(32)
)
BEGIN
  DECLARE v_current VARCHAR(32);

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  START TRANSACTION;
  SELECT status INTO v_current FROM orders WHERE id = p_order_id FOR UPDATE;
  IF v_current IS NULL THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Comanda nu există.';
  END IF;
  IF p_status NOT IN ('picking', 'ready', 'collected') THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Tranziție de status invalidă din acest ecran.';
  END IF;

  UPDATE orders SET status = p_status WHERE id = p_order_id;
  COMMIT;
  SELECT * FROM orders WHERE id = p_order_id;
END$$

DROP PROCEDURE IF EXISTS sp_source_counts$$
CREATE PROCEDURE sp_source_counts()
BEGIN
  SELECT
    (SELECT COUNT(*) FROM customers) AS customers,
    (SELECT COUNT(*) FROM products) AS products,
    (SELECT COUNT(*) FROM inventory) AS inventory,
    (SELECT COUNT(*) FROM orders) AS orders,
    (SELECT COUNT(*) FROM order_items) AS order_items,
    (SELECT COUNT(*) FROM payments) AS payments,
    UNIX_TIMESTAMP(NOW(3)) * 1000 AS captured_at_ms;
END$$

DROP PROCEDURE IF EXISTS sp_chaos_burst_orders$$
CREATE PROCEDURE sp_chaos_burst_orders(IN p_count INT)
BEGIN
  DECLARE v_i INT DEFAULT 0;
  DECLARE v_customer INT UNSIGNED;
  DECLARE v_product INT UNSIGNED;
  DECLARE v_order INT UNSIGNED;
  DECLARE v_price DECIMAL(10,2);
  DECLARE v_max_cust INT;
  DECLARE v_max_prod INT;

  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    ROLLBACK;
    RESIGNAL;
  END;

  IF p_count IS NULL OR p_count < 1 OR p_count > 2000 THEN
    SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Numărul de comenzi trebuie să fie între 1 și 2000.';
  END IF;

  SELECT MAX(id) INTO v_max_cust FROM customers;
  SELECT MAX(id) INTO v_max_prod FROM products;

  START TRANSACTION;
  WHILE v_i < p_count DO
    SET v_customer = 1 + (v_i MOD v_max_cust);
    SET v_product = 1 + ((v_i * 3) MOD v_max_prod);
    SELECT unit_price INTO v_price FROM products WHERE id = v_product;

    INSERT INTO orders (customer_id, channel, status, total_amount, discount_amount, notes, pickup_slot)
    VALUES (v_customer, 'laborator', 'paid', v_price, 0, CONCAT('burst-', v_i), DATE_ADD(NOW(), INTERVAL 1 HOUR));
    SET v_order = LAST_INSERT_ID();

    INSERT INTO order_items (order_id, product_id, quantity, unit_price, line_total)
    VALUES (v_order, v_product, 1, v_price, v_price);

    INSERT INTO payments (order_id, method, amount, status)
    VALUES (v_order, 'card', v_price, 'captured');

    SET v_i = v_i + 1;
  END WHILE;
  COMMIT;

  SELECT
    p_count AS requested,
    (SELECT COUNT(*) FROM orders WHERE channel = 'laborator') AS laborator_orders,
    (SELECT COUNT(*) FROM orders) AS orders_total;
END$$

DELIMITER ;
