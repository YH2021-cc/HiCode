//! The preview and the writer share the same compiler, port, heap and directory selection.
use crate::{arr, txt};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use std::{fs, path::Path};
const DMA: &str = "src/draw/stm32_dma2d/lv_gpu_stm32_dma2d.c";
fn adapt(s: &str) -> String {
    let mut prefix = String::from(
        "#if LV_USE_GPU_STM32_DMA2D\n/* HiCode: field positions for STM32F4 SPL headers that expose only masks. */",
    );
    for (name, shift) in [
        ("CR_MODE", 16),
        ("FGPFCCR_ALPHA", 24),
        ("FGPFCCR_AM", 16),
        ("NLR_PL", 16),
        ("NLR_NL", 0),
    ] {
        prefix.push_str(&format!(
            "\n#ifndef DMA2D_{name}_Pos\n#define DMA2D_{name}_Pos {shift}U\n#endif"
        ));
    }
    s.replacen("#if LV_USE_GPU_STM32_DMA2D", &prefix, 1)
        .replacen(
            "#if defined(STM32F4) ||",
            "#if defined(RCC_AHB1ENR_DMA2DEN) || defined(STM32F4) ||",
            1,
        )
        .replace("__asm volatile(\"DSB\\n\");", "__DSB();")
        .replace(
            "(DWT->CYCCNT * 1000000) / HAL_RCC_GetHCLKFreq()",
            "(uint32_t)(((uint64_t)DWT->CYCCNT * 1000000ULL) / SystemCoreClock)",
        )
}
fn tree(root: &Path, prefix: &str, files: &mut Vec<String>) -> Result<()> {
    let dir = root.join(prefix);
    if !dir.try_exists()? {
        return Ok(());
    }
    ensure!(dir.symlink_metadata()?.is_dir(), "中间件目录异常 {prefix}");
    for item in fs::read_dir(dir)? {
        let item = item?;
        let rel = format!(
            "{prefix}/{}",
            item.file_name()
                .into_string()
                .map_err(|_| anyhow::anyhow!("中间件路径无效"))?
        );
        let ty = item.file_type()?;
        if ty.is_file() {
            files.push(rel)
        } else if ty.is_dir() {
            tree(root, &rel, files)?
        }
    }
    Ok(())
}
fn selection(root: &Path, kind: &str, o: &V) -> Result<Vec<String>> {
    let mut files = Vec::new();
    if kind == "LVGL" {
        for item in fs::read_dir(root)? {
            let item = item?;
            let name = item
                .file_name()
                .into_string()
                .map_err(|_| anyhow::anyhow!("LVGL 路径无效"))?;
            if name.starts_with('.') {
                continue;
            }
            let ty = item.file_type()?;
            if ty.is_file() {
                files.push(name)
            } else if ty.is_dir()
                && (matches!(name.as_str(), "src" | "include") || arr(o).iter().any(|d| d == &name))
            {
                tree(root, &name, &mut files)?
            }
        }
    } else {
        let compiler = if o["compiler"] == "mdk" {
            "RVDS"
        } else {
            "GCC"
        };
        let port = txt(&o["port"]);
        let digits = port
            .strip_prefix("ARM_CM")
            .unwrap_or("")
            .trim_end_matches('F');
        ensure!(
            !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()),
            "FreeRTOS 内核端口无效"
        );
        let heap = txt(&o["heap"]);
        let heap = if heap
            .strip_prefix("heap_")
            .is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit()))
        {
            heap
        } else {
            "heap_4"
        };
        let heap = format!("portable/MemMang/{heap}.c");
        for name in [
            "tasks.c",
            "queue.c",
            "list.c",
            "timers.c",
            "event_groups.c",
            "stream_buffer.c",
            "LICENSE.md",
            &heap,
        ] {
            if root.join(name).is_file() {
                files.push(name.to_owned())
            }
        }
        tree(root, "include", &mut files)?;
        tree(root, &format!("portable/{compiler}/{port}"), &mut files)?;
        if o["cmsisV2"] == true {
            tree(root, "CMSIS_RTOS_V2", &mut files)?
        }
    }
    files.sort_unstable();
    Ok(files)
}
fn publish(root: &Path, out: &Path, kind: &str, files: &[String]) -> Result<()> {
    let parent = out.join("Middlewares");
    fs::create_dir_all(&parent)?;
    ensure!(parent.symlink_metadata()?.is_dir(), "中间件目标不能是链接");
    let dest = parent.join(kind);
    let stage = tempfile::Builder::new()
        .prefix(".hicode-mw-")
        .tempdir_in(&parent)?;
    let next = stage.path().join("next");
    fs::create_dir(&next)?;
    for rel in files {
        let src = root.join(rel);
        ensure!(
            src.symlink_metadata()?.is_file() && src.canonicalize()?.starts_with(root),
            "中间件路径异常 {rel}"
        );
        let dst = next.join(rel);
        fs::create_dir_all(dst.parent().unwrap())?;
        if kind == "LVGL" && rel == DMA {
            fs::write(dst, adapt(&fs::read_to_string(src)?))?;
        } else {
            fs::copy(&src, dst).with_context(|| rel.clone())?;
        }
    }
    let old = stage.path().join("previous");
    let exists = dest.try_exists()?;
    if exists {
        ensure!(dest.symlink_metadata()?.is_dir(), "中间件目标目录异常");
        fs::rename(&dest, &old)?;
    }
    if let Err(err) = fs::rename(&next, &dest) {
        if exists && fs::rename(&old, &dest).is_err() {
            let backup = stage.keep();
            bail!("中间件替换失败，原文件保留在 {}: {err}", backup.display())
        }
        return Err(err.into());
    }
    Ok(())
}
pub fn request(p: &V) -> Result<V> {
    let kind = txt(&p["kind"]);
    ensure!(matches!(kind, "LVGL" | "FreeRTOS"), "未知中间件");
    let src = Path::new(txt(&p["source"]));
    let writing = p["out"].is_string();
    if !src.try_exists()? {
        return Ok(if writing { json!(false) } else { json!([]) });
    }
    let root = src.canonicalize()?;
    let base = crate::engine::root()
        .join("packages/middleware")
        .canonicalize()?;
    ensure!(
        root.parent() == Some(base.as_path())
            && root
                .file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with(if kind == "LVGL" { "lvgl-" } else { "freertos-" }),
        "中间件来源无效"
    );
    if p["adapt"] == true && kind == "LVGL" {
        let src = root.join(DMA).canonicalize()?;
        ensure!(src.starts_with(&root), "LVGL 路径越界");
        return Ok(json!(adapt(&fs::read_to_string(src)?)));
    }
    let files = selection(&root, kind, &p["options"])?;
    if let Some(out) = p["out"].as_str() {
        ensure!(!files.is_empty(), "中间件源码为空");
        publish(&root, Path::new(out), kind, &files)?;
        Ok(json!(true))
    } else {
        Ok(json!(files))
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn selection_and_atomic_install() -> Result<()> {
        let t = tempfile::tempdir()?;
        let root = t.path().canonicalize()?;
        for name in [
            "include/FreeRTOS.h",
            "portable/GCC/ARM_CM0/port.c",
            "portable/RVDS/ARM_CM3/port.c",
            "portable/MemMang/heap_4.c",
            "CMSIS_RTOS_V2/cmsis_os2.c",
            "tasks.c",
            "examples/main.c",
            DMA,
        ] {
            let f = root.join(name);
            fs::create_dir_all(f.parent().unwrap())?;
            fs::write(f, "test")?;
        }
        let files = selection(
            &root,
            "FreeRTOS",
            &json!({"port":"ARM_CM0","heap":"heap_4"}),
        )?;
        assert_eq!(files.len(), 4);
        assert!(files.iter().any(|s| s.contains("GCC/ARM_CM0")));
        let out = root.join("project");
        publish(&root, &out, "FreeRTOS", &files)?;
        assert!(publish(&root, &out, "FreeRTOS", &["missing.c".into()]).is_err());
        assert_eq!(fs::read(out.join("Middlewares/FreeRTOS/tasks.c"))?, b"test");
        let files = selection(&root, "LVGL", &json!(["../examples"]))?;
        assert!(files.contains(&DMA.to_string()) && !files.contains(&"examples/main.c".into()));
        Ok(())
    }
}
