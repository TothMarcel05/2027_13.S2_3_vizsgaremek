-- Munkaterület-specifikus (egyedi) szerepkörök: app_role.workspace_id
-- NULL = globális alapértelmezett szerepkör; egyébként a munkaterület egyedi szerepköre.
-- A DatabaseInitializer csak akkor futtatja, ha az oszlop még hiányzik.

ALTER TABLE app_role
    ADD COLUMN workspace_id CHAR(36) NULL
        COMMENT 'NULL = globális alapértelmezett szerepkör, egyébként a munkaterület egyedi szerepköre' AFTER id;

ALTER TABLE app_role DROP INDEX `name`;

ALTER TABLE app_role
    ADD UNIQUE KEY uq_app_role_ws_name (workspace_id, name),
    ADD KEY idx_app_role_name (name),
    ADD CONSTRAINT fk_app_role_workspace
        FOREIGN KEY (workspace_id) REFERENCES workspace(id) ON DELETE CASCADE;
