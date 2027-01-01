//! Transactional portable updates. Neither project data nor packages are update units.
use crate::layout::{UNITS, allowed, layout};
use crate::{engine, release, txt};
use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value as V, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashSet,
    fs::{self, File},
    io::{self, Read, Write},
    os::windows::process::CommandExt,
    path::Path,
    process::{Command, Stdio},
    sync::mpsc::Sender,
    thread,
    time::{Duration, Instant},
};
use tempfile::TempDir;
use windows_sys::Win32::{
    Foundation::CloseHandle,
    System::Threading::{OpenProcess, WaitForSingleObject},
};
fn unpack(file: File, dir: &Path) -> Result<()> {
    let mut archive = zip::ZipArchive::new(file)?;
    ensure!(archive.len() <= 20000, "更新包条目过多");
    fs::create_dir(dir)?;
    let mut seen = HashSet::new();
    let mut left = 1024u64.pow(3);
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let name = entry.name().strip_suffix('/').unwrap_or(entry.name());
        ensure!(
            allowed(name)
                && entry.enclosed_name().is_some()
                && seen.insert(name.to_lowercase())
                && matches!(entry.unix_mode().unwrap_or(0) & 0xf000, 0 | 0x4000 | 0x8000)
                && !entry.encrypted(),
            "更新包路径或类型异常 {name}"
        );
        let size = entry.size();
        left = left.checked_sub(size).context("更新包解压后过大")?;
        let path = dir.join(name);
        if entry.is_dir() {
            fs::create_dir_all(path)?;
            continue;
        }
        fs::create_dir_all(path.parent().unwrap())?;
        let mut out = File::create_new(path)?;
        ensure!(
            io::copy(&mut entry.by_ref().take(size + 1), &mut out)? == size,
            "更新包长度异常"
        );
    }
    Ok(())
}
fn receive(
    asset: &V,
    path: &Path,
    events: &Sender<V>,
    fetch: impl FnOnce(&mut dyn FnMut(&[u8]) -> Result<()>) -> Result<()>,
) -> Result<()> {
    let size = asset["size"]
        .as_u64()
        .filter(|n| (1..=300 * 1024 * 1024).contains(n))
        .context("更新包大小无效")?;
    let mut out = File::create_new(path)?;
    let mut hash = Sha256::new();
    let mut bytes = 0;
    let mut last = None;
    fetch(&mut |chunk| {
        bytes += chunk.len() as u64;
        ensure!(bytes <= size, "下载超过预期大小");
        hash.update(chunk);
        out.write_all(chunk)?;
        let percent = bytes * 90 / size;
        if last != Some(percent) {
            last = Some(percent);
            let _ = events.send(json!({"percent":percent,"bytes":bytes}));
        }
        Ok(())
    })?;
    ensure!(
        bytes == size
            && hash
                .finalize()
                .iter()
                .map(|b| format!("{b:02x}"))
                .collect::<String>()
                == txt(&asset["hash"]),
        "更新包长度或 SHA-256 校验失败"
    );
    out.sync_all()?;
    let _ = events.send(json!({"percent":93,"bytes":bytes}));
    Ok(())
}
fn command(path: &Path, root: &Path) -> Command {
    let mut c = Command::new(path);
    c.current_dir(root)
        .creation_flags(0x08000000)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    c
}
fn valid_stage(name: &str) -> bool {
    name.strip_prefix(".pending-")
        .is_some_and(|s| s.len() >= 6 && s.bytes().all(|b| b.is_ascii_alphanumeric()))
}
#[derive(Default)]
pub struct Installer {
    channel: release::Channel,
    stage: Option<TempDir>,
}
impl Installer {
    pub fn call(&mut self, action: &str, p: &V, events: &Sender<V>) -> Result<V> {
        if action == "check" || action == "discard" {
            self.stage = None;
            return if action == "check" {
                self.channel.check()
            } else {
                Ok(json!({}))
            };
        }
        let root = engine::portable().context("仅便携版支持安装")?;
        let asset = self.channel.download()?;
        let version = txt(&asset["version"]);
        layout(&root, env!("CARGO_PKG_VERSION"))?;
        match action {
            "download" => {
                self.stage = None;
                let stage = tempfile::Builder::new()
                    .prefix(".pending-")
                    .tempdir_in(root.join("native"))?;
                let zip = stage.path().join("download.zip");
                receive(&asset, &zip, events, |sink| {
                    release::download(txt(&asset["url"]), sink)
                })?;
                let next = stage.path().join("next");
                unpack(File::open(&zip)?, &next)?;
                layout(&next, version)?;
                fs::remove_file(zip)?;
                self.stage = Some(stage);
                Ok(json!({"ready":true}))
            }
            "restart" => {
                let stage = self.stage.as_ref().context("更新尚未就绪")?.path();
                let helper = stage.join("HiCodeUpdater.exe");
                fs::copy(std::env::current_exe()?, &helper)?;
                let mut child = command(&helper, &root)
                    .arg("--apply-native")
                    .arg(version)
                    .arg(std::process::id().to_string())
                    .arg(txt(&p["project"]))
                    .spawn()?;
                let start = Instant::now();
                while !stage.join("ready").exists() {
                    ensure!(child.try_wait()?.is_none(), "更新助手提前退出");
                    if start.elapsed() > Duration::from_secs(15) {
                        let _ = child.kill();
                        let _ = child.wait();
                        bail!("更新助手启动超时")
                    }
                    thread::sleep(Duration::from_millis(40));
                }
                let _ = self.stage.take().unwrap().keep();
                Ok(json!({"quit":true}))
            }
            _ => bail!("未知升级操作"),
        }
    }
}
fn replace(root: &Path, stage: &Path, launch: impl FnOnce() -> Result<()>) -> Result<()> {
    let backup = stage.join("previous");
    fs::create_dir(&backup)?;
    fs::create_dir(backup.join("native"))?;
    let mut undo = vec![];
    let result = (|| {
        for name in UNITS {
            let installed = root.join(name);
            let old = backup.join(name);
            let next = stage.join("next").join(name);
            fs::rename(&installed, &old)?;
            undo.push((old, installed.clone()));
            fs::rename(&next, &installed)?;
            undo.push((installed, next));
        }
        launch()
    })();
    if let Err(err) = result {
        let mut errors = vec![];
        for (from, to) in undo.into_iter().rev() {
            if let Err(e) = fs::rename(&from, &to) {
                errors.push(format!("{} {e}", from.display()))
            }
        }
        ensure!(errors.is_empty(), "{err}，回滚未完成 {errors:?}");
        return Err(err);
    }
    Ok(())
}
fn check_runtime(root: &Path) -> Result<()> {
    let mut child = command(&root.join("HiCode.exe"), root)
        .arg("--check-runtime")
        .spawn()?;
    let start = Instant::now();
    loop {
        if let Some(status) = child.try_wait()? {
            ensure!(status.success(), "新版运行时自检失败");
            return Ok(());
        }
        if start.elapsed() > Duration::from_secs(30) {
            child.kill()?;
            child.wait()?;
            bail!("新版运行时自检超时")
        }
        thread::sleep(Duration::from_millis(80));
    }
}
pub fn apply() -> Result<()> {
    let exe = std::env::current_exe()?;
    let stage = exe.parent().context("更新路径无效")?;
    let name = stage
        .file_name()
        .and_then(|s| s.to_str())
        .context("暂存目录无效")?;
    ensure!(
        valid_stage(name)
            && stage
                .parent()
                .and_then(Path::file_name)
                .is_some_and(|s| s == "native")
            && stage.symlink_metadata()?.is_dir(),
        "暂存目录无效"
    );
    let root = stage.parent().unwrap().parent().context("缺少程序目录")?;
    let mut args = std::env::args().skip(2);
    let version = args.next().context("版本无效")?;
    let pid = args.next().context("进程无效")?.parse::<u32>()?;
    let project = args
        .next()
        .filter(|s| Path::new(s).is_absolute() && s.to_lowercase().ends_with(".mgproj"));
    layout(root, env!("CARGO_PKG_VERSION"))?;
    layout(&stage.join("next"), &version)?;
    // Keep a handle to the original process so PID reuse cannot affect the wait.
    let handle = unsafe { OpenProcess(0x00100000, 0, pid) };
    ensure!(!handle.is_null(), "无法等待主进程");
    let ready = File::create_new(stage.join("ready"));
    let exited = ready.is_ok() && unsafe { WaitForSingleObject(handle, 30000) } == 0;
    unsafe { CloseHandle(handle) };
    drop(ready?);
    let start = || -> Result<()> {
        let mut c = command(&root.join("HiCode.exe"), root);
        if std::env::var_os("HICODE_INSTALL_AUDIT").is_some() {
            c.arg("--check-runtime");
        } else if let Some(path) = &project {
            c.arg(path);
        }
        c.env("HICODE_FINISHED_UPDATE", name).spawn()?;
        Ok(())
    };
    let result = if exited {
        replace(root, stage, || {
            check_runtime(root)?;
            start()
        })
    } else {
        Err(anyhow::anyhow!("等待主程序退出超时"))
    };
    if let Err(e) = result {
        let _ = fs::write(
            root.join("native/update-error.txt"),
            format!("{e:#}\n{}", stage.display()),
        );
        if exited && layout(root, env!("CARGO_PKG_VERSION")).is_ok() {
            start()?;
        }
        return Err(e);
    }
    for folder in ["next", "previous"] {
        let _ = fs::remove_dir_all(stage.join(folder));
    }
    let _ = fs::remove_file(stage.join("ready"));
    Ok(())
}
pub fn cleanup() {
    if let (Some(root), Ok(name)) = (engine::portable(), std::env::var("HICODE_FINISHED_UPDATE")) {
        if !valid_stage(&name) {
            return;
        }
        let stage = root.join("native").join(name);
        if !stage.symlink_metadata().is_ok_and(|s| s.is_dir()) {
            return;
        }
        for _ in 0..100 {
            if fs::remove_file(stage.join("HiCodeUpdater.exe")).is_ok() {
                let _ = fs::remove_dir(stage);
                break;
            }
            thread::sleep(Duration::from_millis(50));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn integrity() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let (tx, rx) = std::sync::mpsc::channel();
        let a = json!({"size":3,"hash":"ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"});
        receive(&a, &temp.path().join("ok"), &tx, |f| {
            f(b"a")?;
            f(b"bc")
        })?;
        assert_eq!(
            rx.try_iter()
                .map(|v| v["percent"].as_u64().unwrap())
                .collect::<Vec<_>>(),
            [30, 90, 93]
        );
        for (i, b) in ["bad", "ab", "abcd"].iter().enumerate() {
            assert!(
                receive(&a, &temp.path().join(i.to_string()), &tx, |f| f(
                    b.as_bytes()
                ))
                .is_err()
            );
        }
        Ok(())
    }
    #[test]
    fn archive_rules() -> Result<()> {
        for s in [
            "native/node.exe",
            "packages/a",
            "packs/../oops",
            "packs/con.txt",
            "schemas/a:b",
            "packs/a.",
            "packs//a",
            "native/target/COM1",
            "workspace/x",
            "packs/./x",
        ] {
            assert!(!allowed(s), "{s}")
        }
        let t = tempfile::tempdir()?;
        let mut zip = zip::ZipWriter::new(io::Cursor::new(Vec::new()));
        for name in ["packs/hello", "packs/HELLO"] {
            zip.start_file(name, zip::write::SimpleFileOptions::default())?;
            zip.write_all(b"ok")?;
        }
        let path = t.path().join("x.zip");
        fs::write(&path, zip.finish()?.into_inner())?;
        assert!(unpack(File::open(path)?, &t.path().join("next")).is_err());
        assert_eq!(fs::read(t.path().join("next/packs/hello"))?, b"ok");
        Ok(())
    }
    #[test]
    fn rollback() -> Result<()> {
        use std::os::windows::fs::OpenOptionsExt;
        for lock in [false, true] {
            let t = tempfile::tempdir()?;
            let root = t.path();
            let stage = root.join("native/.pending-123456");
            for (dir, data) in [(root.to_owned(), "old"), (stage.join("next"), "new")] {
                fs::create_dir_all(dir.join("native"))?;
                for name in UNITS {
                    fs::write(dir.join(name), data)?;
                }
            }
            let handle = if lock {
                Some(
                    File::options()
                        .read(true)
                        .share_mode(0)
                        .open(root.join("HiCode.exe"))?,
                )
            } else {
                None
            };
            assert!(
                replace(root, &stage, || {
                    assert!(!lock);
                    bail!("startup failed")
                })
                .is_err()
            );
            drop(handle);
            for name in UNITS {
                assert_eq!(fs::read(root.join(name))?, b"old");
            }
        }
        Ok(())
    }
    #[test]
    fn portable_update() -> Result<()> {
        let Some(path) = std::env::var_os("HICODE_AUDIT_ZIP") else {
            return Ok(());
        };
        let t = tempfile::tempdir()?;
        let root = t.path().join("HiCode");
        let version = env!("CARGO_PKG_VERSION");
        unpack(File::open(&path)?, &root)?;
        layout(&root, version)?;
        let stage = root.join("native/.pending-abc123");
        fs::create_dir(&stage)?;
        unpack(File::open(&path)?, &stage.join("next"))?;

        fs::copy(
            Path::new(&path)
                .parent()
                .unwrap()
                .join("HiCode/native/node.exe"),
            root.join("native/node.exe"),
        )?;
        for dir in ["workspace", "packages"] {
            fs::create_dir(root.join(dir))?;
            fs::write(root.join(dir).join("test"), "keep")?;
        }
        fs::write(root.join("schemas/old"), "outdated")?;
        let helper = stage.join("HiCodeUpdater.exe");
        fs::copy(root.join("HiCode.exe"), &helper)?;
        let mut host = command(&root.join("native/node.exe"), &root)
            .args(["-e", "setTimeout(()=>{},20000)"])
            .spawn()?;
        let mut child = command(&helper, &root)
            .env("HICODE_INSTALL_AUDIT", "1")
            .arg("--apply-native")
            .arg(version)
            .arg(host.id().to_string())
            .spawn()?;
        for _ in 0..150 {
            if stage.join("ready").exists() {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        host.kill()?;
        host.wait()?;
        assert!(stage.join("ready").exists());
        assert!(child.wait()?.success());
        for _ in 0..100 {
            if !stage.exists() {
                break;
            }
            thread::sleep(Duration::from_millis(100));
        }
        assert!(!stage.exists());
        assert!(!root.join("schemas/old").exists());
        layout(&root, version)?;
        check_runtime(&root)?;
        for dir in ["workspace", "packages"] {
            assert_eq!(fs::read(root.join(dir).join("test"))?, b"keep");
        }
        Ok(())
    }
}
