-- Feladat verziószáma ütközésészleléshez: project_task.version
-- A DatabaseInitializer csak akkor futtatja, ha az oszlop még hiányzik.

ALTER TABLE project_task
    ADD COLUMN version INT NOT NULL DEFAULT 1 COMMENT 'Verziószám ütközésészleléshez' AFTER updated_at;
