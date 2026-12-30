-- ============================================================
-- Meglévő adatbázis frissítése: project.code és project.color
--
-- Fejlesztői környezetben a backend induláskor magától lefuttatja, ha hiányzik (DatabaseInitializer).
-- Kézzel is futtatható. Többször is biztonságos (félbemaradt futás után is), adatot nem töröl.
-- Üres adatbázisnál nem kell, ott az adatbázis.sql már tartalmazza az oszlopokat.
-- ============================================================
USE TMD_KM_ProjectManagerApp;

-- A MySQL-ben nincs ADD COLUMN IF NOT EXISTS, ezért a feltételes lépések előkészített utasítások.

-- 1. Hiányzó oszlopok hozzáadása (a kód még lehet NULL, amíg ki nem töltjük)
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'project' AND column_name = 'code') = 0,
    'ALTER TABLE project ADD COLUMN code CHAR(5) NULL AFTER name',
    'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl = IF((SELECT COUNT(*) FROM information_schema.columns
        WHERE table_schema = DATABASE() AND table_name = 'project' AND column_name = 'color') = 0,
    'ALTER TABLE project ADD COLUMN color CHAR(7) NULL AFTER code',
    'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 2. Hiányzó értékek kitöltése: a seed projektek a seed.sql értékeit kapják, minden más projekt
--    az azonosítójából képzett 5 karakteres kódot és az alapértelmezett színt.
--    A már érvényes értékek megmaradnak; az updated_at = updated_at megőrzi a módosítás idejét.
UPDATE project SET
    color = CASE
        WHEN color REGEXP '^#[0-9A-Fa-f]{6}$' THEN color
        ELSE CASE id
            WHEN '05000000-0000-4000-8000-000000000002' THEN '#5C8A72'
            WHEN '05000000-0000-4000-8000-000000000003' THEN '#5F739C'
            WHEN '05000000-0000-4000-8000-000000000004' THEN '#7A6A58'
            WHEN '05000000-0000-4000-8000-000000000005' THEN '#A8503A'
            WHEN '05000000-0000-4000-8000-000000000006' THEN '#C2953B'
            WHEN '05000000-0000-4000-8000-000000000007' THEN '#4F7F8C'
            WHEN '05000000-0000-4000-8000-000000000008' THEN '#8A6A8F'
            WHEN '05000000-0000-4000-8000-000000000009' THEN '#7E8F5E'
            ELSE '#C87D55'
        END
    END,
    code = CASE
        WHEN code REGEXP '^[A-Za-z0-9]{5}$' THEN code
        ELSE CASE id
            WHEN '05000000-0000-4000-8000-000000000001' THEN 'PORT1'
            WHEN '05000000-0000-4000-8000-000000000002' THEN 'MOBV2'
            WHEN '05000000-0000-4000-8000-000000000003' THEN 'APIMG'
            WHEN '05000000-0000-4000-8000-000000000004' THEN 'CRM01'
            WHEN '05000000-0000-4000-8000-000000000005' THEN 'BUG25'
            WHEN '05000000-0000-4000-8000-000000000006' THEN 'KAMP6'
            WHEN '05000000-0000-4000-8000-000000000007' THEN 'WEB07'
            WHEN '05000000-0000-4000-8000-000000000008' THEN 'VIZSG'
            WHEN '05000000-0000-4000-8000-000000000009' THEN 'DOCS9'
            ELSE UPPER(SUBSTRING(MD5(id), 1, 5))
        END
    END,
    updated_at = updated_at
WHERE id IS NOT NULL
    AND (code IS NULL OR color IS NULL
        OR code NOT REGEXP '^[A-Za-z0-9]{5}$' OR color NOT REGEXP '^#[0-9A-Fa-f]{6}$');

-- 3. Kötelezővé tétel
ALTER TABLE project
    MODIFY COLUMN code  CHAR(5) NOT NULL COMMENT '5 karakteres vizuális azonosító (A-Z, 0-9)',
    MODIFY COLUMN color CHAR(7) NOT NULL DEFAULT '#C87D55' COMMENT 'Az azonosítóhoz tartozó szín (#RRGGBB)';

-- 4. Hiányzó ellenőrző megszorítások
SET @ddl = IF((SELECT COUNT(*) FROM information_schema.table_constraints
        WHERE table_schema = DATABASE() AND table_name = 'project' AND constraint_name = 'chk_project_code') = 0,
    'ALTER TABLE project ADD CONSTRAINT chk_project_code CHECK (code REGEXP ''^[A-Z0-9]{5}$'')',
    'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

SET @ddl = IF((SELECT COUNT(*) FROM information_schema.table_constraints
        WHERE table_schema = DATABASE() AND table_name = 'project' AND constraint_name = 'chk_project_color') = 0,
    'ALTER TABLE project ADD CONSTRAINT chk_project_color CHECK (color REGEXP ''^#[0-9A-F]{6}$'')',
    'DO 0');
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
