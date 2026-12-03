-- Snapvere by Brendigo
CREATE VIRTUAL TABLE IF NOT EXISTS gallery_name_fts USING fts5(media_id UNINDEXED, name, tokenize='trigram');
CREATE VIRTUAL TABLE IF NOT EXISTS gallery_tag_fts USING fts5(name, tokenize='trigram');
CREATE TRIGGER IF NOT EXISTS gallery_name_fts_insert AFTER INSERT ON screenshots BEGIN
    INSERT INTO gallery_name_fts(media_id, name) VALUES (new.id, new.name);
END;
CREATE TRIGGER IF NOT EXISTS gallery_name_fts_update AFTER UPDATE OF id, name ON screenshots
WHEN old.id IS NOT new.id OR old.name IS NOT new.name BEGIN
    DELETE FROM gallery_name_fts WHERE media_id = old.id;
    INSERT INTO gallery_name_fts(media_id, name) VALUES (new.id, new.name);
END;
CREATE TRIGGER IF NOT EXISTS gallery_name_fts_delete AFTER DELETE ON screenshots BEGIN
    DELETE FROM gallery_name_fts WHERE media_id = old.id;
END;
CREATE TRIGGER IF NOT EXISTS gallery_tag_fts_insert AFTER INSERT ON tags BEGIN
    INSERT INTO gallery_tag_fts(rowid, name) VALUES (new.id, new.name);
END;
CREATE TRIGGER IF NOT EXISTS gallery_tag_fts_update AFTER UPDATE OF id, name ON tags BEGIN
    DELETE FROM gallery_tag_fts WHERE rowid = old.id;
    INSERT INTO gallery_tag_fts(rowid, name) VALUES (new.id, new.name);
END;
CREATE TRIGGER IF NOT EXISTS gallery_tag_fts_delete AFTER DELETE ON tags BEGIN
    DELETE FROM gallery_tag_fts WHERE rowid = old.id;
END;
