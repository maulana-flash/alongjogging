ALTER TABLE advertisements
  ADD COLUMN description TEXT NULL,
  ADD COLUMN media_type VARCHAR(10) NOT NULL DEFAULT 'image';
