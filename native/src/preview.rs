//! Read only middleware sources present in the last project preview.
use anyhow::{Result, ensure};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    fs,
    io::Read,
    path::{Path, PathBuf},
};

const MAX: u64 = 2 * 1024 * 1024;

#[derive(Default)]
pub struct Sources(HashMap<String, (PathBuf, PathBuf)>);

impl Sources {
    pub fn index(result: &mut Value) -> Self {
        let roots = result["previewRoots"].take();
        let mut files = Self::default();
        for row in crate::arr(&result["files"]) {
            if !row["content"].is_null() {
                continue;
            }
            let kind = crate::txt(&row["source"]);
            let prefix = match kind {
                "lvgl" => "Middlewares/LVGL/",
                "freertos" => "Middlewares/FreeRTOS/",
                _ => continue,
            };
            let name = crate::txt(&row["path"]);
            let (Some(rel), Some(dir)) = (name.strip_prefix(prefix), roots[kind].as_str()) else {
                continue;
            };
            files.0.insert(name.to_owned(), (dir.into(), rel.into()));
        }
        files
    }

    pub fn read(&self, payload: &Value) -> Value {
        let path = crate::txt(&payload["path"]);
        let Some((dir, rel)) = self.0.get(path) else {
            return json!({"ok":false,"error":"该文件不在当前中间件预览列表中"});
        };
        match source(dir, rel) {
            Ok(text) => json!({"ok":true,"content":text}),
            Err(e) => json!({"ok":false,"error":e.to_string()}),
        }
    }
}

fn source(dir: &Path, rel: &Path) -> Result<String> {
    let ext = rel
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    ensure!(
        matches!(
            ext.as_str(),
            "c" | "h"
                | "txt"
                | "md"
                | "json"
                | "cmake"
                | "mk"
                | "py"
                | "yml"
                | "yaml"
                | "s"
                | "ld"
                | "in"
                | "rst"
                | "sh"
                | "bat"
                | "cfg"
                | "conf"
                | "xml"
        ),
        "二进制文件，生成后会复制到工程中"
    );
    let dir = dir.canonicalize()?;
    let file = dir.join(rel).canonicalize()?;
    ensure!(file.starts_with(&dir) && file.is_file(), "路径不合法");
    let mut bytes = Vec::new();
    fs::File::open(file)?
        .take(MAX + 1)
        .read_to_end(&mut bytes)?;
    ensure!(bytes.len() as u64 <= MAX, "文件较大，生成后可查看");
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_listed_files_inside_roots() -> Result<()> {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
        let mut result = json!({"previewRoots":{"freertos":dir},"files":[
            {"source":"freertos","path":"Middlewares/FreeRTOS/../README.md"},
            {"source":"freertos","path":"Middlewares/FreeRTOS/main.rs"}
        ]});
        let sources = Sources::index(&mut result);
        for rel in ["main.rs", "../README.md", "other.h"] {
            assert_eq!(
                sources.read(&json!({"path":format!("Middlewares/FreeRTOS/{rel}")}))["ok"],
                false
            );
        }
        let mut valid = json!({"previewRoots":{"lvgl":dir.parent()},"files":[{"source":"lvgl","path":"Middlewares/LVGL/README.md"}]});
        let data = Sources::index(&mut valid).read(&json!({"path":"Middlewares/LVGL/README.md"}));
        assert_eq!(data["content"], include_str!("../README.md"));
        Ok(())
    }
}
