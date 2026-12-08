// Snapvere by Brendigo
//! Portable project sidecars contain editable history, never original media.
use super::*;
use crate::db::editor_projects::{validate_payload, MAX_BYTES};

const EXT: &str = "snapvere-project";

fn validate_path(path: &Path) -> Result<(), String> {
    if !path.is_absolute() || path.extension().and_then(|v| v.to_str()) != Some(EXT) {
        return Err("Select an absolute Snapvere project file".into());
    }
    Ok(())
}

fn read_project_file(path: &Path, source: &str) -> Result<String, String> {
    validate_path(path)?;
    let (file, size) = crate::pinned_directory::open_bounded_source(path, MAX_BYTES as u64)?;
    let bytes = gallery_helpers::read_image_source(file, size)?;
    let payload = String::from_utf8(bytes).map_err(estr)?;
    validate_payload(source, &payload).map_err(estr)?;
    Ok(payload)
}

fn write_project_file(path: &Path, source: &str, payload: &str) -> Result<(), String> {
    validate_path(path)?;
    validate_payload(source, payload).map_err(estr)?;
    pro_batch::publish_exclusively(path, |writer| {
        writer.write_all(payload.as_bytes()).map_err(estr)
    })
}

pub(super) fn export(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    source: &str,
    payload: &str,
    session: &str,
) -> Result<bool, String> {
    use tauri_plugin_dialog::DialogExt;

    validate_payload(source, payload).map_err(estr)?;
    let _guard = image_export::SaveAsGuard::acquire()?;
    let selected = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Snapvere")
        .set_file_name("Snapvere.snapvere-project")
        .add_filter("Snapvere project", &[EXT])
        .blocking_save_file();
    let Some(selected) = selected else {
        return Ok(false);
    };
    let path = selected.into_path().map_err(estr)?;
    editor_source::with_authorized(app, session, |dimensions| {
        editor_source::validate_project_dimensions(payload, dimensions)?;
        write_project_file(&path, source, payload)?;
        Ok(true)
    })
}

pub(super) fn import(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    source: &str,
    session: &str,
) -> Result<Option<String>, String> {
    use tauri_plugin_dialog::DialogExt;

    let _guard = image_export::SaveAsGuard::acquire()?;
    let selected = app
        .dialog()
        .file()
        .set_parent(window)
        .set_title("Snapvere")
        .add_filter("Snapvere project", &[EXT])
        .blocking_pick_file();
    let Some(selected) = selected else {
        return Ok(None);
    };
    let path = selected.into_path().map_err(estr)?;
    editor_source::with_authorized(app, session, |dimensions| {
        let payload = read_project_file(&path, source)?;
        editor_source::validate_project_dimensions(&payload, dimensions)?;
        Ok(Some(payload))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn portable_project_file_roundtrip_preserves_existing_files() -> anyhow::Result<()> {
        let folder = tempfile::tempdir()?;
        let path = folder.path().canonicalize()?.join("test.snapvere-project");
        let source = "a".repeat(64);
        let payload = serde_json::json!({
            "version":2,"source":source,"width":100,"height":100,"past":[],"future":[],
            "present":{"layers":[],"transform":{"x":"0","y":"0","width":"","height":"",
                "rotation":90,"flipX":false,"flipY":false,"outputWidth":"","outputHeight":""}}
        })
        .to_string();
        write_project_file(&path, &source, &payload).map_err(anyhow::Error::msg)?;
        assert_eq!(
            read_project_file(&path, &source).map_err(anyhow::Error::msg)?,
            payload
        );
        assert!(write_project_file(&path, &source, &payload).is_err());
        assert_eq!(fs::read_to_string(&path)?, payload);
        assert!(read_project_file(&path, &"b".repeat(64)).is_err());
        assert!(write_project_file(&path.with_extension("png"), &source, &payload).is_err());
        fs::write(&path, b"{}")?;
        assert!(read_project_file(&path, &source).is_err());
        fs::write(&path, vec![b' '; MAX_BYTES + 1])?;
        assert!(read_project_file(&path, &source).is_err());
        Ok(())
    }
}
