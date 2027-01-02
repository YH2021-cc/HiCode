//! Apply changes to a copy so failed validation cannot partially update the live project.
use crate::txt;
use anyhow::{Result, ensure};
use serde_json::{Value as V, json};
fn merge(dst: &mut V, src: &V) {
    if !dst.is_object() {
        *dst = json!({});
    }
    if let Some(entries) = src.as_object() {
        for (key, v) in entries {
            dst[key] = v.clone();
        }
    }
}
pub fn patch(p: &V) -> Result<V> {
    let mut file = p["project"].clone();
    let update = &p["patch"];
    ensure!(update.is_object(), "无效的工程设置");
    crate::core_ops::validate_project(&file)?;
    if !txt(&update["name"]).is_empty() {
        file["name"] = update["name"].clone();
    }
    for (src, dest, key) in [
        ("outputDir", "codegen", "outputDir"),
        ("sdkPath", "sdk", "path"),
        ("sdkMode", "sdk", "mode"),
        ("sdkCopyAll", "sdk", "copyAll"),
        ("rtosMode", "middleware", "rtos"),
        ("structure", "codegen", "structure"),
        ("heapSize", "toolchain", "heapSize"),
        ("stackSize", "toolchain", "stackSize"),
    ] {
        if let Some(value) = update.get(src) {
            file[dest][key] = value.clone();
        }
    }
    if update["middleware"].is_object() {
        let changes = &update["middleware"];
        let prev = &file["middleware"];
        let mut fr = prev["freertos"].clone();
        merge(&mut fr, &changes["freertos"]);
        if fr["cmsisV2"].is_null() {
            fr["cmsisV2"] = json!(prev["rtos"] == "cmsis-rtos-v2");
        }
        let mut lv = prev["lvgl"].clone();
        merge(&mut lv, &changes["lvgl"]);
        let normalized = json!({"enabled":lv["enabled"]==true,"version":lv["version"].as_str().unwrap_or("v8.4.0"),
 "dirs":lv["dirs"].as_array().cloned().unwrap_or_default(),"options":lv["options"].as_object().cloned().unwrap_or_default()});
        let mw = &mut file["middleware"];
        merge(mw, changes);
        mw["rtos"] = json!(if fr["enabled"] != true {
            "none"
        } else if fr["cmsisV2"] == true {
            "cmsis-rtos-v2"
        } else {
            "freertos"
        });
        mw["freertos"] = fr;
        mw["lvgl"] = normalized;
    }
    if update["codegenFlags"].is_object() {
        merge(&mut file["codegen"], &update["codegenFlags"]);
    }
    let tc = &mut file["toolchain"];
    if let Some(tool) = update["toolchain"].as_str().filter(|s| !s.is_empty()) {
        tc["id"] = json!(tool);
        tc["compiler"] = json!(if tool == "mdk" { "armcc" } else { "gcc" });
    }
    if !txt(&update["compiler"]).is_empty() {
        tc["compiler"] = update["compiler"].clone();
    }
    if let Some(flag) = update["generateUnderRoot"].as_bool() {
        tc["generateUnderRoot"] = json!(flag);
        file["codegen"]["outputDir"] = json!(if flag { "." } else { "generated" });
    }
    crate::core_ops::validate_project(&file)?;
    if update["middleware"].is_object() {
        crate::resource_owner::tick(&file)?;
    }
    Ok(file)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn project_linkage() -> Result<()> {
        let file = json!({"schema":"mgcode.project/v2","name":"a","device":{"id":"p/Chip","pack":"p@1","package":"LQFP48"},"sdk":{"adapter":"test"},"toolchain":{"id":"mdk"},"middleware":{"freertos":{"enabled":true,"tickRate":100},"lvgl":{"enabled":true,"dirs":["src"]}}});
        let after = patch(
            &json!({"project":file,"patch":{"toolchain":"cmake-gcc","generateUnderRoot":true,"middleware":{"freertos":{"cmsisV2":true}}}}),
        )?;
        assert_eq!(after["toolchain"]["compiler"], "gcc");
        assert_eq!(after["codegen"]["outputDir"], ".");
        assert_eq!(after["middleware"]["rtos"], "cmsis-rtos-v2");
        assert_eq!(after["middleware"]["lvgl"]["dirs"], json!(["src"]));
        assert_eq!(after["middleware"]["freertos"]["tickRate"], 100);
        Ok(())
    }
}
