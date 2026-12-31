use super::*;
use std::{collections::VecDeque, io::Write};

pub struct Audit {
    steps: VecDeque<String>,
    pub tabs: std::cell::Cell<Option<(usize, settings::TabMarker)>>,
    deep: bool,
    catalog: bool,
    started: Instant,
    current: String,
    since: Instant,
    frames: usize,
    file: std::fs::File,
}
impl Audit {
    pub fn new() -> Option<Self> {
        if !std::env::args().any(|s| s == "--ui-audit") {
            return None;
        }
        let dir = workspace();
        assert!(std::env::var_os("MGCODE_WORKSPACE").is_some() && !dir.exists());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("pid"), std::process::id().to_string()).unwrap();
        let file = std::fs::File::create(dir.join("frames.jsonl")).unwrap();
        let mut steps: VecDeque<String> = [
            "hover",
            "press",
            "updates",
            "close-updates",
            "devices",
            "filter",
            "home",
            "packages",
            "middleware",
            "close",
        ]
        .into_iter()
        .map(String::from)
        .collect();
        for id in ["STM32F072CBTx", "STM32F103ZETx", "STM32F429ZITx"] {
            steps.push_back(format!("open {id}"));
            for step in [
                "list",
                "chip",
                "pin",
                "electrical",
                "enable",
                "ports",
                "rtos",
                "FreeRTOS",
                "lv",
                "LVGL",
                "clock",
                "zoom-in",
                "zoom-reset",
                "dropdown",
                "highlight",
                "cancel",
                "code",
                "options",
                "preview",
                "chip",
            ] {
                steps.push_back(step.into());
            }
        }
        for _ in 0..8 {
            for step in ["clock", "code", "chip"] {
                steps.push_back(step.into());
            }
        }
        let catalog = std::env::args().any(|s| s == "--catalog");
        if catalog {
            steps.truncate(10);
            steps.push_back("catalog".into());
        }
        Some(Self {
            catalog,
            started: Instant::now(),
            steps,
            tabs: Default::default(),
            deep: std::env::args().any(|s| s == "--deep"),
            current: "home".into(),
            since: Instant::now(),
            frames: 0,
            file,
        })
    }
    pub fn step(&mut self, ui: &mut HiCode, w: &mut Window, cx: &mut Cx) {
        let dt = self.since.elapsed().as_millis();
        self.frames += 1;
        let size = w.viewport_size();
        let sample = json!({
            "elapsed": self.started.elapsed().as_millis(),
            "device":ui.state["project"]["deviceId"],"package":ui.state["project"]["packageName"],
            "pinTab": HiCode::tween(ui.pin_tab_start,ui.pin_from,ui.pin_tab as f32),
            "files": ui.files.len(), "pin": ui.pin,
            "ports": arr(&ui.state["peripherals"]).len(),
            "step": self.current, "page": format!("{:?}",ui.page), "ms": dt, "frame": self.frames,
            "nav": ui.offset(), "busy": ui.busy, "error": ui.error, "width": f32::from(size.width),
            "height": f32::from(size.height), "id": ui.id, "tab": ui.tab,
            "hover": ui.hover_progress("primary:choose"),
            "press": ui.pressed.as_ref().map(|(_,start)|art::press(start.elapsed().as_secs_f32())),
            "switch": ui.switching.as_ref().map(|(_,start)|art::switch(start.elapsed().as_secs_f32())),
            "graphic": ui.drawing.image.is_some(), "wires":ui.tree.wires.image.is_some()
        });
        writeln!(self.file, "{}", sample).unwrap();
        if dt > 60000 || ui.error.is_some() {
            cx.quit();
            return;
        }
        w.request_animation_frame();
        if ui.busy.is_some()
            || (self.current.starts_with("open ") && ui.drawing.image.is_none())
            || (self.current == "clock" && ui.tree.wires.image.is_none())
        {
            return;
        }
        let fast = self.current.starts_with("port ")
            || self.current.starts_with("tab ")
            || self.current.starts_with("off ");
        if self.catalog {
            // Each step is observed on the next render, after its first paint.
            let duration = match self.current.as_str() {
                "electrical" | "gate" | "clock" | "code" | "chip" | "hover" | "press" => 340,
                "options" | "preview" | "list" | "pin" | "ports" | "dropdown" | "highlight"
                | "cancel" => 90,
                _ if fast => 0,
                _ => 75,
            };
            let in_motion = match self.current.as_str() {
                "chip" | "code" | "clock" => ui.started.elapsed().as_millis() < 305,
                "electrical" => ui.pin_tab_start.elapsed().as_millis() < 305,
                "gate" => ui
                    .switching
                    .as_ref()
                    .is_some_and(|(_, t)| t.elapsed().as_millis() < 320),
                "press" => ui
                    .pressed
                    .as_ref()
                    .is_some_and(|(_, t)| t.elapsed().as_millis() < 235),
                "hover" => ui.hover_progress("primary:choose") < 1.,
                _ => false,
            };
            if dt < duration || in_motion {
                return;
            }
        } else if self.frames < 3 || dt < if fast { 70 } else { 375 } {
            return;
        }
        if self.deep && self.current.starts_with("port ") {
            if let Some((n, _)) = self.tabs.get() {
                for i in (1..n).rev() {
                    self.steps.push_front(format!("tab {i}"));
                }
            }
        }
        if self.deep && matches!(self.current.as_str(), "FreeRTOS" | "LVGL") {
            for i in (1..arr(&ui.state["nativeMiddleware"]).len()).rev() {
                self.steps.push_front(format!("section {i}"));
            }
        }
        let Some(step) = self.steps.pop_front() else {
            writeln!(self.file, "{{\"done\":true}}").unwrap();
            cx.quit();
            return;
        };
        match step.as_str() {
            "catalog" => {
                let devices = arr(&ui.info["devices"]);
                assert!(!devices.is_empty());
                let limit = std::env::var("HICODE_AUDIT_LIMIT")
                    .ok()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(devices.len());
                for d in devices
                    .iter()
                    .filter(|d| {
                        std::env::var("HICODE_AUDIT_DEVICE").map_or(true, |id| d["id"] == id)
                    })
                    .take(limit)
                {
                    self.steps.push_back(format!("open {}", txt(&d["id"])));
                    for action in [
                        "list",
                        "chip",
                        "pin",
                        "electrical",
                        "gate",
                        "ports",
                        "clock",
                        "dropdown",
                        "highlight",
                        "cancel",
                        "code",
                        "options",
                        "preview",
                        "chip",
                        "back",
                        "hover",
                        "press",
                    ] {
                        self.steps.push_back(action.into());
                    }
                }
            }
            "back" => ui.go(Page::Home),
            "gate" => ui.act(Action::Gate(
                "GPIO".into(),
                !ui.system_gate("GPIO").unwrap(),
            )),
            "hover" => {
                ui.hover
                    .insert("primary:choose".into(), (true, Instant::now(), 0.));
            }
            "press" => {
                ui.pressed = Some(("primary:choose".into(), Instant::now()));
            }
            "updates" => {
                ui.hover
                    .insert("primary:choose".into(), (false, Instant::now(), 1.));
                ui.updates.show_offline();
            }
            "close-updates" => ui.updates.close(),
            "devices" => ui.go(Page::Devices),
            "filter" => ui.act(Action::Family("F1".into())),
            "home" => ui.act(Action::ClosePicker),
            "packages" => ui.library_event(packages::Event::Open, cx),
            "middleware" => ui.library_event(packages::Event::Kind(true), cx),
            "close" => ui.library_event(packages::Event::Close, cx),
            "list" => ui.act(Action::List(true)),
            "chip" => {
                ui.go(Page::Chip);
                ui.act(Action::List(false))
            }
            "pin" => {
                let pins = arr(&ui.state["packagePins"]);
                let pad = pins
                    .iter()
                    .find(|p| p["io"] == true && p["name"] == "PA9")
                    .or_else(|| pins.iter().find(|p| p["io"] == true))
                    .unwrap();
                ui.act(Action::Pin(show(&pad["name"])))
            }
            "electrical" => ui.act(Action::PinTab(1)),
            "enable" => ui.send(
                "set-peripheral",
                json!({"instance":"USART1","mode":"Asynchronous"}),
            ),
            "ports" => {
                if self.deep {
                    ui.send("set-peripheral", json!({"instance":"USART1","mode":null}));
                }
                for p in arr(&ui.state["peripherals"]).iter().rev() {
                    let id = txt(&p["instance"]);
                    let toggle = self.deep
                        && p["active"] != true
                        && p["middleware"] != true
                        && !p["controller"].is_string()
                        && !p["system"].is_array()
                        && !matches!(
                            id,
                            "GPIO" | "RCC" | "SYS" | "Debug" | "SysTick" | "EXTI" | "DMA" | "NVIC"
                        );
                    if toggle {
                        self.steps.push_front(format!("off {id}"));
                    }
                    self.steps.push_front(format!("port {id}"));
                    if toggle {
                        self.steps.push_front(format!("on {id}"));
                    }
                }
            }
            "rtos" | "lv" => ui.send(
                "middleware-toggle",
                json!({"id":if step=="lv"{"LVGL"}else{"FreeRTOS"},"value":true}),
            ),
            "FreeRTOS" | "LVGL" => ui.act(Action::Middleware(step.clone())),
            "clock" => ui.go(Page::Clock),
            "zoom-in" => ui.act(Action::Zoom(0.1)),
            "zoom-reset" => ui.act(Action::Zoom(0.)),
            "dropdown" => ui.act(Action::Edit(Edit {
                anchor: Default::default(),
                label: "AHB Prescaler".into(),
                input: "/1".into(),
                values: vec![json!("/1"), json!("/2"), json!("/4"), json!("/8")],
                op: "clock-change",
                payload: V::Null,
                path: String::new(),
                is_num: false,
                bounds: None,
            })),
            "highlight" => ui.preview = 3,
            "cancel" => ui.act(Action::Cancel),
            "code" => ui.go(Page::Code),
            "options" => ui.act(Action::Tab(1)),
            "preview" => ui.act(Action::Tab(2)),
            s if s.starts_with("open ") => {
                let d = arr(&ui.info["devices"])
                    .iter()
                    .find(|d| txt(&d["id"]).ends_with(&s[5..]))
                    .unwrap();
                ui.send(
                    "open-device",
                    json!({"deviceId":d["id"],"packId":d["packId"]}),
                );
            }
            s if s.starts_with("section ") => ui.act(Action::Section(s[8..].parse().unwrap())),
            s if s.starts_with("tab ") => {
                let (_, marker) = self.tabs.get().unwrap();
                ui.act(Action::ParameterTab(s[4..].parse().unwrap(), marker));
            }
            s if s.starts_with("on ") || s.starts_with("off ") => {
                let (op, id) = s.split_once(' ').unwrap();
                let p = arr(&ui.state["peripherals"])
                    .iter()
                    .find(|v| v["instance"] == id)
                    .unwrap();
                let mode = if op == "off" {
                    V::Null
                } else {
                    json!(p["modes"][0].as_str().unwrap_or("Enabled"))
                };
                ui.go(Page::Chip);
                ui.send("set-peripheral", json!({"instance":id,"mode":mode}))
            }
            s if s.starts_with("port ") => {
                self.tabs.set(None);
                ui.act(Action::Select(s[5..].into()));
                ui.go(Page::Params);
            }
            _ => unreachable!(),
        }
        self.since = Instant::now();
        self.frames = 0;
        // Optional deterministic reproduction of the missed return animation.
        if self.catalog
            && step == "chip"
            && self.current == "preview"
            && std::env::var("HICODE_AUDIT_STALL")
                .is_ok_and(|id| ui.state["project"]["deviceId"] == id)
        {
            std::thread::sleep(std::time::Duration::from_millis(410));
        }
        self.current = step;
    }
}
