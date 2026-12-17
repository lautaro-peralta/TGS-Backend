-- Money columns were created as integer, so cents were rounded away.
-- Run once on a database created before December 2026; it keeps the data and can be repeated.
BEGIN;
ALTER TABLE products        ALTER COLUMN price              TYPE numeric(12, 2);
ALTER TABLE sales           ALTER COLUMN sale_amount        TYPE numeric(12, 2);
ALTER TABLE bribes          ALTER COLUMN total_amount       TYPE numeric(12, 2);
ALTER TABLE bribes          ALTER COLUMN paid_amount        TYPE numeric(12, 2);
ALTER TABLE monthly_reviews ALTER COLUMN total_sales_amount TYPE numeric(12, 2);
COMMIT;
