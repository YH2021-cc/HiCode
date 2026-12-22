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
}
impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}
impl Engine {
    pub fn start() -> Result<Self> {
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
            .env("MGCODE_WORKSPACE", workspace())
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
        })
    }
    pub fn call(&mut self, action: &str, payload: Value) -> Result<Value> {
        writeln!(self.input, "{}", json!({"action":action,"payload":payload}))?;
        self.input.flush()?;
        let mut s = String::new();
        if self.output.read_line(&mut s)? == 0 {
            bail!("工程服务已退出")
        }
        let mut v: Value = serde_json::from_str(&s)?;
        if let Some(err) = v["error"].as_str() {
            bail!("{err}")
        }
        Ok(v["result"].take())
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
}
impl Worker {
    pub fn new() -> Self {
        let (send, rx) = mpsc::channel::<(&'static str, Value)>();
        let (tx, recv) = mpsc::channel();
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
                    engine.as_mut().unwrap().call(action, payload)
                })();
                if tx.send(reply).is_err() {
                    break;
                }
            }
        });
        Self { send, recv }
    }
}
