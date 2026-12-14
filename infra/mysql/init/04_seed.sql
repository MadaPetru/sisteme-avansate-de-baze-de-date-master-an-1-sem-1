USE zilnic;

INSERT INTO customers (full_name, phone, email, loyalty_code) VALUES
  ('Elena Popa',      '+40722100101', 'elena.popa@example.com',      'ZIL-1001'),
  ('Mihai Ionescu',   '+40722100102', 'mihai.ionescu@example.com',   'ZIL-1002'),
  ('Ana Georgescu',   '+40722100103', 'ana.georgescu@example.com',   'ZIL-1003'),
  ('Radu Marinescu',  '+40722100104', 'radu.marinescu@example.com',  'ZIL-1004'),
  ('Ioana Dobre',     '+40722100105', 'ioana.dobre@example.com',     'ZIL-1005'),
  ('Sorin Enache',    '+40722100106', 'sorin.enache@example.com',    'ZIL-1006');

INSERT INTO products (sku, name, category, unit, unit_price, vat_rate) VALUES
  ('LAP-001', 'Lapte 3.5% 1L',                 'lactate',        'buc',  6.90, 0.09),
  ('LAP-002', 'Iaurt natur 400g',               'lactate',        'buc',  4.50, 0.09),
  ('LAP-003', 'Brânză telemea 300g',            'lactate',        'buc', 12.90, 0.09),
  ('PAN-001', 'Pâine albă 500g',                'panificatie',    'buc',  3.80, 0.09),
  ('PAN-002', 'Chifle burger 6 buc',            'panificatie',    'buc',  7.20, 0.09),
  ('FRU-001', 'Mere Golden 1kg',                'fructe_legume',  'kg',   5.50, 0.09),
  ('FRU-002', 'Banane 1kg',                     'fructe_legume',  'kg',   6.80, 0.09),
  ('FRU-003', 'Roșii ramă 1kg',                 'fructe_legume',  'kg',   9.90, 0.09),
  ('CAR-001', 'Piept de pui 500g',              'carne',          'buc', 18.50, 0.09),
  ('CAR-002', 'Cârnați proaspeți 400g',         'carne',          'buc', 16.40, 0.09),
  ('BAU-001', 'Apă plată 2L',                   'bauturi',        'buc',  3.20, 0.09),
  ('BAU-002', 'Suc portocale 1L',               'bauturi',        'buc',  8.70, 0.09),
  ('CON-001', 'Fasole boabe 400g',              'conserve',       'buc',  5.10, 0.09),
  ('CON-002', 'Roșii cuburi 400g',              'conserve',       'buc',  4.80, 0.09),
  ('IGI-001', 'Săpun lichid 500ml',             'igiena',         'buc', 11.90, 0.19),
  ('IGI-002', 'Hârtie igienică 8 role',         'igiena',         'buc', 14.50, 0.19);

INSERT INTO inventory (id, quantity, reorder_level)
SELECT id,
       CASE category
         WHEN 'lactate' THEN 40
         WHEN 'panificatie' THEN 28
         WHEN 'fructe_legume' THEN 35
         WHEN 'carne' THEN 18
         WHEN 'bauturi' THEN 50
         WHEN 'conserve' THEN 32
         ELSE 22
       END,
       8
  FROM products;

INSERT INTO orders (customer_id, channel, status, total_amount, discount_amount, pickup_slot, notes, created_at)
VALUES
  (1, 'click_collect', 'collected', 0, 0.00, DATE_SUB(NOW(), INTERVAL 3 HOUR), 'Ridicare seară', DATE_SUB(NOW(), INTERVAL 5 HOUR)),
  (2, 'casa',          'paid',      0, 0.00, DATE_ADD(NOW(), INTERVAL 1 HOUR), 'Comandă de la casă', DATE_SUB(NOW(), INTERVAL 20 MINUTE)),
  (3, 'click_collect', 'picking',   0, 0.00, DATE_ADD(NOW(), INTERVAL 45 MINUTE), 'Fără pungă de plastic', DATE_SUB(NOW(), INTERVAL 12 MINUTE));

INSERT INTO order_items (order_id, product_id, quantity, unit_price, line_total) VALUES
  (1, 1,  2,  6.90, 13.80),
  (1, 4,  1,  3.80,  3.80),
  (1, 11, 1,  3.20,  3.20),
  (2, 9,  1, 18.50, 18.50),
  (2, 6,  1,  5.50,  5.50),
  (2, 2,  1,  4.50,  4.50),
  (3, 8,  2,  9.90, 19.80),
  (3, 5,  1,  7.20,  7.20),
  (3, 12, 1,  8.70,  8.70);

UPDATE orders o
   SET total_amount = (SELECT SUM(line_total) FROM order_items oi WHERE oi.order_id = o.id);

INSERT INTO payments (order_id, method, amount, status, paid_at)
SELECT id, 'card', total_amount, 'captured', created_at
  FROM orders
 WHERE status IN ('paid', 'picking', 'ready', 'collected');

UPDATE inventory i
  JOIN (
    SELECT product_id, SUM(quantity) AS sold
      FROM order_items
     GROUP BY product_id
  ) s ON s.product_id = i.id
   SET i.quantity = i.quantity - s.sold;
