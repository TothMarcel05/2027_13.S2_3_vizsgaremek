-- Csevegőszoba némítása: chat_room_member.is_muted
-- A DatabaseInitializer csak akkor futtatja, ha az oszlop még hiányzik.

ALTER TABLE chat_room_member
    ADD COLUMN is_muted BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'Némított szoba: nem készül értesítés az új üzenetekről';
