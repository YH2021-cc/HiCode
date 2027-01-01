//! Shared layout for packaging, download validation and rollback.
use anyhow::{Context, Result, ensure};
use serde_json::Value as V;
use std::{fs::File, path::Path};
pub const PRODUCT: &str = "HiCode-GPUI-win-x64";
pub const UNITS: [&str; 6] = [
    "packs",
    "packs-registry",
    "schemas",
    "native/target",
    "gpui.json",
    "HiCode.exe",
];
pub fn layout(root: &Path, version: &str) -> Result<()> {
    let m: V = serde_json::from_reader(File::open(root.join("gpui.json"))?)?;
    ensure!(
        m["product"] == PRODUCT && m["layout"] == 1 && m["version"] == version,
        "更新包版本或格式不匹配"
    );
    for name in [
        "native",
        "native/target",
        "packs",
        "packs-registry",
        "schemas",
        "packs/st.stm32f0/devices",
        "packs/st.stm32f1/devices",
        "packs/st.stm32f4/devices",
        "HiCode.exe",
        "gpui.json",
        "native/target/engine.cjs",
        "native/target/mini.svg",
        "schemas/project.schema.json",
        "packs-registry/firmware-catalog.json",
    ] {
        let stat = root.join(name).symlink_metadata().with_context(|| name)?;
        ensure!(
            if name.rsplit('/').next().unwrap().contains('.') {
                stat.is_file() && stat.len() > 0
            } else {
                stat.is_dir()
            },
            "程序目录异常 {name}"
        );
    }
    Ok(())
}
pub fn allowed(name: &str) -> bool {
    (name == "native"
        || UNITS
            .iter()
            .any(|u| name == *u || name.starts_with(&format!("{u}/"))))
        && name.split('/').all(|p| {
            let s = p.split('.').next().unwrap().trim_end().to_ascii_lowercase();
            !p.is_empty()
                && !p.ends_with([' ', '.'])
                && !p
                    .chars()
                    .any(|c| c.is_control() || r#"\:<>"|?*"#.contains(c))
                && !matches!(
                    s.as_str(),
                    "con" | "prn" | "aux" | "nul" | "conin$" | "conout$"
                )
                && !["com", "lpt"].iter().any(|prefix| {
                    s.strip_prefix(prefix)
                        .is_some_and(|n| n.chars().count() == 1 && "0123456789¹²³".contains(n))
                })
        })
}
