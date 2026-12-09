ALTER TABLE users
  ADD COLUMN username VARCHAR(30) NULL AFTER full_name,
  ADD COLUMN profile_photo_url VARCHAR(255) NULL AFTER profile_title;

UPDATE users
   SET username = CONCAT('pelari', user_id)
 WHERE username IS NULL OR username = '';

ALTER TABLE users
  ADD UNIQUE KEY uq_users_username (username);
