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
    crate::core_ops::validate_project(&record)?;
    payload["record"] = record;
    Ok(payload)
}

pub struct Engine {
    preview: crate::preview::Sources,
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
        Self::start_in(workspace())
    }
    pub(crate) fn start_in(dir: PathBuf) -> Result<Self> {
        let bundle = if cfg!(test) && env::var_os("HICODE_TEST_PORTABLE").is_some() {
            "engine-portable.cjs"
        } else {
            "engine.cjs"
        };
        let path = root().join("native/target").join(bundle);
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
            input,
            output,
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
                let response = match crate::core_ops::request(&v) {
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
            let mut installer = crate::install::Installer::default();
            for (action, payload) in rx {
                let reply = (|| {
                    if action == "info" {
                        return crate::catalog::load();
                    }
                    if update {
                        return installer.call(action, &payload, &events);
                    }
                    if engine.is_none() {
                        engine = Some(Engine::start()?);
                    }
                    engine.as_mut().unwrap().call(action, payload)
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
    fn configure_dma(engine: &mut Engine, f4: bool) -> Result<()> {
        let stream = if f4 { "DMA2 Stream0" } else { "DMA1 Channel1" };
        engine.call("set-peripheral-config",json!({"instance":"MEMTOMEM","patch":{"dma":[{
            "request":"MEMTOMEM","stream":stream,"mode":"normal","priority":"high","direction":"m2m",
            "memInc":true,"periphInc":true,"memDataWidth":"halfword","periphDataWidth":"halfword","useFifo":f4
        }]}}))?;
        Ok(())
    }
    #[test]
    #[ignore = "requires SPL packages, CMake, Ninja and ARM GCC"]
    fn compile_spl() -> Result<()> {
        if env::var_os("HICODE_COMPILE_SPL").is_none() {
            return Ok(());
        }
        let temp = tempfile::tempdir()?;
        let mut engine = Engine::start_in(temp.path().to_owned())?;
        let mut builds = vec![
            ("f0", "STM32F072CBTx"),
            ("f1", "STM32F103C8Tx"),
            ("f4", "STM32F407ZGTx"),
        ];
        if env::var_os("HICODE_MIDDLEWARE").is_some() {
            builds.extend([
                ("f0", "STM32F091CCTx"),
                ("f1", "STM32F103ZETx"),
                ("f4", "STM32F429ZITx"),
            ]);
        }
        for (index, (family, chip)) in builds.into_iter().enumerate() {
            let pack = format!("st.stm32{family}");
            engine.call(
                "open-device",
                json!({"packId":pack,"deviceId":format!("{pack}/{chip}")}),
            )?;
            engine.call("update-project",json!({"toolchain":"cmake-gcc","structure":"current","sdkMode":"copy","sdkCopyAll":false}))?;
            for name in ["CRC", "IWDG", "WWDG"] {
                engine.call("set-peripheral", json!({"instance":name,"mode":"Enabled"}))?;
            }
            for (instance, mode) in [
                ("USART1", "Asynchronous"),
                ("SPI1", "Enabled"),
                ("I2C1", "Enabled"),
                ("TIM3", "Enabled"),
                ("ADC1", "Enabled"),
            ] {
                let instance = if family == "f0" && instance == "ADC1" {
                    "ADC"
                } else {
                    instance
                };
                engine
                    .call("set-peripheral", json!({"instance":instance,"mode":mode}))
                    .with_context(|| format!("{chip} {instance}"))?;
            }
            configure_dma(&mut engine, family == "f4")?;
            if index >= 3 {
                engine.call("middleware-toggle", json!({"id":"FreeRTOS","value":true}))?;
                engine.call(
                    "middleware-edit",
                    json!({"id":"FreeRTOS","key":"heapSize","value":4096}),
                )?;
                engine.call(
                    "middleware-edit",
                    json!({"id":"FreeRTOS","key":"tickSource","value":"TIM1"}),
                )?;
                engine.call("middleware-toggle", json!({"id":"LVGL","value":true}))?;
                engine.call(
                    "middleware-edit",
                    json!({"id":"LVGL","key":"LV_MEM_SIZE","value":8192}),
                )?;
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
            for instance in [
                "SPI1",
                "I2C1",
                "TIM3",
                if family == "f0" { "USART1" } else { "UART1" },
                if family == "f0" { "ADC" } else { "ADC1" },
            ] {
                let name = format!("STL_{instance}_Init");
                anyhow::ensure!(
                    symbols
                        .lines()
                        .any(|line| line.split_whitespace().last() == Some(name.as_str())),
                    "{chip}: missing {name} in ELF"
                );
            }
            if index >= 3 {
                assert!(
                    ninja.contains("lv_obj.c") && ninja.contains("freertos.c"),
                    "{chip} middleware sources"
                );
                assert!(
                    symbols.contains("vPortSetupTimerInterrupt"),
                    "{chip} timer tick"
                );
            }
            println!("ARM GCC OK {chip}");
        }
        Ok(())
    }

    #[test]
    #[ignore = "requires FreeRTOS and LVGL packages"]
    fn middleware_matrix() -> Result<()> {
        if env::var_os("HICODE_MIDDLEWARE").is_none() {
            return Ok(());
        }
        let temp = tempfile::tempdir()?;
        let devices = catalog::load()?;
        let all = arr(&devices["devices"]);
        assert_eq!(all.len(), 340);
        thread::scope(|scope| -> Result<()> {
            let jobs = all
                .chunks(85)
                .enumerate()
                .map(|(index, part)| {
                    let dir = temp.path().join(index.to_string());
                    scope.spawn(move || -> Result<()> {
                        std::fs::create_dir_all(&dir)?;
                        let mut engine = Engine::start_in(dir)?;
                        for (i, d) in part.iter().enumerate() {
                            let id = &d["id"];
                            let state = engine
                                .call("open-device", json!({"deviceId":id,"packId":d["packId"]}))?;
                            let timer = if arr(&state["peripherals"])
                                .iter()
                                .any(|p| p["instance"] == "TIM1")
                            {
                                "TIM1"
                            } else {
                                "TIM2"
                            };
                            engine
                                .call("middleware-toggle", json!({"id":"FreeRTOS","value":true}))
                                .with_context(|| format!("{id} FreeRTOS"))?;
                            engine
                                .call(
                                    "middleware-edit",
                                    json!({"id":"FreeRTOS","key":"tickSource","value":timer}),
                                )
                                .with_context(|| format!("{id} {timer}"))?;
                            engine
                                .call("middleware-toggle", json!({"id":"LVGL","value":true}))
                                .with_context(|| format!("{id} LVGL"))?;
                            engine.call(
                                "middleware-edit",
                                json!({"id":"LVGL","key":"LV_MEM_SIZE","value":8192}),
                            )?;
                            let view = engine.call("preview-files", Value::Null)?;
                            anyhow::ensure!(view["ok"] == true, "{id} {}", view["error"]);
                            let files = arr(&view["files"]);
                            anyhow::ensure!(
                                files.iter().any(|f| txt(&f["path"]).ends_with("lv_conf.h")
                                    && txt(&f["content"]).contains("8192")),
                                "{id} LVGL"
                            );
                            anyhow::ensure!(
                                files.iter().any(|f| txt(&f["path"]).ends_with("freertos.c")
                                    && txt(&f["content"]).contains("vPortSetupTimerInterrupt")),
                                "{id} tick"
                            );
                            if i % 20 == 0 {
                                eprintln!("Middleware group {index} {i}/85 {id}");
                            }
                        }
                        Ok(())
                    })
                })
                .collect::<Vec<_>>();
            for job in jobs {
                job.join().unwrap()?;
            }
            Ok(())
        })
    }
    #[test]
    #[ignore = "requires native/engine.mjs"]
    fn peripheral_spl_matrix() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let catalog = catalog::load()?;
        let devices = arr(&catalog["devices"]);
        assert_eq!(devices.len(), 340);
        let sample = env::var_os("HICODE_SPL_SAMPLE").is_some();
        let devices = devices
            .iter()
            .filter(|d| {
                !sample
                    || [
                        "F072CBTx", "F103C8Tx", "F103ZETx", "F407ZGTx", "F030F4Px", "F429ZITx",
                    ]
                    .iter()
                    .any(|s| txt(&d["id"]).ends_with(s))
            })
            .collect::<Vec<_>>();
        thread::scope(|scope| -> Result<()> {
            let jobs = devices
                .chunks(devices.len().div_ceil(4))
                .enumerate()
                .map(|(index, part)| {
                    let path = temp.path().join(index.to_string());
                    scope.spawn(move || -> Result<usize> {
                        std::fs::create_dir(&path)?;
                        let mut engine = Engine::start_in(path)?;
                        let mut count = 0;
                        for (i, d) in part.iter().enumerate() {
                            let id = &d["id"];
                            let state = engine
                                .call("open-device", json!({"deviceId":id,"packId":d["packId"]}))?;
                            let ports = arr(&state["peripherals"]);
                            if !txt(id).contains("STM32F0") {
                                let next = engine.call(
                                    "nvic-change",
                                    json!({"key":"priorityGroup","value":3}),
                                )?;
                                anyhow::ensure!(
                                    next["nvic"]["priorityGroup"] == 3,
                                    "{id} priority group"
                                );
                                engine.call(
                                    "nvic-change",
                                    json!({"key":"priorityGroup","value":4}),
                                )?;
                            }
                            let pin = arr(&state["pins"])
                                .iter()
                                .find(|p| {
                                    txt(&p["signal"]).is_empty()
                                        && arr(&p["candidates"]).iter().any(|x| x == "GPIO_Output")
                                })
                                .with_context(|| format!("{id} free GPIO"))?;
                            let pin = &pin["name"];
                            engine.call("assign", json!({"pin":pin,"signal":"GPIO_Output"}))?;
                            let conflict = engine
                                .call(
                                    "assign-many",
                                    json!({"entries":[{"pin":pin,"signal":"GPIO_Input"}]}),
                                )
                                .unwrap_err();
                            anyhow::ensure!(
                                conflict.to_string().contains("引脚冲突"),
                                "{id} {conflict}"
                            );
                            let kept = engine.call("refresh-state", Value::Null)?;
                            anyhow::ensure!(
                                arr(&kept["pins"])
                                    .iter()
                                    .any(|p| p["name"] == *pin && p["signal"] == "GPIO_Output"),
                                "{id} pin rollback"
                            );
                            engine.call("assign", json!({"pin":pin,"signal":null}))?;
                            for kind in ["serial", "spi", "i2c", "can", "adc", "dac", "tim"] {
                                let Some(port) = ports.iter().find(|p| p["kind"] == kind) else {
                                    continue;
                                };
                                let instance = &port["instance"];
                                let mode = if kind == "serial" {
                                    "Asynchronous"
                                } else {
                                    "Enabled"
                                };
                                let live = engine
                                    .call(
                                        "set-peripheral",
                                        json!({"instance":instance,"mode":mode}),
                                    )
                                    .with_context(|| format!("{id} {instance}"))?;
                                anyhow::ensure!(
                                    arr(&live["peripherals"])
                                        .iter()
                                        .any(|p| p["instance"] == *instance && p["active"] == true),
                                    "{id} {instance} inactive"
                                );
                                if kind == "adc" {
                                    let mut row = catalog::routes(txt(id), txt(instance))
                                        .into_iter()
                                        .next()
                                        .context("missing ADC DMA route")?;
                                    row["priority"] = json!("high");
                                    let configured = engine
                                        .call(
                                            "set-peripheral-config",
                                            json!({"instance":instance,"patch":{"dma":[row]}}),
                                        )
                                        .with_context(|| format!("{id} ADC DMA"))?;
                                    let vector = arr(&configured["nativeVectors"])
                                        .iter()
                                        .find(|v| {
                                            txt(&v["irq"]).starts_with("DMA")
                                                && arr(&v["owners"]).contains(instance)
                                        })
                                        .with_context(|| format!("{id} ADC DMA vector"))?;
                                    let irq = &vector["irq"];
                                    if vector["forced"] != true && vector["enabled"] != true {
                                        engine.call(
                                            "nvic-change",
                                            json!({"irq":irq,"key":"enabled","value":true}),
                                        )?;
                                    }
                                    let set = engine
                                        .call(
                                            "nvic-change",
                                            json!({"irq":irq,"key":"preempt","value":1}),
                                        )
                                        .with_context(|| format!("{id} {irq}"))?;
                                    anyhow::ensure!(
                                        arr(&set["nativeVectors"])
                                            .iter()
                                            .any(|v| v["irq"] == *irq && v["preempt"] == 1),
                                        "{id} NVIC edit"
                                    );
                                    let failure = engine
                                        .call(
                                            "set-peripheral-config",
                                            json!({"instance":instance,"patch":{"dma":[row,row]}}),
                                        )
                                        .unwrap_err();
                                    anyhow::ensure!(
                                        failure.to_string().contains("DMA 通道冲突"),
                                        "{id} {failure}"
                                    );
                                    let kept = engine.call("refresh-state", Value::Null)?;
                                    anyhow::ensure!(
                                        kept["nativeVectors"] == set["nativeVectors"]
                                            && kept["peripherals"] == set["peripherals"],
                                        "{id} DMA rollback"
                                    );
                                }
                                let view = engine.call("preview-files", Value::Null)?;
                                anyhow::ensure!(
                                    view["ok"] == true,
                                    "{id} {instance} {}",
                                    view["error"]
                                );
                                let needle = format!(
                                    "/stl_{}",
                                    if kind == "serial" { "uart" } else { kind }
                                );
                                anyhow::ensure!(
                                    arr(&view["files"]).iter().any(|f| txt(&f["path"])
                                        .to_lowercase()
                                        .contains(&needle)
                                        && txt(&f["path"]).ends_with(".c")
                                        && !txt(&f["content"]).is_empty()),
                                    "{id} {instance} missing {needle}"
                                );
                                count += 1;
                                engine.call(
                                    "set-peripheral",
                                    json!({"instance":instance,"mode":null}),
                                )?;
                            }
                            if i % 20 == 0 {
                                eprintln!("SPL {index} {i}/{} {id} {count}", part.len());
                            }
                        }
                        Ok(count)
                    })
                })
                .collect::<Vec<_>>();
            let mut total = 0;
            for job in jobs {
                total += job.join().unwrap()?;
            }
            eprintln!("SPL {} devices {total} previews", devices.len());
            anyhow::ensure!(total >= devices.len() * 4, "unexpected coverage");
            Ok(())
        })
    }
    #[test]
    #[ignore = "requires native/engine.mjs and the differential bundle"]
    fn activation_matrix() -> Result<()> {
        if env::var_os("HICODE_TEST_PORTABLE").is_some() {
            return Ok(());
        }
        let tmp = tempfile::tempdir()?;
        let catalog = catalog::load()?;
        let devices = arr(&catalog["devices"]);
        assert_eq!(devices.len(), 340);
        thread::scope(|scope| -> Result<()> {
            let mut jobs = vec![];
            for (idx, group) in devices.chunks(85).enumerate() {
                let path = tmp.path().join(idx.to_string());
                jobs.push(scope.spawn(move||->Result<(usize,usize,usize,usize,usize)>{
                    std::fs::create_dir(&path)?;
                    let mut engine=Engine::start_in(path)?;
                    let(mut passed,mut denied,mut bad,mut guards,mut ticks)=(0,0,0,0,0);
                    for (pos,d) in group.iter().enumerate(){
                        let id=&d["id"];
                        engine.call("open-device",json!({"deviceId":id,"packId":d["packId"]}))?;
                        let mut req=engine.call("activation-fixtures",Value::Null)?;
                        for (timer,irq) in req["ticks"].as_object().unwrap(){
                            let file=json!({"device":{"id":id},"middleware":{"freertos":{"enabled":true,"tickSource":timer}}});
                            let result=crate::resource_owner::tick(&file);
                            let expected=irq.as_str();
                            anyhow::ensure!(result.as_ref().ok().and_then(|v|v.as_deref())==expected,"{id} {timer} {irq} {result:?}");
                            ticks+=1;
                        }
                        let cases=req["cases"].take();
                        anyhow::ensure!(!arr(&cases).is_empty(),"{id} empty fixture");
                        for case in arr(&cases){
                            req["change"]=case["change"].clone();
                            req["supported"]=json!(true);
                            req["project"]=case["project"].clone();
                            req["shared"]=case["shared"].clone();
                            req["prepared"]=json!({"memory":false,"pins":case["project"].get("pins").cloned().unwrap_or(json!({})),"peripherals":case["project"].get("peripherals").cloned().unwrap_or(json!({}))});
                            match crate::peripheral_edit::apply(&req){
                              Ok(mut actual) if actual==case["expected"]=>{
                                passed+=1;
                                if let Some(pin)=case["removal"]["pin"].as_str(){
                                    let before=actual["pins"].clone();
                                    actual["pins"].as_object_mut().unwrap().remove(pin);
                                    let check=crate::activation::guard::check(&json!({"project":actual,"before":before}));
                                    anyhow::ensure!(case["removal"]["blocked"]==check.is_err(),"{id} {} remove {pin} {check:?}",req["change"]);
                                    guards+=1;
                                }
                              },
                              Err(_) if case["error"].is_string()=>denied+=1,
                              v=>{bad+=1;if bad<=4{eprintln!("DIFF {id} {} expected {} {} got {v:?}",req["change"],case["expected"],case["error"])}}
                            }
                        }
                        if pos%40==0{eprintln!("ACT {idx} {pos} {id} {passed} {denied} {bad}");}
                    }
                    Ok((passed,denied,bad,guards,ticks))
                }));
            }
            let (mut removals, mut timers) = (0, 0);
            let (mut good, mut rejected, mut mismatches) = (0, 0, 0);
            for job in jobs {
                let (a, b, c, g, t) = job.join().unwrap()?;
                removals += g;
                timers += t;
                good += a;
                rejected += b;
                mismatches += c;
            }
            eprintln!(
                "Activation 340 devices {good} plans {rejected} rejected {mismatches} mismatches, {removals} removals, {timers} time bases"
            );
            anyhow::ensure!(mismatches == 0, "activation differences");
            Ok(())
        })
    }
    #[test]
    #[ignore = "requires native/engine.mjs"]
    fn timer_pin_matrix() -> Result<()> {
        let tmp = tempfile::tempdir()?;
        let catalog = catalog::load()?;
        let devices = arr(&catalog["devices"]);
        assert_eq!(devices.len(), 340);
        thread::scope(|scope| -> Result<()> {
            let mut jobs = vec![];
            for (idx, group) in devices.chunks(85).enumerate() {
                let path = tmp.path().join(idx.to_string());
                jobs.push(scope.spawn(move || -> Result<()> {
                    std::fs::create_dir(&path)?;
                    let mut engine = Engine::start_in(path)?;
                    for (pos, d) in group.iter().enumerate() {
                        let id = &d["id"];
                        let state = engine
                            .call("open-device", json!({"deviceId":id,"packId":d["packId"]}))?;
                        let pin = arr(&state["pins"])
                            .iter()
                            .find(|p| {
                                txt(&p["signal"]).is_empty()
                                    && arr(&p["candidates"]).iter().any(|c| c == "TIM3_CH1")
                            })
                            .with_context(|| format!("{id} no TIM3 pad"))?;
                        let name = &pin["name"];
                        let active = engine
                            .call(
                                "set-peripheral",
                                json!({"instance":"TIM3","mode":"Enabled"}),
                            )
                            .with_context(|| format!("{id} TIM3"))?;
                        let linked = arr(&active["pins"])
                            .iter()
                            .any(|p| p["signal"] == "TIM3_CH1");
                        if linked {
                            engine.call("assign", json!({"pin":name,"signal":null}))?;
                        }
                        let live = engine
                            .call("assign", json!({"pin":name,"signal":"TIM3_CH1"}))
                            .with_context(|| format!("{id} {name}"))?;
                        let mode = |s: &Value| {
                            arr(&s["peripherals"])
                                .iter()
                                .find(|p| p["instance"] == "TIM3")
                                .map(|p| txt(&p["params"]["ch1Mode"]).to_owned())
                                .unwrap_or_default()
                        };
                        anyhow::ensure!(mode(&live) == "pwm", "{id} {name} {:?}", mode(&live));
                        let off = engine.call("assign", json!({"pin":name,"signal":null}))?;
                        anyhow::ensure!(mode(&off) == "disable", "{id} remove TIM3 CH1");
                        if pos % 40 == 0 {
                            eprintln!("TIM3 {idx} {pos} {id}");
                        }
                    }
                    Ok(())
                }));
            }
            for job in jobs {
                job.join().unwrap()?;
            }
            eprintln!("TIM3 340 device assignments and removals");
            Ok(())
        })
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
            engine.call("set-hse-frequency", json!({"freqHz":8000000}))?;
            let reset = engine.call("set-clock", Value::Null)?;
            assert_eq!(reset["clock"]["hclk"],max,"{id}");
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
            configure_dma(&mut engine, txt(id).contains("STM32F4"))?;
            let files = engine.call("preview-files", Value::Null)?;
            assert!(
                arr(&files["files"])
                    .iter()
                    .any(|f| txt(&f["path"]).ends_with("stl_dma_memory.h")),
                "{id} {}",
                files["error"]
            );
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
