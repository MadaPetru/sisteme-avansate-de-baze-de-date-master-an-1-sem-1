USE zilnic;

DELIMITER $$

DROP FUNCTION IF EXISTS fn_available_stock$$
CREATE FUNCTION fn_available_stock(p_product_id INT UNSIGNED)
RETURNS INT
READS SQL DATA
DETERMINISTIC
BEGIN
  DECLARE v_qty INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    RETURN -1;
  END;

  SELECT i.quantity
    INTO v_qty
    FROM inventory i
   WHERE i.id = p_product_id;

  RETURN IFNULL(v_qty, 0);
END$$

DROP FUNCTION IF EXISTS fn_order_total$$
CREATE FUNCTION fn_order_total(p_order_id INT UNSIGNED)
RETURNS DECIMAL(12,2)
READS SQL DATA
DETERMINISTIC
BEGIN
  DECLARE v_total DECIMAL(12,2) DEFAULT 0.00;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    RETURN -1;
  END;

  SELECT IFNULL(SUM(oi.line_total), 0.00)
    INTO v_total
    FROM order_items oi
   WHERE oi.order_id = p_order_id;

  RETURN v_total;
END$$

DROP FUNCTION IF EXISTS fn_customer_discount$$
CREATE FUNCTION fn_customer_discount(p_customer_id INT UNSIGNED)
RETURNS DECIMAL(5,2)
READS SQL DATA
DETERMINISTIC
BEGIN
  DECLARE v_paid_orders INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    RETURN 0.00;
  END;

  SELECT COUNT(*)
    INTO v_paid_orders
    FROM orders o
   WHERE o.customer_id = p_customer_id
     AND o.status IN ('paid', 'picking', 'ready', 'collected');

  IF v_paid_orders >= 8 THEN
    RETURN 0.10;
  ELSEIF v_paid_orders >= 3 THEN
    RETURN 0.05;
  END IF;

  RETURN 0.00;
END$$

DELIMITER ;
