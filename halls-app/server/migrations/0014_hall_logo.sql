-- A hall's own logo, uploaded by its owner: printed on its papers (booking
-- confirmation, contract, invoice, work order, schedule), shown at the top of
-- its page and on its page in the customers' app. The file lives with the
-- hall's photos (KV key halls/<hall>/logo-<id>).
ALTER TABLE halls ADD COLUMN logo_key TEXT;
