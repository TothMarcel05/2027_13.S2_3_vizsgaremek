-- Felhasználói bemutatkozás: app_user.bio
-- A DatabaseInitializer csak akkor futtatja, ha az oszlop még hiányzik.

ALTER TABLE app_user
    ADD COLUMN bio VARCHAR(500) NULL COMMENT 'Rövid bemutatkozás' AFTER avatar_url;
