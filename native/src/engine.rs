use anyhow::{Context, Result, bail};
use serde_json::{Value, json};
use std::{
    env,
    io::{BufRead, BufReader, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, ChildStdout, Command, Stdio},
    sync::mpsc::{self, Receiver, Sender},
    thread,
};

pub fn portable() -> Option<PathBuf> {
    let path = env::current_exe().ok()?.parent()?.to_owned();
    (path.join("gpui.json").is_file() && path.join("native/node.exe").is_file()).then_some(path)
}
pub fn root() -> PathBuf {
    if let Some(path) = portable() {
        return path;
    }
    env::var_os("MGCODE_ROOT")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            Path::new(env!("CARGO_MANIFEST_DIR"))
                .parent()
                .unwrap()
                .to_owned()
        })
}
pub fn workspace() -> PathBuf {
    env::var_os("MGCODE_WORKSPACE")
        .map(PathBuf::from)
        .unwrap_or_else(|| root().join("workspace/native"))
}

fn project_payload(mut payload: Value) -> Result<Value> {
    let path = payload["path"].as_str().context("缺少工程路径")?;
    let file = std::fs::File::open(path).context("无法打开工程文件")?;
    let record: Value =
        serde_json::from_reader(BufReader::new(file)).context("工程文件无法解析")?;
    if record["schema"] != "mgcode.project/v2" {
        bail!("仅支持 v2 工程，无法打开旧版工程。")
    }
    payload["record"] = record;
    Ok(payload)
}

pub struct Engine {
    preview: crate::preview::Sources,
    child: Child,
    updater: bool,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    progress: Option<Sender<Value>>,
}
impl Drop for Engine {
    fn drop(&mut self) {
        // Let the updater receive EOF and remove any unused staged download.
        if self.updater {
            return;
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Engine {
    pub fn start() -> Result<Self> {
        Self::start_in(workspace())
    }
    fn start_in(dir: PathBuf) -> Result<Self> {
        Self::launch(dir, "engine.cjs")
    }
    fn launch(dir: PathBuf, script: &str) -> Result<Self> {
        let path = root().join("native/target").join(script);
        if !path.exists() {
            bail!("请先运行 node native/engine.mjs")
        }
        let mut command = Command::new(
            portable()
                .map(|p| p.join("native/node.exe"))
                .unwrap_or_else(|| PathBuf::from("node")),
        );
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        #[cfg(test)]
        command.env("HICODE_VERIFY_CORE", "1");
        let mut child = command
            .arg(path)
            .current_dir(root())
            .env("MGCODE_WORKSPACE", dir)
            .env("HICODE_NATIVE_VERSION", env!("CARGO_PKG_VERSION"))
            .env("HICODE_GPUI_ART", "1")
            .env("HICODE_RUST_HOST", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .context("启动工程服务失败")?;
        let input = child.stdin.take().unwrap();
        let output = BufReader::new(child.stdout.take().unwrap());
        Ok(Self {
            preview: Default::default(),
            child,
            updater: script == "update.cjs",
            input,
            output,
            progress: None,
        })
    }
    pub fn call(&mut self, action: &str, payload: Value) -> Result<Value> {
        if action == "read-preview-file" {
            return Ok(self.preview.read(&payload));
        }
        let payload = if action == "open-recent" {
            project_payload(payload)?
        } else {
            payload
        };
        writeln!(self.input, "{}", json!({"action":action,"payload":payload}))?;
        self.input.flush()?;
        loop {
            let mut s = String::new();
            if self.output.read_line(&mut s)? == 0 {
                bail!("工程服务已退出")
            }
            let mut v: Value = serde_json::from_str(&s)?;
            if v["native"].is_string() {
                let response = match crate::core_ops::request(&v, self.updater) {
                    Ok(value) => json!({"nativeResult":value}),
                    Err(err) => json!({"nativeError":format!("{err:#}")}),
                };
                writeln!(self.input, "{response}")?;
                self.input.flush()?;
                continue;
            }
            if let Some(err) = v["error"].as_str() {
                bail!("{err}")
            }
            if let Some(progress) = v.get("progress") {
                if let Some(tx) = &self.progress {
                    let _ = tx.send(progress.clone());
                }
                continue;
            }
            let result = &mut v["result"];
            if action == "preview-files" {
                self.preview = crate::preview::Sources::index(result);
            } else if matches!(action, "open-device" | "open-recent" | "generate") {
                self.preview = Default::default();
            }
            return Ok(result.take());
        }
    }
}
pub struct Worker {
    pub send: Sender<(&'static str, Value)>,
    pub recv: Receiver<Result<Value>>,
    pub progress: Receiver<Value>,
}
impl Worker {
    pub fn new() -> Self {
        Self::worker(false)
    }
    pub fn updater() -> Self {
        Self::worker(true)
    }
    fn worker(update: bool) -> Self {
        let (send, rx) = mpsc::channel::<(&'static str, Value)>();
        let (tx, recv) = mpsc::channel();
        let (events, progress) = mpsc::channel();
        thread::spawn(move || {
            let mut engine = None;
            let mut channel = crate::release::Channel::default();
            for (action, payload) in rx {
                let reply = (|| {
                    if action == "info" {
                        return crate::catalog::load();
                    }
                    if update && action == "check" {
                        engine = None;
                        return channel.check();
                    }
                    let payload = if update && action == "download" {
                        json!({"verified":channel.download()?})
                    } else {
                        payload
                    };
                    if engine.is_none() {
                        engine = Some(if update {
                            Engine::launch(workspace(), "update.cjs")?
                        } else {
                            Engine::start()?
                        })
                    }
                    let live = engine.as_mut().unwrap();
                    live.progress = Some(events.clone());
                    live.call(action, payload)
                })();
                if update && reply.is_err() {
                    engine = None;
                }
                if tx.send(reply).is_err() {
                    break;
                }
            }
        });
        Self {
            send,
            recv,
            progress,
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use crate::{arr, catalog, txt};
    #[test]
    #[ignore = "requires SPL packages, CMake, Ninja and ARM GCC"]
    fn compile_spl() -> Result<()> {
        if env::var_os("HICODE_COMPILE_SPL").is_none() {
            return Ok(());
        }
        let temp = tempfile::tempdir()?;
        let mut engine = Engine::start_in(temp.path().to_owned())?;
        for (family, chip) in [
            ("f0", "STM32F072CBTx"),
            ("f1", "STM32F103C8Tx"),
            ("f4", "STM32F407ZGTx"),
        ] {
            let pack = format!("st.stm32{family}");
            engine.call(
                "open-device",
                json!({"packId":pack,"deviceId":format!("{pack}/{chip}")}),
            )?;
            engine.call("update-project",json!({"toolchain":"cmake-gcc","structure":"current","sdkMode":"copy","sdkCopyAll":false}))?;
            for name in ["CRC", "IWDG", "WWDG"] {
                engine.call("set-peripheral", json!({"instance":name,"mode":"Enabled"}))?;
            }
            let generated = engine.call("generate", Value::Null)?;
            assert_eq!(generated["ok"], true, "{chip}: {}", generated["error"]);
            let dir = Path::new(txt(&generated["outDir"])).canonicalize()?;
            assert!(dir.starts_with(temp.path().canonicalize()?));
            for args in [
                &["-S", ".", "-B", "build", "-G", "Ninja"][..],
                &["--build", "build", "--parallel", "3"][..],
            ] {
                let result = Command::new("cmake")
                    .current_dir(&dir)
                    .args(args)
                    .output()?;
                anyhow::ensure!(
                    result.status.success(),
                    "{chip}: {} {}",
                    String::from_utf8_lossy(&result.stdout),
                    String::from_utf8_lossy(&result.stderr)
                );
            }
            let ninja = std::fs::read_to_string(dir.join("build/build.ninja"))?;
            let rules = std::fs::read_to_string(dir.join("build/CMakeFiles/rules.ninja"))?;
            assert!(rules.contains("arm-none-eabi-gcc"), "{chip} compiler");
            assert!(ninja.contains("stl_crc.c"), "{chip} CRC");
            assert!(
                ninja.contains(if family == "f0" {
                    "stl_wwdg.c"
                } else {
                    "stl_wdg.c"
                }),
                "{chip} watchdog"
            );
            let elf = std::fs::read_dir(dir.join("build"))?
                .flatten()
                .map(|e| e.path())
                .find(|path| path.extension().is_some_and(|e| e == "elf"))
                .context("缺少 ELF")?;
            let result = Command::new("arm-none-eabi-nm")
                .current_dir(dir.join("build"))
                .arg(elf.file_name().unwrap())
                .output()?;
            anyhow::ensure!(
                result.status.success(),
                "{chip} nm: {}",
                String::from_utf8_lossy(&result.stderr)
            );
            let symbols = String::from_utf8_lossy(&result.stdout);
            assert!(
                result.status.success()
                    && symbols.contains("STL_CRC_Init")
                    && symbols.contains(if family == "f0" {
                        "STL_WWDG_Init"
                    } else {
                        "STL_WDG_Init"
                    }),
                "{chip} ELF symbols: {:?}",
                symbols
                    .lines()
                    .filter(|line| line.contains("STL_"))
                    .collect::<Vec<_>>()
            );
            println!("ARM GCC OK {chip}");
        }
        Ok(())
    }

    #[test]
    #[ignore = "requires native/engine.mjs"]
    fn core_matrix() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let mut engine = Engine::start_in(temp.path().to_owned())?;
        let devices = catalog::load()?;
        let mut count = 0;
        for d in arr(&devices["devices"]) {
            let id = &d["id"];
            let state = engine.call("open-device", json!({"deviceId":id,"packId":d["packId"]}))?;
            let max = state["clock"]["hclk"].as_u64().context("Missing HCLK")?;
            for hz in [max / 2, max] {
                let changed = engine
                    .call("target-hclk", json!({"hz":hz}))
                    .with_context(|| format!("{id} HCLK {hz}"))?;
                assert_eq!(changed["clock"]["hclk"], hz, "{id}");
            }
            assert!(engine.call("target-hclk", json!({"hz":999999999})).is_err());
            for name in ["IWDG", "WWDG"] {
                engine.call("set-peripheral", json!({"instance":name,"mode":"Enabled"}))?;
            }
            let changed =
                engine.call("set-peripheral", json!({"instance":"CRC","mode":"Enabled"}))?;
            let path = &changed["project"]["path"];
            let saved = engine.call("open-recent", json!({"path":path}))?;
            assert_eq!(saved["project"]["deviceId"], *id);
            assert_eq!(saved["clock"]["hclk"], max);
            let files = engine.call("preview-files", Value::Null)?;
            assert_eq!(files["ok"], true, "{id} {}", files["error"]);
            assert!(
                arr(&files["files"])
                    .iter()
                    .any(|f| txt(&f["path"]).ends_with("/stl_crc.c")
                        && txt(&f["content"]).contains("CRC_ResetDR();")),
                "{id}"
            );
            count += 1;
        }
        assert_eq!(count, 340);
        Ok(())
    }
    #[test]
    #[ignore = "build engine.mjs first"]
    fn native_round_trip() -> Result<()> {
        struct Temp(PathBuf);
        impl Drop for Temp {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }
        let path = env::temp_dir().join(format!("hicode-gpui-test-{}", std::process::id()));
        std::fs::create_dir(&path)?;
        let temp = Temp(path);
        let old = temp.0.join("old.mgproj");
        let bytes = br#"{"schema":"mgcode.project/v1"}"#;
        std::fs::write(&old, bytes)?;
        assert!(project_payload(json!({"path":old})).is_err());
        assert_eq!(std::fs::read(&old)?, bytes);
        let mut engine = Engine::start_in(temp.0.clone())?;
        let devices = catalog::load()?;
        for d in arr(&devices["devices"]) {
            let state = engine.call(
                "open-device",
                json!({"deviceId":d["id"],"packId":d["packId"]}),
            )?;
            let main = crate::clock::fields(&state);
            assert!(main.iter().any(|f| f.0 == "sysSource"));
            let mut keys = std::collections::BTreeSet::new();
            for (key, _, val, options) in main
                .into_iter()
                .chain(crate::branches::fields(&state))
                .chain(crate::branches::rcc(&state))
            {
                assert!(keys.insert(key));
                assert!(!val.is_null(), "{} {key}", d["id"]);
                assert!(
                    options.is_empty() || options.contains(&val),
                    "{} {key} = {val} not in {options:?}",
                    d["id"]
                );
            }
            assert!(
                crate::branches::rates(&state)
                    .iter()
                    .all(|(_, hz)| hz.is_finite() && *hz > 0.)
            );
        }
        for chip in ["STM32F072CBTx", "STM32F103C8Tx", "STM32F407ZGTx"] {
            let d = arr(&devices["devices"])
                .iter()
                .find(|d| txt(&d["id"]).ends_with(chip))
                .unwrap();
            let s = engine.call(
                "open-device",
                json!({"deviceId":d["id"],"packId":d["packId"]}),
            )?;
            assert_eq!(s["project"]["family"], d["family"]);
            assert!(Path::new(txt(&s["project"]["path"])).starts_with(&temp.0));
            assert!(!crate::clock::fields(&s).is_empty());
            let u = engine.call(
                "set-peripheral",
                json!({"instance":"USART1","mode":"Asynchronous","params":{"baudRate":9600}}),
            )?;
            if chip == "STM32F072CBTx" {
                assert!(
                    !crate::branches::fields(&s)
                        .iter()
                        .any(|f| f.0 == "usart1Source")
                );
                assert!(
                    crate::branches::fields(&u)
                        .iter()
                        .any(|f| f.0 == "usart1Source")
                );
            }
            let uart = arr(&u["peripherals"])
                .iter()
                .find(|p| p["instance"] == "USART1")
                .unwrap();
            assert_eq!(uart["active"], true);
            let route = catalog::available(&u, uart, catalog::routes(chip, "USART1"))
                .into_iter()
                .find(|r| r["request"] == "USART1_RX")
                .unwrap();
            engine.call(
                "set-peripheral-config",
                json!({"instance":"USART1","patch":{"dma":[route]}}),
            )?;
            let restored = engine.call("open-recent", json!({"path":s["project"]["path"]}))?;
            let uart = arr(&restored["peripherals"])
                .iter()
                .find(|p| p["instance"] == "USART1")
                .unwrap();
            assert_eq!(uart["dma"][0]["stream"], route["stream"]);
            assert!(
                arr(&uart["irqs"])
                    .iter()
                    .any(|i| txt(&i["irq"]).starts_with("DMA"))
            );
            let preview = engine.call("preview-files", Value::Null)?;
            assert_eq!(preview["ok"], true, "{}", preview["error"]);
            let kernel = root().join("packages/middleware/freertos-202406-05-cmsis-v2/tasks.c");
            if chip == "STM32F072CBTx" && kernel.is_file() {
                engine.call("middleware-toggle", json!({"id":"FreeRTOS","value":true}))?;
                engine.call(
                    "middleware-edit",
                    json!({"id":"FreeRTOS","key":"cmsisV2","value":"CMSIS-RTOS v2"}),
                )?;
                let preview = engine.call("preview-files", Value::Null)?;
                assert_eq!(preview["ok"], true, "{}", preview["error"]);
                let file = json!({"path":"Middlewares/FreeRTOS/tasks.c"});
                let read = engine.call("read-preview-file", file.clone())?;
                assert_eq!(read["ok"], true, "{}", read["error"]);
                assert_eq!(
                    read["content"].as_str().unwrap().as_bytes(),
                    std::fs::read(kernel)?
                );
                engine.call("open-recent", json!({"path":s["project"]["path"]}))?;
                assert_eq!(engine.call("read-preview-file", file)?["ok"], false);
            }
        }
        Ok(())
    }
}
