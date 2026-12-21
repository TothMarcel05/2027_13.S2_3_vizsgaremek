-- Hitelesítés megerősítése:
--   app_user.failed_login_count, app_user.lockout_until  -> fiókzárolás 10 sikertelen próbálkozás után
--   user_session.previous_token_hash                     -> refresh token újrahasználat észlelése
-- A DatabaseInitializer csak akkor futtatja, ha a user_session.previous_token_hash oszlop még hiányzik.

ALTER TABLE app_user
    ADD COLUMN failed_login_count INT NOT NULL DEFAULT 0 COMMENT 'Egymást követő sikertelen bejelentkezések száma',
    ADD COLUMN lockout_until TIMESTAMP NULL DEFAULT NULL COMMENT 'Zárolás vége, NULL = nincs zárolva';

ALTER TABLE user_session
    ADD COLUMN previous_token_hash VARCHAR(64) NULL COMMENT 'Az utolsó rotáció előtti refresh token hash (újrahasználat-észleléshez)' AFTER refresh_token_hash;

CREATE INDEX idx_session_prev_hash ON user_session(previous_token_hash);
