-- Chat olvasottság: chat_room_member.last_read_at
-- A DatabaseInitializer csak akkor futtatja, ha az oszlop még hiányzik.
-- A meglévő előzmény olvasottnak számít, különben minden régi üzenet olvasatlanként jelenne meg.

ALTER TABLE chat_room_member
    ADD COLUMN last_read_at TIMESTAMP NULL DEFAULT NULL COMMENT 'Az utolsó elolvasott üzenet ideje' AFTER joined_at;

UPDATE chat_room_member SET last_read_at = UTC_TIMESTAMP();
