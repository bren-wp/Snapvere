-- Snapvere by Brendigo
CREATE TABLE IF NOT EXISTS media_ocr (
    screenshot_id TEXT PRIMARY KEY NOT NULL REFERENCES screenshots(id) ON DELETE CASCADE,
    source_digest TEXT NOT NULL CHECK(length(source_digest)=64 AND source_digest NOT GLOB '*[^0-9a-f]*'),
    language TEXT NOT NULL CHECK(language IN ('eng','hrv','deu','fra','ita','spa')),
    engine TEXT NOT NULL CHECK(engine='tesseract-5'),
    text TEXT NOT NULL CHECK(length(CAST(text AS BLOB)) < 262144),
    mean_confidence INTEGER CHECK(mean_confidence BETWEEN 0 AND 100)
);
CREATE VIRTUAL TABLE IF NOT EXISTS gallery_ocr_fts USING fts5(media_id UNINDEXED, text, tokenize='trigram');
CREATE TRIGGER IF NOT EXISTS media_ocr_insert AFTER INSERT ON media_ocr BEGIN
    INSERT INTO gallery_ocr_fts(media_id,text) VALUES(new.screenshot_id,new.text);
    UPDATE gallery_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS media_ocr_update AFTER UPDATE ON media_ocr BEGIN
    DELETE FROM gallery_ocr_fts WHERE media_id=old.screenshot_id;
    INSERT INTO gallery_ocr_fts(media_id,text) VALUES(new.screenshot_id,new.text);
    UPDATE gallery_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS media_ocr_delete AFTER DELETE ON media_ocr BEGIN
    DELETE FROM gallery_ocr_fts WHERE media_id=old.screenshot_id;
    UPDATE gallery_revision SET revision=revision+1 WHERE singleton=1;
END;
CREATE TRIGGER IF NOT EXISTS media_ocr_invalidate_size AFTER UPDATE OF size_bytes,width,height,format ON screenshots
WHEN old.size_bytes IS NOT new.size_bytes OR old.width IS NOT new.width OR old.height IS NOT new.height OR old.format IS NOT new.format BEGIN
    DELETE FROM media_ocr WHERE screenshot_id=new.id;
END;
CREATE TRIGGER IF NOT EXISTS media_ocr_invalidate_digest AFTER UPDATE OF digest ON media_integrity
WHEN old.digest IS NOT new.digest BEGIN
    DELETE FROM media_ocr WHERE screenshot_id=new.screenshot_id;
END;
