-- ÁSZF elfogadás a regisztrációnál: app_user.terms_accepted_at, app_user.terms_version
-- A DatabaseInitializer csak akkor futtatja, ha a terms_accepted_at oszlop még hiányzik.
-- A korábbi fiókoknál mindkét érték NULL marad.

ALTER TABLE app_user
    ADD COLUMN terms_accepted_at TIMESTAMP NULL DEFAULT NULL COMMENT 'Az ÁSZF elfogadásának ideje, NULL = a fiók az ÁSZF bevezetése előtt jött létre',
    ADD COLUMN terms_version VARCHAR(20) NULL COMMENT 'Az elfogadott ÁSZF verziója';
