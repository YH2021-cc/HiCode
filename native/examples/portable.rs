//! Offline Windows packaging. The build command supplies the JS runtime while
//! legacy project handlers still require it. It never goes in the update archive.
#[path = "../src/layout.rs"]
mod layout;
use anyhow::{Context, Result, ensure};
use std::{
    env,
    fs::{self, File},
    io,
    os::windows::process::CommandExt,
    path::Path,
    process::Command,
};
use zip::{ZipWriter, write::SimpleFileOptions};

fn copy_tree(src: &Path, dst: &Path) -> Result<()> {
    fs::create_dir(dst)?;
    for child in fs::read_dir(src)? {
        let child = child?;
        let name = child.file_name();
        if src.ends_with("packages/middleware") && name.to_string_lossy().starts_with("lvgl-") {
            continue;
        }
        let ty = child.file_type()?;
        let to = dst.join(name);
        if ty.is_dir() {
            copy_tree(&child.path(), &to)?
        } else {
            ensure!(ty.is_file(), "不支持打包链接 {:?}", child.path());
            fs::copy(child.path(), &to)?;
        }
    }
    Ok(())
}
fn archive(zip: &mut ZipWriter<File>, dir: &Path, name: &str) -> Result<()> {
    ensure!(layout::allowed(name), "更新包路径无效 {name}");
    let path = dir.join(name);
    if path.is_dir() {
        zip.add_directory(format!("{name}/"), SimpleFileOptions::default())?;
        let mut children = fs::read_dir(path)?.collect::<io::Result<Vec<_>>>()?;
        children.sort_by_key(|e| e.file_name());
        for entry in children {
            archive(
                zip,
                dir,
                &format!(
                    "{name}/{}",
                    entry.file_name().to_str().context("路径编码错误")?
                ),
            )?
        }
    } else {
        zip.start_file(
            name,
            SimpleFileOptions::default().compression_level(Some(3)),
        )?;
        io::copy(&mut File::open(path)?, zip)?;
    }
    Ok(())
}
fn main() -> Result<()> {
    let native = Path::new(env!("CARGO_MANIFEST_DIR"));
    let root = native.parent().unwrap();
    let temp = tempfile::Builder::new()
        .prefix("portable-")
        .tempdir_in(native.join("target"))?;
    let dir = temp.path().join("HiCode");
    fs::create_dir_all(dir.join("native/target"))?;
    let runtime = env::var_os("HICODE_NODE_RUNTIME").context("缺少 Node 运行时路径")?;
    fs::copy(runtime, dir.join("native/node.exe"))?;
    for (src, dst) in [
        ("native/target/debug/hicode-gpui.exe", "HiCode.exe"),
        ("LICENSE", "LICENSE"),
        ("native/target/engine-portable.cjs", "native/target/engine.cjs"),
        ("native/target/mini.svg", "native/target/mini.svg"),
    ] {
        fs::copy(root.join(src), dir.join(dst)).with_context(|| src)?;
    }
    for name in ["packs", "packs-registry", "schemas"] {
        copy_tree(&root.join(name), &dir.join(name))?;
    }
    let version = env!("CARGO_PKG_VERSION");
    fs::write(
        dir.join("gpui.json"),
        serde_json::to_vec(
            &serde_json::json!({"product":layout::PRODUCT,"layout":1,"version":version}),
        )?,
    )?;
    layout::layout(&dir, version)?;
    ensure!(
        Command::new(dir.join("HiCode.exe"))
            .current_dir(&dir)
            .creation_flags(0x08000000)
            .arg("--check-runtime")
            .status()?
            .success(),
        "便携版自检失败"
    );
    let file = temp.path().join(format!("{}.zip", layout::PRODUCT));
    let mut writer = ZipWriter::new(File::create_new(&file)?);
    for name in layout::UNITS {
        archive(&mut writer, &dir, name)?;
    }
    ensure!(
        writer.finish()?.metadata()?.len() <= 300 * 1024 * 1024,
        "更新包过大"
    );
    if env::args().nth(1).as_deref() == Some("--audit") {
        let status = Command::new("pwsh")
            .current_dir(root)
            .creation_flags(0x08000000)
            .env("HICODE_AUDIT_ZIP", file)
            .args([
                "-NoProfile",
                "-File",
                "native/gnu.ps1",
                "test",
                "--locked",
                "install::tests",
            ])
            .status()?;
        ensure!(status.success(), "离线更新测试失败");
    } else {
        copy_tree(&root.join("packages"), &dir.join("packages"))?;
        fs::create_dir(dir.join("workspace"))?;
        let _ = temp.keep();
        println!("{}\n{}", dir.join("HiCode.exe").display(), file.display());
    }
    Ok(())
}
