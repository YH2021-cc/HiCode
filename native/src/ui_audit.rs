use super::*;
use std::{collections::VecDeque, io::Write};

pub struct Audit {
    steps: VecDeque<String>,
    pub tabs: std::cell::Cell<Option<(usize, settings::TabMarker)>>,
    deep: bool,
    controls: std::cell::RefCell<Vec<Edit>>,
    count: std::cell::Cell<usize>,
    extra: std::cell::RefCell<Vec<String>>,
    probes: Vec<Edit>,
    soak: u64,
    round: usize,
    #[cfg(feature = "dpi-audit")]
    scale: f32,
    catalog: bool,
    started: Instant,
    last_frame: Instant,
    paused: std::time::Duration,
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
            controls: Default::default(),
            count: Default::default(),
            extra: Default::default(),
            probes: Vec::new(),
            round: 0,
            soak: std::env::var("HICODE_SOAK_SECONDS")
                .ok()
                .and_then(|s| s.parse().ok())
                .unwrap_or(0),
            #[cfg(feature = "dpi-audit")]
            scale: 1.,
            catalog,
            started: Instant::now(),
            last_frame: Instant::now(),
            paused: Default::default(),
            steps,
            tabs: Default::default(),
            deep: std::env::args().any(|s| s == "--deep"),
            current: "home".into(),
            since: Instant::now(),
            frames: 0,
            file,
        })
    }
    pub fn observe(&self, a: &Action) {
        if !self.catalog || !self.deep {
            return;
        }
        self.count.set(self.count.get() + 1);
        match a {
            Action::Edit(e) => self.controls.borrow_mut().push(e.clone()),
            Action::Section(i) => self.extra.borrow_mut().push(format!("group {i}")),
            Action::Tab(i) => self.extra.borrow_mut().push(format!("direct {i}")),
            _ => {}
        }
    }
    pub fn step(&mut self, ui: &mut HiCode, w: &mut Window, cx: &mut Cx) {
        #[cfg(feature = "dpi-audit")]
        if (w.scale_factor() - self.scale).abs() > 0.001 && std::env::args().any(|s| s == "--dpi") {
            w.set_scale_factor(self.scale);
        }
        // A hidden or suspended Windows surface may stop receiving frames.
        // Preserve the wall clock trace, exclude long gaps from active test time.
        let now = Instant::now();
        let gap = now.duration_since(std::mem::replace(&mut self.last_frame, now));
        if gap > std::time::Duration::from_secs(1) {
            self.paused += gap;
            self.since += gap.min(now.duration_since(self.since));
        }
        let active = self.started.elapsed().saturating_sub(self.paused);
        let dt = self.since.elapsed().as_millis();
        let controls = self.controls.take();
        let count = self.count.replace(0);
        let extra = self.extra.take();
        let inspecting = self.current.starts_with("port ")
            || self.current.starts_with("tab ")
            || self.current.starts_with("direct ")
            || self.current.starts_with("group ")
            || self.current.starts_with("section ")
            || matches!(self.current.as_str(), "FreeRTOS" | "LVGL");
        let waiting_for_rows = matches!(self.current.as_str(), "FreeRTOS" | "LVGL")
            && self.catalog
            && self.deep
            && extra.is_empty();
        let page_ready =
            inspecting && !waiting_for_rows && ui.busy.is_none() && ui.page == Page::Params;
        let info = if page_ready {
            Some(
                json!({"tabs":self.tabs.get().map(|t|t.0),"buttons":count,"edits":controls.len(),"extra":extra,"section":ui.section.0}),
            )
        } else {
            None
        };
        self.frames += 1;
        let size = w.viewport_size();
        let sample = json!({
            "round":self.round,"scale":w.scale_factor(),"info":info,
            "animation":art::glide(ui.tab_start.elapsed().as_secs_f32()),
            "anchor":ui.edit.as_ref().and_then(|e|e.anchor.get()).map(|r|[f32::from(r.left()),f32::from(r.top()),f32::from(r.size.width),f32::from(r.size.height)]),
            "field":ui.edit.as_ref().map(|e|json!([e.label,e.values.len(),ui.edit_start.elapsed().as_millis()])),
            "elapsed": self.started.elapsed().as_millis(),"active":active.as_millis(),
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
        if waiting_for_rows
            || ui.busy.is_some()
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
                _ if fast
                    || inspecting
                    || self.current.starts_with("edit ")
                    || self.current == "end-edit"
                    || self.current.starts_with("on ") =>
                {
                    0
                }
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
        if self.catalog && self.deep && page_ready {
            if self.current.starts_with("port ")
                || self.current.starts_with("tab ")
                || matches!(self.current.as_str(), "FreeRTOS" | "LVGL")
            {
                let mut seen = std::collections::HashSet::new();
                for name in extra.into_iter().rev() {
                    if name != format!("direct {}", ui.tab)
                        && name != format!("group {}", ui.section.0)
                        && seen.insert(name.clone())
                    {
                        self.steps.push_front(name)
                    }
                }
            }
            self.probes = controls;
            if !self.probes.is_empty() {
                self.steps.push_front("end-edit".into());
                for i in (0..self.probes.len()).rev() {
                    self.steps.push_front(format!("edit {i}"))
                }
            }
        }
        if !self.catalog && self.deep && matches!(self.current.as_str(), "FreeRTOS" | "LVGL") {
            for i in (1..arr(&ui.state["nativeMiddleware"]).len()).rev() {
                self.steps.push_front(format!("section {i}"));
            }
        }
        // Finish the first matrix, then stop between projects once the soak has elapsed.
        if self.round > 0 && self.current == "press" && active.as_secs() >= self.soak {
            self.steps.clear();
        }
        if self.catalog && self.steps.is_empty() && active.as_secs() < self.soak {
            self.round += 1;
            self.steps.push_back("catalog".into());
        }
        let Some(step) = self.steps.pop_front() else {
            writeln!(self.file, "{{\"done\":true}}").unwrap();
            cx.quit();
            return;
        };
        match step.as_str() {
            "end-edit" => ui.act(Action::Cancel),
            s if s.starts_with("edit ") => {
                ui.act(Action::Cancel);
                let e = self.probes[s[5..].parse::<usize>().unwrap()].clone();
                ui.act(Action::Edit(e));
            }
            s if s.starts_with("group ") => ui.act(Action::Section(s[6..].parse().unwrap())),
            s if s.starts_with("direct ") => ui.act(Action::Tab(s[7..].parse().unwrap())),
            #[cfg(feature = "dpi-audit")]
            s if s.starts_with("dpi ") => {
                let values = s[4..]
                    .split_whitespace()
                    .map(|v| v.parse::<f32>().unwrap())
                    .collect::<Vec<_>>();
                self.scale = values[0];
                w.resize(gpui::size(px(values[1]), px(values[2])));
                w.set_scale_factor(self.scale);
            }
            "catalog" => {
                let devices = arr(&ui.info["devices"]);
                assert!(!devices.is_empty());
                let limit = std::env::var("HICODE_AUDIT_LIMIT")
                    .ok()
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(devices.len());
                for (index, d) in devices
                    .iter()
                    .filter(|d| {
                        std::env::var("HICODE_AUDIT_DEVICE")
                            .map_or(true, |ids| ids.split(',').any(|id| d["id"] == id))
                    })
                    .take(limit)
                    .enumerate()
                {
                    #[cfg(not(feature = "dpi-audit"))]
                    let _ = index;
                    #[cfg(feature = "dpi-audit")]
                    if std::env::args().any(|s| s == "--dpi") {
                        let modes = [
                            "1 1500 850",
                            "1.25 1228 690",
                            "1.5 1024 576",
                            "1.75 900 510",
                            "2 800 480",
                        ];
                        self.steps
                            .push_back(format!("dpi {}", modes[(index + self.round) % 5]));
                    }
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
                        if action == "clock" && self.deep {
                            for item in ["rtos", "FreeRTOS", "lv", "LVGL"] {
                                self.steps.push_back(item.into());
                            }
                        }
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
                if self.deep && !self.catalog {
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
