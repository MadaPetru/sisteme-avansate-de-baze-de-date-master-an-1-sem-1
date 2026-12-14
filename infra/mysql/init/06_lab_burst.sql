USE zilnic;

DELIMITER $$

-- Burst rapid pentru teste Kafka: comenzi paid (apar și în Citire Mongo), fără scădere stoc grea.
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
    VALUES (
      v_customer,
      'laborator',
      'paid',
      v_price,
      0,
      CONCAT('burst-', v_i),
      DATE_ADD(NOW(), INTERVAL 1 HOUR)
    );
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
