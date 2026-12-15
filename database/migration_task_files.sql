-- Feladathoz csatolt fájlok: storage_node.task_id
-- A DatabaseInitializer csak akkor futtatja, ha az oszlop még hiányzik.

ALTER TABLE storage_node
    ADD COLUMN task_id CHAR(36) NULL COMMENT 'Feladat, amelyhez a fájl csatolva van' AFTER project_id,
    ADD CONSTRAINT fk_sn_task FOREIGN KEY (task_id) REFERENCES project_task(id) ON DELETE SET NULL;

CREATE INDEX idx_sn_task ON storage_node(task_id);
