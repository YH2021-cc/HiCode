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

pub fn root() -> PathBuf {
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

pub struct Engine {
    child: Child,
    input: ChildStdin,
    output: BufReader<ChildStdout>,
    progress: Option<Sender<Value>>,
}
impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Engine {
    pub fn start() -> Result<Self> {
        Self::start_in(workspace())
    }
    fn start_in(dir: PathBuf) -> Result<Self> {
        let path = root().join("native/target/engine.cjs");
        if !path.exists() {
            bail!("请先运行 node native/engine.mjs")
        }
        let mut command = Command::new("node");
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            command.creation_flags(0x08000000);
        }
        let mut child = command
            .arg(path)
            .current_dir(root())
            .env("MGCODE_WORKSPACE", dir)
            .env("HICODE_GPUI_ART", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .context("启动工程服务失败")?;
        let input = child.stdin.take().unwrap();
        let output = BufReader::new(child.stdout.take().unwrap());
        Ok(Self {
            child,
            input,
            output,
            progress: None,
        })
    }
    pub fn call(&mut self, action: &str, payload: Value) -> Result<Value> {
        writeln!(self.input, "{}", json!({"action":action,"payload":payload}))?;
        self.input.flush()?;
        loop {
            let mut s = String::new();
            if self.output.read_line(&mut s)? == 0 {
                bail!("工程服务已退出")
            }
            let mut v: Value = serde_json::from_str(&s)?;
            if let Some(err) = v["error"].as_str() {
                bail!("{err}")
            }
            if let Some(progress) = v.get("progress") {
                if let Some(tx) = &self.progress {
                    let _ = tx.send(progress.clone());
                }
                continue;
            }
            return Ok(v["result"].take());
        }
    }
}
// Explicit hand-off for editors still in v1. Suspend writes until it exits.
fn classic(path: &Value) -> Result<()> {
    let exe = root().join("node_modules/electron/dist/electron.exe");
    if !exe.is_file() || !root().join("app/dist-electron/main.cjs").is_file() {
        bail!("请先运行 npm run app:build")
    }
    let mut cmd = Command::new(exe);
    cmd.current_dir(root())
        .env_remove("ELECTRON_RUN_AS_NODE")
        .env_remove("MGCODE_OPEN_PROJECT")
        .env("MGCODE_WORKSPACE", workspace())
        .arg(format!(
            "--user-data-dir={}",
            workspace().join(".classic").display()
        ))
        .arg(".");
    if let Some(s) = path.as_str() {
        cmd.arg(s);
    }
    if !cmd.status()?.success() {
        bail!("原版窗口异常退出，请重新打开工程")
    }
    Ok(())
}
pub struct Worker {
    pub send: Sender<(&'static str, Value)>,
    pub recv: Receiver<Result<Value>>,
    pub progress: Receiver<Value>,
}
impl Worker {
    pub fn new() -> Self {
        let (send, rx) = mpsc::channel::<(&'static str, Value)>();
        let (tx, recv) = mpsc::channel();
        let (events, progress) = mpsc::channel();
        thread::spawn(move || {
            let mut engine = None;
            for (action, payload) in rx {
                let reply = (|| {
                    if action == "info" {
                        return crate::catalog::load();
                    }
                    if action == "classic" {
                        engine = None;
                        classic(&payload)?;
                        if payload.is_null() {
                            return Ok(Value::Null);
                        }
                        let mut fresh = Engine::start()?;
                        let result = fresh.call("open-recent", json!({"path":payload}))?;
                        engine = Some(fresh);
                        return Ok(result);
                    }
                    if engine.is_none() {
                        engine = Some(Engine::start()?)
                    }
                    let live = engine.as_mut().unwrap();
                    live.progress = Some(events.clone());
                    live.call(action, payload)
                })();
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
        }
        Ok(())
    }
}
