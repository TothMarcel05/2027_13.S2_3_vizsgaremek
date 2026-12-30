-- Projekt-együttműködés: feladatkommentek és tevékenységnapló
--   project_activity_log.project_id  -> projektszintű események (tag hozzáadása / eltávolítása) és projektenkénti lekérdezés
--   a feladat törlése nem törli a naplót (fk_act_task: ON DELETE SET NULL)
--   a használaton kívüli címketáblák (project_label, project_task_label, storage_node_label) megszűnnek
-- A DatabaseInitializer csak akkor futtatja, ha a project_activity_log.project_id oszlop még hiányzik.

DROP TABLE IF EXISTS project_task_label;
DROP TABLE IF EXISTS project_label;
DROP TABLE IF EXISTS storage_node_label;

ALTER TABLE project_activity_log
    ADD COLUMN project_id CHAR(36) NULL COMMENT 'Érintett projekt (projektszintű eseményeknél is)' AFTER id,
    ADD CONSTRAINT fk_act_project FOREIGN KEY (project_id) REFERENCES project(id) ON DELETE CASCADE;

-- A feladat törlése után is megmarad a projekt előzménye (a cím a details mezőben marad).
ALTER TABLE project_activity_log DROP FOREIGN KEY fk_act_task;
ALTER TABLE project_activity_log
    ADD CONSTRAINT fk_act_task FOREIGN KEY (task_id) REFERENCES project_task(id) ON DELETE SET NULL;

-- A meglévő (feladathoz kötött) bejegyzések projektje a feladatból pótolható.
UPDATE project_activity_log a
    JOIN project_task t ON t.id = a.task_id
    SET a.project_id = t.project_id
    WHERE a.project_id IS NULL;

CREATE INDEX idx_activity_project_time ON project_activity_log(project_id, created_at);
CREATE INDEX idx_comment_task_time ON project_comment(task_id, created_at);
