-- Értesítések bővítése: határidő-emlékeztetők nyilvántartása és a projektszintű körüzenet jogosultsága.
-- A DatabaseInitializer csak akkor futtatja, ha a notification_reminder tábla még hiányzik.

CREATE TABLE IF NOT EXISTS notification_reminder (
    user_id     CHAR(36)  NOT NULL COMMENT 'Címzett felhasználó',
    entity_type TINYINT   NOT NULL COMMENT '1 = task, 2 = calendar_event',
    entity_id   CHAR(36)  NOT NULL COMMENT 'Feladat vagy esemény azonosítója',
    due_at      DATETIME  NOT NULL COMMENT 'Az a határidő, amelyre az emlékeztető szólt',
    sent_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Kiküldés ideje',

    PRIMARY KEY (user_id, entity_type, entity_id, due_at),

    CONSTRAINT fk_reminder_user FOREIGN KEY (user_id) REFERENCES app_user(id) ON DELETE CASCADE
) ENGINE=InnoDB COMMENT='Elküldött határidő-emlékeztetők (ismétlés ellen)';

-- Jogosultság csak már feltöltött katalógusba kerül; üres adatbázisnál a seed.sql hozza létre.
INSERT INTO permission (id, code, scope, name, description)
SELECT '03000000-0000-4000-8000-000000000029', 'project.notifications.send', 2, 'Értesítés küldése a projektben', 'Egyéni értesítés küldése a projekt tagjainak, szerepkörökre vagy személyekre.'
FROM DUAL
WHERE EXISTS (SELECT 1 FROM permission)
  AND NOT EXISTS (SELECT 1 FROM permission WHERE code = 'project.notifications.send');

INSERT IGNORE INTO role_permission (role_id, permission_id)
SELECT r.id, p.id
FROM app_role r
JOIN permission p ON p.code = 'project.notifications.send'
WHERE r.workspace_id IS NULL AND r.name IN ('Owner', 'Admin', 'Project Manager');
