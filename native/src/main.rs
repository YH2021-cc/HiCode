#![cfg_attr(windows, windows_subsystem = "windows")]
mod activation;
mod adc;
mod art;
use art::icon;
mod branches;
mod can;
mod catalog;
mod clock;
mod clock_solver;
mod controls;
mod engine;
mod core_ops;
mod pll;
mod input;
mod interrupts;
mod vector_model;
mod dma_plan;
mod linkage;
mod memory;
mod packages;
mod peripheral_edit;
mod peripherals;
mod picker;
mod project;
mod preview;
mod properties;
mod rtc;
mod release;
mod resource_owner;
mod install;
mod layout;
mod generation;
mod spl_templates;
mod middleware;
mod project_edit;
use input::Target;
mod serial;
mod settings;
mod sounds;
mod system;
mod timer;
mod timer_pins;
mod tree;
#[cfg(feature = "ui-audit")]
mod ui_audit;
mod updates;
mod views;
mod watchdog;
use engine::{Worker, workspace};
use gpui::prelude::FluentBuilder;
use gpui::*;
use serde_json::{Value as V, json};
use std::{collections::HashMap, path::PathBuf, time::Instant};

const BLUE: u32 = 0x245cf1;
const MUTED: u32 = 0x617797;
const INK: u32 = 0x172941;
const LINE: u32 = 0xdbe5f5;
const BG: u32 = 0xf4f7fc;
const TINT: u32 = 0xeaf1ff;
const WHITE: u32 = 0xffffff;
fn arr(v: &V) -> &[V] {
    v.as_array().map(Vec::as_slice).unwrap_or_default()
}
fn owns_signal(id: &str, signal: &str) -> bool {
    !id.is_empty()
        && (id == signal
            || (id == "Debug"
                && (signal.starts_with("SYS_JT")
                    || signal.starts_with("SYS_SW")
                    || signal.starts_with("SYS_TRACE")
                    || signal == "SYS_NJTRST"))
            || (matches!(id, "FMC" | "FSMC")
                && (signal.starts_with("FMC_") || signal.starts_with("FSMC_")))
            || matches!((id, signal), ("HDMI_CEC", "CEC") | ("IRTIM", "IR_OUT"))
            || signal
                .strip_prefix(id)
                .is_some_and(|suffix| suffix.starts_with('_')))
}
fn txt(v: &V) -> &str {
    v.as_str().unwrap_or("")
}
fn show(v: &V) -> String {
    match v {
        V::String(s) => s.clone(),
        V::Null => "—".into(),
        _ => v.to_string(),
    }
}
fn pin_widths(w: &Window) -> (f32, f32) {
    panel_widths(f32::from(w.viewport_size().width))
}
fn panel_widths(width: f32) -> (f32, f32) {
    if width < 980. {
        let t = ((width - 800.) / 180.).clamp(0., 1.);
        return (170. + 40. * t, 230. + 48. * t);
    }
    (
        (width * 0.171).clamp(210., 270.),
        (width * 0.213).clamp(278., 350.),
    )
}
fn row() -> Div {
    div().flex().items_center().gap_2()
}
fn col() -> Div {
    div().flex().flex_col().gap_2()
}
fn card() -> Div {
    col()
        .p_4()
        .bg(rgb(WHITE))
        .border_1()
        .border_color(rgb(LINE))
        .rounded_xl()
}
fn title(s: impl Into<SharedString>) -> Div {
    div()
        .font_weight(FontWeight::SEMIBOLD)
        .text_size(px(17.))
        .child(s.into())
}
fn note(s: impl Into<SharedString>) -> Div {
    div()
        .text_color(rgb(MUTED))
        .text_size(px(12.))
        .child(s.into())
}
fn scroll(id: impl Into<SharedString>) -> Stateful<Div> {
    col().id(id.into()).min_h_0().flex_1().overflow_y_scroll()
}
fn gap() -> Div {
    div().flex_1()
}
type Cx<'a> = Context<'a, HiCode>;
#[derive(Clone, Copy, PartialEq, Debug)]
enum Page {
    Home,
    Devices,
    Chip,
    Params,
    Clock,
    Code,
}
#[derive(Clone)]
enum Action {
    Library(packages::Event),
    Update(&'static str),
    CopyUpdate,
    IrqView(interrupts::Event),
    IrqCheck(String, Box<Action>),
    Go(Page),
    Request(&'static str, V),
    Forget(usize),
    Dismiss,
    ConfirmDebug(bool),
    Gate(String, bool),
    MemoryPin(String),
    PinTab(usize),
    ToggleRoutes,
    Fold(String),
    Group(String),
    Choose(usize),
    Dma(String),
    DmaSlot(String),
    Family(String),
    ClosePicker,
    ClearQuery,
    ClearFilters,
    SortDevices(usize),
    Select(String),
    Pin(String),
    Tab(usize),
    ParameterTab(usize, settings::TabMarker),
    File(usize),
    ProjectFolders(Vec<String>),
    ProjectDir,
    CopyCode,
    UsbStack(String, bool),
    Section(usize),
    Middleware(String),
    Zoom(f32),
    List(bool),
    Edit(Edit),
    Commit,
    Cancel,
}
#[derive(Clone)]
struct Edit {
    anchor: std::rc::Rc<std::cell::Cell<Option<Bounds<Pixels>>>>,
    label: String,
    input: String,
    values: Vec<V>,
    op: &'static str,
    payload: V,
    path: String,
    is_num: bool,
    bounds: Option<(u64, u64)>,
}
struct HiCode {
    #[cfg(feature = "ui-audit")]
    audit: Option<ui_audit::Audit>,
    engine: Worker,
    pending_route: Option<String>,
    routes_toggled: bool,
    pending_selection: Option<String>,
    switching: Option<(String, Instant)>,
    busy: Option<&'static str>,
    focus: FocusHandle,
    info: V,
    drawing: art::Diagram,
    props_scroll: ScrollHandle,
    list_rail: art::Rail,
    rail: art::Rail,
    preview: usize,
    dropdown: art::Rail,
    edit_start: Instant,
    menu_scroll: ScrollHandle,
    expanded: HashMap<String, (bool, Instant, f32)>,
    signals: art::Rail,
    system_gates: HashMap<String, bool>,
    debug_confirm: Option<(V, Instant)>,
    memory_view: memory::View,
    pin_tab: usize,
    pin_tab_start: Instant,
    pin_from: f32,
    updates: updates::Panel,
    state: V,
    page: Page,
    error: Option<String>,
    status: String,
    query: String,
    pin_index: usize,
    pin_scroll: ScrollHandle,
    content_start: Instant,
    pin_start: Instant,
    pin_focus: bool,
    pin_query: String,
    cursor: input::Cursor,
    picker: picker::Picker,
    id: String,
    pin: String,
    tab: usize,
    constant_draft: V,
    dma_slot: String,
    files: Vec<V>,
    file: usize,
    tree: tree::Tree,
    zoom: f32,
    zoom_from: f32,
    zoom_start: Instant,
    section: (usize, f32, Instant),
    can_motion: can::Motion,
    watchdog_meter: art::Rail,
    irq_view: interrupts::View,
    tab_start: Instant,
    tab_from: f32,
    marker_from: Option<settings::TabMarker>,
    list: bool,
    edit: Option<Edit>,
    last_render: Instant,
    started: Instant,
    last_tab: f32,
    pressed: Option<(String, Instant)>,
    hover: HashMap<String, (bool, Instant, f32)>,
    recents: Vec<PathBuf>,
    folded: std::collections::HashSet<String>,
    library: packages::Library,
}
impl HiCode {
    fn new(w: &mut Window, cx: &mut Cx) -> Self {
        let focus = cx.focus_handle();
        focus.focus(w, cx);
        let mut s = Self {
            #[cfg(feature = "ui-audit")]
            audit: ui_audit::Audit::new(),
            engine: Worker::new(),
            busy: None,
            pending_route: None,
            routes_toggled: false,
            pending_selection: None,
            switching: None,
            focus,
            info: V::Null,
            drawing: Default::default(),
            props_scroll: ScrollHandle::new(),
            list_rail: Default::default(),
            rail: Default::default(),
            expanded: Default::default(),
            preview: 0,
            dropdown: Default::default(),
            edit_start: Instant::now(),
            menu_scroll: ScrollHandle::new(),
            signals: Default::default(),
            system_gates: Default::default(),
            debug_confirm: None,
            memory_view: Default::default(),
            pin_tab: 0,
            pin_tab_start: Instant::now(),
            pin_from: 0.,
            updates: updates::Panel::new(),
            state: V::Null,
            page: Page::Home,
            error: None,
            status: "就绪".into(),
            query: String::new(),
            pin_index: 0,
            pin_scroll: ScrollHandle::new(),
            content_start: Instant::now(),
            pin_start: Instant::now(),
            pin_focus: false,
            pin_query: String::new(),
            cursor: Default::default(),
            picker: Default::default(),
            id: String::new(),
            pin: String::new(),
            tab: 0,
            constant_draft: json!({"name":"","value":""}),
            dma_slot: String::new(),
            files: vec![],
            file: 0,
            tree: Default::default(),
            zoom: 1.,
            zoom_from: 1.,
            zoom_start: Instant::now(),
            section: (0, 0., Instant::now()),
            can_motion: Default::default(),
            watchdog_meter: Default::default(),
            irq_view: Default::default(),
            tab_start: Instant::now(),
            tab_from: 0.,
            marker_from: None,
            list: false,
            edit: None,
            last_render: Instant::now(),
            started: Instant::now(),
            last_tab: 0.,
            pressed: None,
            hover: HashMap::new(),
            recents: vec![],
            folded: Default::default(),
            library: Default::default(),
        };
        s.recents = std::fs::read(workspace().join("recent-v2.json"))
            .ok()
            .and_then(|data| serde_json::from_slice(&data).ok())
            .unwrap_or_default();
        s.send("info", V::Null);
        s
    }
    fn send(&mut self, op: &'static str, v: V) {
        if self.busy.is_some() {
            return;
        }
        if op == "set-peripheral-config" && v["patch"]["dma"].is_array() {
            let previous = if v["instance"] == "MEMTOMEM" {
                &self.state["dmaMemory"]
            } else {
                &self.state["peripherals"]
                    .as_array()
                    .and_then(|ports| ports.iter().find(|p| p["instance"] == v["instance"]))
                    .unwrap_or(&V::Null)["dma"]
            };
            if let Some(added) = arr(&v["patch"]["dma"])
                .iter()
                .find(|d| !arr(previous).iter().any(|old| old["stream"] == d["stream"]))
            {
                self.dma_slot = txt(&added["stream"]).to_owned();
                self.memory_view.arrival = Instant::now();
            }
        }
        if op == "system-change" {
            self.switching = v["stack"]
                .as_str()
                .map(|name| (name.to_owned(), Instant::now()));
        } else if let Some(name) = v["stack"].as_str() {
            self.switching = Some((name.into(), Instant::now()));
        }
        self.pending_route = (op == "assign-route").then(|| show(&v["pin"]));
        self.pending_selection = if (op == "set-peripheral" && v.get("params").is_none())
            || (op == "system-change" && v["sidebar"] == true)
        {
            Some(show(&v["instance"]))
        } else {
            None
        };
        if self.engine.send.send((op, v)).is_ok() {
            self.busy = Some(op)
        } else {
            self.status = "服务未连接，请重新启动".into()
        }
    }
    fn poll(&mut self, w: &mut Window, cx: &mut App) {
        let now = Instant::now();
        let last = std::mem::replace(&mut self.last_render, now);
        if now.duration_since(last).as_millis() > 80 {
            let resume = |t: &mut Instant, ms| art::resume_motion(t, last, now, ms);
            resume(&mut self.started, 305);
            resume(&mut self.tab_start, 305);
            resume(&mut self.pin_tab_start, 305);
            resume(&mut self.content_start, 230);
            resume(&mut self.zoom_start, 305);
            if let Some((_, t)) = &mut self.switching {
                resume(t, 320);
            }
            if let Some((_, t)) = &mut self.pressed {
                resume(t, 235);
            }
            for (_, t, _) in self.hover.values_mut() {
                resume(t, 180);
            }
        }
        self.library.tick();
        self.hover
            .retain(|_, (inside, start, _)| *inside || start.elapsed().as_millis() < 200);
        if self.page == Page::Devices
            && self
                .picker
                .closing
                .is_some_and(|t| t.elapsed().as_millis() >= 145)
        {
            self.go(Page::Home)
        }
        if let Some(p) = self.engine.progress.try_iter().last() {
            self.library.progress = p
        }
        if let Some(op) = self.busy {
            match self.engine.recv.try_recv() {
                Ok(result) => {
                    self.busy = None;
                    match result {
                        Err(e) => {
                            self.pending_selection = None;
                            self.status = "操作失败".into();
                            self.error = Some(e.to_string());
                        }
                        Ok(mut data) => match op {
                            "middleware-pages" => self.state["nativeMiddleware"] = data,
                            "clock-layout" | "clock-lock" => self.tree.load(data, cx),
                            "info" => {
                                self.info = data;
                                if let Some(path) =
                                    std::env::args().nth(1).filter(|s| s.ends_with(".mgproj"))
                                {
                                    self.send("open-recent", json!({"path":path}))
                                }
                            }
                            "packages" | "package-change" => {
                                self.library.data = data;
                                self.library.progress = V::Null;
                                if op == "package-change" {
                                    self.library.filter = "全部".into();
                                    if self.page == Page::Params
                                        && matches!(self.id.as_str(), "LVGL" | "FreeRTOS")
                                    {
                                        self.load_middleware()
                                    }
                                }
                            }
                            "read-preview-file" => {
                                if data["ok"] == true {
                                    if let Some(f) = self.files.get_mut(self.file) {
                                        self.content_start = Instant::now();
                                        f["content"] = data["content"].take();
                                    }
                                } else {
                                    self.error = Some(show(&data["error"]));
                                }
                            }
                            "preview-files" => {
                                if data["ok"] == true {
                                    self.content_start = Instant::now();
                                    self.files = arr(&data["files"]).to_vec();
                                    self.file = self
                                        .files
                                        .iter()
                                        .position(|f| txt(&f["path"]).ends_with("main.c"))
                                        .unwrap_or(0);
                                    self.status = if arr(&self.state["diagnostics"]).is_empty() {
                                        "工程已保存".into()
                                    } else {
                                        show(&self.state["diagnostics"][0]["message"])
                                    };
                                    project::complete_preview(
                                        &mut self.files,
                                        &self.state["project"],
                                    );
                                } else {
                                    self.error = Some(show(&data["error"]));
                                    self.status = "预览失败".into()
                                }
                            }
                            "generate" => {
                                self.status = if data["ok"] == true {
                                    format!("生成完成 · {}", show(&data["outDir"]))
                                } else {
                                    self.error = Some(show(&data["error"]));
                                    "生成失败".into()
                                }
                            }
                            _ => {
                                if data["project"].is_object() {
                                    self.files.clear();
                                    if op == "update-project"
                                        && data["project"]["path"] != self.state["project"]["path"]
                                    {
                                        let old =
                                            PathBuf::from(txt(&self.state["project"]["path"]));
                                        let new = PathBuf::from(txt(&data["project"]["path"]));
                                        self.recents.retain(|path| {
                                            *path != new && (*path != old || old.exists())
                                        });
                                        self.recents.insert(0, new);
                                        self.recents.truncate(20);
                                        self.save_recent();
                                    }
                                    if matches!(op, "open-device" | "open-recent") {
                                        self.system_gates.clear();
                                        self.switching = None;
                                        self.pin_tab = 0;
                                        self.pin_from = 0.;
                                        self.props_scroll = ScrollHandle::new();
                                        self.routes_toggled = false;
                                        self.files.clear();
                                        self.file = 0;
                                        self.pin.clear();
                                        self.id.clear();
                                        self.tree.wires.clear(w, cx);
                                        self.tree = Default::default();
                                        self.zoom = 1.;
                                        self.list = false;
                                        self.go(Page::Chip);
                                        let path = PathBuf::from(txt(&data["project"]["path"]));
                                        self.recents.retain(|p| *p != path);
                                        self.recents.insert(0, path);
                                        self.recents.truncate(20);
                                        self.save_recent();
                                    }
                                    self.status = arr(&data["diagnostics"])
                                        .first()
                                        .map(|v| show(&v["message"]))
                                        .unwrap_or_else(|| "工程已保存".into());
                                    if let Some(bytes) = data["packageArt"].take().as_str() {
                                        if data["project"]["deviceId"]
                                            != self.state["project"]["deviceId"]
                                        {
                                            self.drawing.clear(w, cx);
                                        }
                                        self.drawing.set(bytes, cx)
                                    }
                                    if op == "can-change" {
                                        self.update_can(&data);
                                    }
                                    if op == "memory-change" {
                                        let prev = self.current();
                                        if let Some(next) = arr(&data["peripherals"])
                                            .iter()
                                            .find(|p| p["instance"] == self.id)
                                        {
                                            let index = self.section.0;
                                            if prev["camera"]["signals"]
                                                != next["camera"]["signals"]
                                                || prev["memory"][index]["groups"]
                                                    .as_array()
                                                    .map(Vec::len)
                                                    != next["memory"][index]["groups"]
                                                        .as_array()
                                                        .map(Vec::len)
                                            {
                                                self.memory_view.arrival = Instant::now();
                                            }
                                        }
                                    }
                                    if op == "system-change" && self.pending_selection.is_none() {
                                        if let Some((_, time)) = &mut self.switching {
                                            *time = Instant::now();
                                        }
                                    }
                                    if op == "set-peripheral-config"
                                        && !txt(&self.constant_draft["name"]).is_empty()
                                        && arr(&data["peripherals"]).iter().any(|p| {
                                            p["instance"] == self.id
                                                && arr(&p["constants"]).last()
                                                    == Some(&self.constant_draft)
                                        })
                                    {
                                        self.constant_draft = json!({"name":"","value":""});
                                    }
                                    self.state = data.take();
                                    if matches!(op, "open-device" | "open-recent") {
                                        let pins = arr(&self.state["pins"]);
                                        if let Some(pad) = pins
                                            .iter()
                                            .find(|p| p["name"] == "PA9")
                                            .or_else(|| pins.first())
                                        {
                                            self.act(Action::Pin(show(&pad["name"])));
                                        }
                                    }
                                    if self.page == Page::Code && self.tab == 2 {
                                        self.send("preview-files", V::Null);
                                    }
                                    if self.page == Page::Params
                                        && matches!(self.id.as_str(), "FreeRTOS" | "LVGL")
                                    {
                                        self.load_middleware();
                                    }
                                    if self.page == Page::Clock {
                                        self.send("clock-layout", V::Null);
                                    }
                                    if let Some(pin) = self.pending_route.take() {
                                        self.pin = pin;
                                        self.pin_tab = 0;
                                        self.pin_from = 0.;
                                        self.props_scroll = ScrollHandle::new();
                                        self.routes_toggled = false;
                                        self.memory_view.arrival = Instant::now();
                                    } else if op == "undo-pin"
                                        && !self.id.is_empty()
                                        && !arr(&self.current()["route"]["linked"])
                                            .contains(&json!(self.pin))
                                    {
                                        self.pin = self.first_signal_pin();
                                        self.props_scroll = ScrollHandle::new();
                                        self.routes_toggled = false;
                                    } else if let Some(id) = self.pending_selection.take() {
                                        self.switching = Some((id.clone(), Instant::now()));
                                        self.act(Action::Select(id));
                                    } else if matches!(
                                        op,
                                        "aux-change"
                                            | "tsc-change"
                                            | "sdio-change"
                                            | "eth-change"
                                            | "memory-change"
                                            | "system-change"
                                    ) && !arr(&self.state["pins"]).iter().any(|p| {
                                        txt(&p["name"]) == self.pin
                                            && owns_signal(&self.id, txt(&p["signal"]))
                                    }) {
                                        self.pin = self.first_signal_pin();
                                    } else if op == "assign" {
                                        self.act(Action::Pin(self.pin.clone()));
                                    }
                                }
                            }
                        },
                    }
                }
                Err(std::sync::mpsc::TryRecvError::Empty) => {}
                Err(_) => {
                    self.busy = None;
                    self.status = "工程服务已断开".into()
                }
            }
        }
        if self.busy.is_some()
            || self
                .debug_confirm
                .as_ref()
                .is_some_and(|(_, t)| t.elapsed().as_millis() < 180)
            || self.memory_view.moving()
            || self.library.moving()
            || (self.page == Page::Devices && self.picker.moving())
            || self
                .pressed
                .as_ref()
                .is_some_and(|(_, t)| t.elapsed().as_millis() < 235)
            || self.content_start.elapsed().as_millis() < 230
            || self.list_rail.moving()
            || self.rail.moving()
            || self.dropdown.moving()
            || self.edit_start.elapsed().as_millis() < 230
            || self
                .expanded
                .values()
                .any(|(_, start, _)| start.elapsed().as_millis() < 250)
            || self.signals.moving()
            || self.pin_tab_start.elapsed().as_millis() < 315
            || self
                .switching
                .as_ref()
                .is_some_and(|(_, t)| t.elapsed().as_millis() < 330)
            || self.tree.start.elapsed().as_millis() < 310
            || self.pin_start.elapsed().as_millis() < 200
            || self.zoom_start.elapsed().as_millis() < 310
            || self.can_motion.moving()
            || self.watchdog_meter.moving()
            || self.irq_view.moving()
            || self.section.2.elapsed().as_millis() < 310
            || self.tab_start.elapsed().as_millis() < 310
            || self.started.elapsed().as_millis() < 340
            || self
                .hover
                .values()
                .any(|(_, t, _)| t.elapsed().as_millis() < 200)
        {
            w.request_animation_frame()
        }
    }
    fn save_recent(&self) {
        let _ = std::fs::create_dir_all(workspace());
        let _ = std::fs::write(
            workspace().join("recent-v2.json"),
            json!(self.recents).to_string(),
        );
    }
    fn tween(start: Instant, from: f32, to: f32) -> f32 {
        from + (to - from) * art::glide(start.elapsed().as_secs_f32())
    }
    fn nav(&self) -> f32 {
        match self.page {
            Page::Clock => 1.,
            Page::Code => 2.,
            _ => 0.,
        }
    }
    fn offset(&self) -> f32 {
        Self::tween(self.started, self.last_tab, self.nav())
    }
    fn first_signal_pin(&self) -> String {
        txt(&self.current()["route"]["linked"][0]).to_owned()
    }
    fn go(&mut self, p: Page) {
        self.last_tab = self.offset();
        self.constant_draft = json!({"name":"","value":""});
        self.page = p;
        self.content_start = Instant::now();
        self.picker = Default::default();
        self.pin_focus = false;
        self.pin_query.clear();
        self.cursor = Default::default();
        self.started = Instant::now();
        self.query.clear();
        let bank = arr(&self.current()["memory"])
            .iter()
            .position(|b| b["enabled"] == true)
            .unwrap_or(0);
        self.section = (bank, bank as f32, Instant::now());
        self.memory_view = Default::default();
        self.can_motion = Default::default();
        self.watchdog_meter = Default::default();
        self.irq_view = Default::default();
        self.dma_slot.clear();
        self.tab = 0;
        self.tab_from = 0.;
        self.marker_from = None;
        self.edit = None;
        self.hover.clear();
        if p == Page::Clock {
            self.send("clock-layout", V::Null);
        }
    }
    fn load_middleware(&mut self) {
        if self.state["project"]["middlewareConfig"][self.id.to_lowercase()]["enabled"] == true {
            // Never render the previous middleware's rows while this request is in flight.
            self.state["nativeMiddleware"] = V::Null;
            self.send("middleware-pages", json!({"id":self.id}))
        }
    }
    fn current(&self) -> &V {
        arr(&self.state["peripherals"])
            .iter()
            .find(|p| p["instance"] == self.id)
            .unwrap_or(&V::Null)
    }
    fn act(&mut self, a: Action) {
        if self.busy.is_some() {
            return;
        }
        match a {
            Action::Update(command) => self
                .updates
                .event(command, txt(&self.state["project"]["path"])),
            Action::CopyUpdate => {}
            Action::Library(_) => unreachable!("library events require a UI context"),
            Action::Go(p) => self.go(p),
            Action::IrqView(e) => self.irq_view.apply(e),
            Action::IrqCheck(key, action) => {
                self.irq_view.mark(key);
                self.act(*action)
            }
            Action::Request(op, v) => {
                self.edit = None;
                if op == "system-change" {
                    self.system_request(v)
                } else {
                    self.send(op, v)
                }
            }
            Action::Gate(id, on) => {
                self.system_gates.insert(id.clone(), on);
                self.switching = Some((id.clone(), Instant::now()));
                self.act(Action::Select(id));
            }
            Action::ConfirmDebug(accept) => {
                if let Some((payload, _)) = self.debug_confirm.take() {
                    if accept {
                        self.send("system-change", payload);
                    }
                }
            }
            Action::Dismiss => {
                self.error = None;
                self.updates.close()
            }
            Action::MemoryPin(pin) => self.memory_view.select(pin),
            Action::PinTab(i) => {
                self.pin_from = Self::tween(self.pin_tab_start, self.pin_from, self.pin_tab as f32);
                self.pin_tab = i;
                self.pin_tab_start = Instant::now();
            }
            Action::Group(name) => {
                let (open, portion) = self.group_state(&name);
                self.expanded.insert(name, (!open, Instant::now(), portion));
            }
            Action::Choose(index) => {
                if let Some(mut e) = self.edit.clone() {
                    let Some(value) = e.values.get(index).cloned() else {
                        return;
                    };
                    if e.path.starts_with("/patch/dma/") && e.path.ends_with("/stream") {
                        let routes = catalog::routes(
                            txt(&self.state["project"]["deviceId"]),
                            txt(&e.payload["instance"]),
                        );
                        if let Some(row) = e.payload.pointer_mut(e.path.trim_end_matches("/stream"))
                        {
                            let Some(route) = routes
                                .iter()
                                .find(|r| r["stream"] == value && r["request"] == row["request"])
                            else {
                                return;
                            };
                            row["channel"] = route["channel"].clone();
                            if let Some(obj) = row.as_object_mut() {
                                obj.remove("remap");
                            }
                        }
                    }
                    if value == false && e.path.ends_with("/useFifo") {
                        if let Some(row) =
                            e.payload.pointer_mut(e.path.trim_end_matches("/useFifo"))
                        {
                            row["fifoThreshold"] = json!("full");
                            row["memBurst"] = json!("single");
                            row["periphBurst"] = json!("single");
                        }
                    }
                    self.apply(e, value)
                }
            }
            Action::ToggleRoutes => {
                let opening =
                    arr(&self.current()["route"]["missing"]).is_empty() != self.routes_toggled;
                if opening {
                    self.props_scroll.scroll_to_top_of_item(
                        self.props_scroll.children_count().saturating_sub(1),
                    );
                }
                self.routes_toggled = !self.routes_toggled;
                self.memory_view.arrival = Instant::now();
            }
            Action::ProjectFolders(keys) => {
                self.folded.retain(|name| !name.starts_with("project:"));
                self.folded.extend(keys);
            }
            Action::Fold(name) => {
                if !self.folded.remove(&name) {
                    self.folded.insert(name);
                }
            }
            Action::Forget(i) => {
                self.recents.remove(i);
                self.save_recent()
            }
            Action::Family(f) => {
                self.picker.family = f;
                self.picker.package.clear()
            }
            Action::ClearQuery => {
                self.query.clear();
                self.cursor = Default::default()
            }
            Action::ClearFilters => {
                self.act(Action::ClearQuery);
                self.act(Action::Family(String::new()))
            }
            Action::ClosePicker => {
                self.picker.closing.get_or_insert_with(Instant::now);
            }
            Action::SortDevices(i) => {
                self.picker.reverse = self.picker.sort == Some(i) && !self.picker.reverse;
                self.picker.sort = Some(i)
            }
            Action::DmaSlot(slot) => {
                self.dma_slot = slot;
                self.memory_view.arrival = Instant::now();
            }
            Action::Dma(id) => {
                self.id = id;
                self.go(Page::Params);
                self.tab = if self.current()["special"].is_array() {
                    if arr(&self.current()["irqs"]).is_empty() {
                        1
                    } else {
                        2
                    }
                } else if matches!(txt(&self.current()["kind"]), "tim" | "spi" | "i2c" | "sdio") {
                    2
                } else {
                    3
                };
                self.tab_from = self.tab as f32;
            }
            Action::Select(id) => {
                self.props_scroll = ScrollHandle::new();
                self.routes_toggled = false;
                self.pin_focus = false;
                self.pin_query.clear();
                self.pin_tab = 0;
                self.pin_from = 0.;
                self.id = id;
                self.pin = self.first_signal_pin();
                if self.page == Page::Params {
                    self.go(Page::Chip)
                }
            }
            Action::Pin(pin) => {
                self.props_scroll = ScrollHandle::new();
                self.routes_toggled = false;
                self.pin_query.clear();
                self.pin_focus = false;
                self.pin = pin;
                self.id = arr(&self.state["pins"])
                    .iter()
                    .find(|p| p["name"] == self.pin)
                    .map(|p| {
                        if p["extiMode"].is_string() {
                            return "EXTI".to_owned();
                        }
                        arr(&self.state["peripherals"])
                            .iter()
                            .filter(|port| arr(&port["route"]["linked"]).contains(&p["name"]))
                            .map(|p| txt(&p["instance"]))
                            .max_by_key(|id| id.len())
                            .unwrap_or_default()
                            .to_owned()
                    })
                    .unwrap_or_default()
            }
            Action::ParameterTab(i, marker) => {
                if self.tab != i {
                    self.marker_from = Some(marker);
                    self.act(Action::Tab(i));
                }
            }
            Action::Tab(i) => {
                self.tab_from = Self::tween(self.tab_start, self.tab_from, self.tab as f32);
                self.memory_view.arrival = Instant::now();
                self.tab_start = Instant::now();
                self.tab = i;
                self.dma_slot.clear();
                if self.page == Page::Code && i == 2 {
                    self.send("preview-files", V::Null)
                }
            }
            Action::File(i) => {
                self.content_start = Instant::now();
                self.file = i;
                if let Some(file) = self
                    .files
                    .get(i)
                    .filter(|f| !f["content"].is_string() && f["placeholder"] != true)
                {
                    self.send("read-preview-file", json!({"path":file["path"]}));
                }
            }
            Action::CopyCode | Action::ProjectDir => {}
            Action::List(value) => {
                if self.list != value {
                    self.content_start = Instant::now();
                }
                self.list = value;
            }
            Action::Middleware(id) => {
                self.id = id;
                self.go(Page::Params);
                self.load_middleware();
            }
            Action::UsbStack(id, host) => {
                self.id = id;
                self.go(Page::Params);
                let target = if host {
                    "Host Class"
                } else {
                    "Class Parameters"
                };
                let idx = arr(&self.state["nativeUsb"][&self.id])
                    .iter()
                    .position(|page| page["label"] == target)
                    .unwrap_or(0);
                self.act(Action::Section(idx))
            }
            Action::Section(i) => {
                if self.current()["memory"].is_array() {
                    self.memory_view.arrival = Instant::now();
                    self.tab = 0;
                    self.tab_from = 0.;
                    self.marker_from = None;
                }
                self.section = (
                    i,
                    Self::tween(self.section.2, self.section.1, self.section.0 as f32),
                    Instant::now(),
                );
            }
            Action::Zoom(z) if self.page == Page::Clock => self.tree.zoom(z),
            Action::Zoom(z) => {
                self.zoom_from = Self::tween(self.zoom_start, self.zoom_from, self.zoom);
                self.zoom_start = Instant::now();
                self.zoom = if z == 0. {
                    1.
                } else {
                    (self.zoom + z).clamp(0.5, 2.5)
                }
            }
            Action::Edit(e) => {
                if e.path.starts_with("/patch/dma/") {
                    if let Some((base, _)) = e.path.rsplit_once('/') {
                        if let Some(slot) =
                            e.payload.pointer(base).and_then(|r| r["stream"].as_str())
                        {
                            self.dma_slot = slot.to_owned();
                        }
                    }
                }
                self.cursor = Default::default();
                if e.inline_field() {
                    self.cursor.select(Target::Field, 0, e.input.len());
                }
                self.dropdown.position(None);
                self.preview = e
                    .values
                    .iter()
                    .position(|v| show(v) == e.input)
                    .unwrap_or(0);
                self.menu_scroll = ScrollHandle::new();
                self.menu_scroll.scroll_to_item(self.preview);
                self.edit_start = Instant::now();
                self.edit = Some(e)
            }
            Action::Cancel => self.edit = None,
            Action::Commit => {
                if let Some(e) = self.edit.clone() {
                    // RCC's original blur handler deliberately emits no patch for an unchanged number.
                    if e.op == "system-change"
                        && e.values.is_empty()
                        && e.payload["value"]
                            .as_f64()
                            .is_some_and(|old| e.input.trim().parse::<f64>().ok() == Some(old))
                    {
                        self.edit = None;
                        return;
                    }
                    if !e.values.is_empty() {
                        sounds::play(sounds::Cue::Option);
                        self.act(Action::Choose(self.preview));
                        return;
                    }
                    let val = if e.is_num {
                        match e.input.parse::<u64>() {
                            Ok(v) if e.bounds.is_none_or(|(a, b)| (a..=b).contains(&v)) => json!(v),
                            Ok(_) => return,
                            Err(_) => {
                                self.status = "请输入非负整数".into();
                                return;
                            }
                        }
                    } else {
                        json!(e.input)
                    };
                    self.apply(e, val)
                }
            }
        }
    }
    fn apply(&mut self, mut e: Edit, val: V) {
        if e.op == "constant-draft" {
            self.constant_draft[e.path.as_str()] = val;
            self.edit = None;
            return;
        }
        if e.op == "update-project" && e.path == "/toolchain" {
            self.edit = None;
            self.send(
                "update-project",
                json!({"toolchain":if val=="MDK-ARM"{"mdk"}else{"cmake-gcc"}}),
            );
            return;
        }
        if e.op == "pin-exti" {
            e.payload["mode"] = json!(match txt(&val) {
                "中断" => "interrupt",
                "事件" => "event",
                _ => "disable",
            });
            self.edit = None;
            self.send("set-exti-line", e.payload);
            return;
        }
        if e.op == "memory-group" {
            self.memory_view.group = memory::GROUPS.iter().position(|v| val == *v).unwrap_or(0);
            self.edit = None;
            return;
        }
        if e.op == "memory-attr" {
            let key = txt(&e.payload["key"]);
            let f1 = self.state["project"]["family"] == "STM32F1";
            if let Some((raw, _)) = memory::options(key, f1)
                .iter()
                .find(|(_, name)| val == *name)
            {
                let patch = match key {
                    "output" => json!({"otype":raw}),
                    "exti" => {
                        let (mode, edge) = raw.split_once(':').unwrap();
                        json!({"extiMode":mode,"extiEdge":edge})
                    }
                    _ => json!({(key):raw}),
                };
                self.send(
                    "set-pin-attrs",
                    json!({"pin":e.payload["pin"],"patch":patch}),
                );
            }
            self.edit = None;
            return;
        }
        if e.op == "vector-filter" {
            self.irq_view.filter = show(&val);
            self.edit = None;
            return;
        }
        if e.op == "picker-package" {
            self.picker.package = if val == "所有封装" {
                String::new()
            } else {
                show(&val)
            };
            self.edit = None;
            return;
        }
        if e.op == "pack-filter" {
            self.library.filter = show(&val);
            self.edit = None;
            return;
        }
        if let Some(dest) = e.payload.pointer_mut(&e.path) {
            *dest = val;
            self.edit = None;
            if e.op == "system-change" {
                self.system_request(e.payload)
            } else {
                self.send(e.op, e.payload)
            }
        } else {
            self.status = "字段不存在".into()
        }
    }
    fn key(&mut self, e: &KeyDownEvent, w: &mut Window, cx: &mut Cx) {
        let k = &e.keystroke;
        if self.updates.open && self.error.is_none() {
            if k.key == "escape" {
                self.updates.close();
                cx.notify()
            }
            return;
        }
        if self.page == Page::Devices && self.edit.is_none() && self.error.is_none() {
            match k.key.as_str() {
                "escape" => {
                    self.act(Action::ClosePicker);
                    cx.notify();
                    return;
                }
                "enter" => {
                    self.confirm_picker();
                    cx.notify();
                    return;
                }
                _ => {}
            }
        }
        if self.input_keys(k, w, cx) {
            return;
        }
        if self.page == Page::Chip
            && self.edit.is_none()
            && !self.library.open
            && self.error.is_none()
            && !self.updates.open
            && self.debug_confirm.is_none()
        {
            if k.modifiers.control && k.key == "f" {
                self.pin_focus = true;
                self.cursor = Default::default();
                cx.notify();
                return;
            }
            if self.pin_focus && k.key == "escape" {
                self.pin_focus = false;
                self.pin_query.clear();
                cx.notify();
                return;
            }
            if self.pin_focus && matches!(k.key.as_str(), "up" | "down") {
                let last = self.match_pins().len().saturating_sub(1);
                self.pin_index = if k.key == "up" {
                    self.pin_index.saturating_sub(1)
                } else {
                    (self.pin_index + 1).min(last)
                };
                self.pin_scroll.scroll_to_item(self.pin_index);
                cx.notify();
                return;
            }
            if self.pin_focus && k.key == "enter" {
                if let Some((name, _)) = self.match_pins().into_iter().nth(self.pin_index) {
                    self.act(Action::Pin(name));
                }
                cx.notify();
                return;
            }
        }
        if self.debug_confirm.is_some() {
            if matches!(k.key.as_str(), "enter" | "escape") {
                self.act(Action::ConfirmDebug(k.key == "enter"));
                cx.notify();
            }
            return;
        }
        if !self.library.open && self.page == Page::Home && k.modifiers.control && k.key == "k" {
            self.act(Action::Go(Page::Devices));
            cx.notify();
            return;
        }
        if self.error.is_some() {
            if matches!(k.key.as_str(), "escape" | "enter") {
                self.error = None;
                self.updates.close();
                cx.notify();
            }
            return;
        }
        if self.library.open
            && self.edit.is_none()
            && (self.busy.is_some() || self.library.confirm.is_some() || k.key == "escape")
        {
            if self.busy.is_none() && k.key == "escape" {
                if self.library.confirm.take().is_none() {
                    self.library.close();
                }
                cx.notify();
            }
            return;
        }
        let nvic = self.page == Page::Params
            && self.id == "NVIC"
            && self.edit.is_none()
            && !self.library.open;
        if nvic && k.modifiers.control && k.key == "f" {
            self.irq_view.focus = true;
            cx.notify();
            return;
        }
        if k.key == "escape" {
            if !self.memory_view.pin.is_empty() && self.edit.is_none() {
                self.memory_view.select(String::new());
            } else if nvic && self.irq_view.focus {
                self.irq_view.focus = false;
                self.irq_view.search.clear()
            } else if self.edit.is_some() {
                self.edit = None
            } else if self.page == Page::Params {
                self.go(Page::Chip)
            } else if !self.query.is_empty() {
                self.query.clear()
            } else {
                self.go(Page::Home)
            }
        } else if matches!(k.key.as_str(), "up" | "down")
            && self.edit.as_ref().is_some_and(|e| !e.values.is_empty())
        {
            let n = self.edit.as_ref().unwrap().values.len();
            self.preview = if k.key == "up" {
                (self.preview + n - 1) % n
            } else {
                (self.preview + 1) % n
            };
            self.menu_scroll.scroll_to_item(self.preview);
        } else if k.key == "enter" && self.edit.is_some() {
            self.act(Action::Commit)
        }
        cx.notify()
    }
    fn group_state(&self, name: &str) -> (bool, f32) {
        if !self.query.is_empty()
            && !name.starts_with("spl:")
            && !name.starts_with("timer:")
            && !name.starts_with("rcc:")
            && !name.starts_with("gpio:")
        {
            return (true, 1.);
        }
        if let Some(&(open, start, from)) = self.expanded.get(name) {
            let seconds = start.elapsed().as_secs_f32();
            // Timer details animate the clipping height separately from the body fade.
            let t = match (name.starts_with("spl:"), open) {
                _ if name.starts_with("timer:") => art::ease(seconds / 0.22, 0.25, 0.1, 0.25, 1.),
                (true, true) => art::ease(seconds / 0.21, 0., 0., 0.58, 1.),
                (true, false) => art::ease(seconds / 0.22, 0.25, 0.1, 0.25, 1.),
                _ => art::ease(seconds / 0.23, 0.25, 0.1, 0.25, 1.),
            };
            let to = if open { 1. } else { 0. };
            (open, from + (to - from) * t)
        } else if name.starts_with("rcc:")
            || name.starts_with("gpio:")
            || matches!(name, "内核与系统" | "通信接口")
            || (name.starts_with("timer:")
                && (name.ends_with(":base") || name.ends_with(":channels")))
        {
            (true, 1.)
        } else {
            (false, 0.)
        }
    }
    fn hover_progress(&self, key: &str) -> f32 {
        self.hover
            .get(key)
            .map(|(inside, t, from)| {
                let dt = (t.elapsed().as_secs_f32() / 0.18).min(1.);
                let goal = if *inside { 1. } else { 0. };
                goal + (from - goal) * (1. - dt).powi(3)
            })
            .unwrap_or(0.)
    }
    fn button(
        &self,
        key: impl Into<String>,
        label: impl Into<SharedString>,
        selected: bool,
        a: Action,
        cx: &mut Cx,
    ) -> Stateful<Div> {
        let key = key.into();
        #[cfg(feature = "ui-audit")]
        if self.page == Page::Params
            && self.edit.is_none()
            && let Some(audit) = &self.audit
        {
            audit.observe(&a);
        }
        let tip = match key.as_str() {
            "updates" => Some("检查更新".to_owned()),
            "update-available" => Some(self.updates.tip()),
            "packs" | "home-packs" => Some("固件包管理器".into()),
            "home" => Some("返回主页".into()),
            _ => None,
        };
        let sound = sounds::button(&key, &a);
        // The moving tab marker already paints the selection under the button.
        let marker_selected = selected
            && (matches!(&a, Action::ParameterTab(..))
                || key.starts_with("dma-tab-")
                || key.starts_with("nvic-tab-"));
        let progress = self.hover_progress(&key);
        let press_key = key.clone();
        let press = self
            .pressed
            .as_ref()
            .filter(|(k, _)| k == &key)
            .map_or(0., |(_, t)| art::press(t.elapsed().as_secs_f32()));
        let primary = key.starts_with("primary:");
        let glyph = match key.as_str() {
            "package-view" | "pinout" | "nav0" | "resume" => Some("cpu"),
            "nav1" => Some("clock"),
            "nav2" => Some("code"),
            "home" => Some("home"),
            "updates" => Some("refresh"),
            "close-picker" => Some("x"),
            "update-available" => Some("download"),
            "packs" | "home-packs" => Some("box"),
            "primary:choose" => Some("plus"),
            "primary:configure" => Some("sliders"),
            "search" | "query" => Some("search"),
            "project-tab0" => Some("sliders"),
            "project-tab1" => Some("code"),
            "project-tab2" => Some("folder"),
            "copy-source" => Some("copy"),
            "undo" => Some("undo"),
            "list" => Some("list"),
            "minus" => Some("minus"),
            "plus" => Some("plus"),
            id if id.starts_with("forget") => Some("trash"),
            id if id.starts_with("recent") => Some("folder"),
            _ => None,
        };
        let size = if matches!(key.as_str(), "home-packs" | "updates" | "home" | "packs") {
            20.
        } else {
            17.
        };
        let enlarge = if key == "primary:configure" {
            progress * 3.8
        } else {
            0.
        };
        let lift = if key == "update-available" {
            progress
        } else if key == "primary:choose" || key.starts_with("common") {
            2. * progress
        } else {
            0.
        };
        row()
            .id(SharedString::from(key.clone()))
            .relative()
            .top(px(1.5 * press - lift))
            .mx(px(-enlarge))
            .flex_shrink_0()
            .justify_center()
            .px_3()
            .h(px(34.))
            .rounded_md()
            .cursor_pointer()
            .bg(rgb(if selected { TINT } else { WHITE }))
            .text_color(rgb(if selected { BLUE } else { INK }))
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .rounded_md()
                    .bg(rgba(0x356bff19))
                    .opacity(if primary || marker_selected || key.starts_with("timer:") {
                        0.
                    } else {
                        progress
                    }),
            )
            .child(
                div()
                    .absolute()
                    .inset_0()
                    .rounded_md()
                    .bg(rgba(0x11368130))
                    .opacity(press),
            )
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |this, _, _, cx| {
                    if this.busy.is_none() {
                        this.pressed = Some((press_key.clone(), Instant::now()));
                        cx.notify()
                    }
                }),
            )
            .on_hover(cx.listener(move |this, inside: &bool, _, cx| {
                let from = this.hover_progress(&key);
                this.hover
                    .insert(key.clone(), (*inside, Instant::now(), from));
                cx.notify()
            }))
            .on_click(cx.listener(move |this, _, _, cx| {
                if this.busy.is_none() {
                    sounds::play(sound);
                }
                if matches!(a, Action::CopyUpdate) {
                    cx.write_to_clipboard(ClipboardItem::new_string(this.updates.error.clone()));
                    this.updates.copied = true;
                } else if matches!(a, Action::ProjectDir) {
                    if this.busy.is_none() {
                        this.pick_project_dir(cx)
                    }
                } else if matches!(a, Action::CopyCode) {
                    if let Some(s) = this
                        .files
                        .get(this.file)
                        .and_then(|f| f["content"].as_str())
                    {
                        cx.write_to_clipboard(ClipboardItem::new_string(s.to_owned()));
                        this.status = "代码已复制".into();
                    }
                } else if let Action::Library(event) = &a {
                    this.library_event(event.clone(), cx)
                } else {
                    this.act(a.clone())
                }
                cx.notify()
            }))
            .children(
                glyph.map(|name| {
                    icon(name, size).text_color(rgb(if primary { WHITE } else { BLUE }))
                }),
            )
            .child(label.into())
            .when_some(tip, |b, text| {
                b.tooltip(move |_, cx| cx.new(|_| controls::ToolbarTip(text.clone())).into())
            })
    }
    fn primary(
        &self,
        key: &str,
        label: impl Into<SharedString>,
        a: Action,
        cx: &mut Cx,
    ) -> Stateful<Div> {
        self.button(format!("primary:{key}"), label, false, a, cx)
            .bg(linear_gradient(
                135.,
                linear_color_stop(rgb(0x3068ff), 0.),
                linear_color_stop(rgb(0x1b50ec), 1.),
            ))
            .text_color(rgb(WHITE))
            .shadow_sm()
            .font_weight(FontWeight::SEMIBOLD)
    }
}
impl Render for HiCode {
    fn render(&mut self, w: &mut Window, cx: &mut Cx) -> impl IntoElement {
        self.poll(w, cx);
        #[cfg(feature = "ui-audit")]
        if let Some(mut audit) = self.audit.take() {
            audit.step(self, w, cx);
            self.audit = Some(audit);
        }
        if self.updates.poll(w) {
            cx.quit();
        }
        self.drawing.load(w, cx);
        self.tree.wires.load(w, cx);
        let active = !matches!(self.page, Page::Home | Page::Devices);
        let vw = f32::from(w.viewport_size().width);
        let nav_width = ((vw - 480.) / 3.).clamp(98., 125.);
        let mut header = row()
            .h(px(65.))
            .pl(px(20.))
            .gap_0()
            .flex_shrink_0()
            .bg(rgb(WHITE))
            .border_b_1()
            .border_color(rgb(LINE))
            .child(
                div()
                    .bg(rgb(0x255df4))
                    .size(px(33.))
                    .rounded(px(9.))
                    .child(icon("logo", 33.).text_color(rgb(WHITE))),
            )
            .child(
                title("HiCode")
                    .ml(px(9.))
                    .mr_3()
                    .text_size(px(21.))
                    .font_weight(FontWeight::BOLD),
            );
        if active {
            // Balance the wider window controls without overlapping them on narrow windows.
            let spacer = (vw - 900.).clamp(0., if self.updates.available() { 134. } else { 98. });
            header = header
                .child(
                    div()
                        .w(px(spacer))
                        .h_full()
                        .window_control_area(WindowControlArea::Drag),
                )
                .child(gap().h_full().window_control_area(WindowControlArea::Drag));
        }
        if active {
            let mut nav = div().relative().flex().h_full().items_center();
            for (i, p) in [Page::Chip, Page::Clock, Page::Code]
                .into_iter()
                .enumerate()
            {
                nav = nav.child(
                    self.button(
                        format!("nav{i}"),
                        ["芯片配置", "时钟配置", "代码生成"][i],
                        false,
                        Action::Go(p),
                        cx,
                    )
                    .w(px(nav_width))
                    .px(px(4.))
                    .text_size(px(14.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(rgb(if self.nav() == i as f32 { BLUE } else { INK })),
                )
            }
            header = header
                .child(
                    nav.child(
                        div()
                            .absolute()
                            .bottom_0()
                            .left(px(nav_width * self.offset() + 14.5))
                            .w(px(nav_width - 29.))
                            .h(px(3.))
                            .rounded_full()
                            .bg(rgb(BLUE)),
                    ),
                )
                .child(gap().h_full().window_control_area(WindowControlArea::Drag))
        } else if !self.state.is_null() {
            header = header.child(self.button(
                "resume",
                "返回当前工程",
                true,
                Action::Go(Page::Chip),
                cx,
            ))
        }
        if active {
            header = header.child(
                self.button("home", "", false, Action::Go(Page::Home), cx)
                    .text_color(rgb(BLUE)),
            )
        }
        if !active {
            header = header.child(gap().h_full().window_control_area(WindowControlArea::Drag))
        }
        header = header
            .child(
                self.button(
                    "packs",
                    "",
                    false,
                    Action::Library(packages::Event::Open),
                    cx,
                )
                .gap_0()
                .px_0()
                .w(px(40.)),
            )
            .when(self.updates.available(), |bar| {
                bar.child(
                    self.button("update-available", "", true, Action::Update("open"), cx)
                        .mx_1()
                        .gap_0()
                        .px_0()
                        .size(px(28.))
                        .border_1()
                        .border_color(rgb(BLUE))
                        .rounded_full(),
                )
            })
            .child(
                self.button("updates", "", false, Action::Update("open"), cx)
                    .gap_0()
                    .px_0()
                    .w(px(40.)),
            )
            .child(div().w(px(1.)).h(px(18.)).mx_2().bg(rgb(LINE)));
        for (id, label, area) in [
            ("min", "−", WindowControlArea::Min),
            (
                "max",
                if w.is_maximized() { "❐" } else { "□" },
                WindowControlArea::Max,
            ),
            ("close", "×", WindowControlArea::Close),
        ] {
            header = header.child(
                div()
                    .id(id)
                    .flex()
                    .items_center()
                    .justify_center()
                    .w(px(40.))
                    .h(px(36.))
                    .text_color(rgb(BLUE))
                    .window_control_area(area)
                    .hover(move |d| {
                        if id == "close" {
                            d.bg(rgb(0xdf3346)).text_color(rgb(WHITE))
                        } else {
                            d.bg(rgb(TINT))
                        }
                    })
                    .on_click(move |_, window, _| {
                        sounds::play(sounds::Cue::Press);
                        match id {
                            "min" => window.minimize_window(),
                            "max" => window.zoom_window(),
                            _ => window.remove_window(),
                        }
                    })
                    .child(label),
            )
        }
        let body = match self.page {
            Page::Home | Page::Devices => self.home(w, cx),

            Page::Chip | Page::Params => self.chip(w, cx),
            Page::Clock => self.clock_tree(w, cx),
            Page::Code => self.code(cx),
        };
        let mut root = div()
            .relative()
            .size_full()
            .flex()
            .flex_col()
            .track_focus(&self.focus)
            .on_key_down(cx.listener(Self::key))
            .bg(rgb(BG))
            .text_color(rgb(INK))
            .font_family("Microsoft YaHei UI")
            .text_size(px(13.))
            .child(header)
            .child(body)
            .child(
                row()
                    .bg(rgb(WHITE))
                    .px_4()
                    .h(px(
                        if matches!(self.page, Page::Home | Page::Devices) && self.busy.is_none() {
                            0.
                        } else {
                            34.
                        },
                    ))
                    .overflow_hidden()
                    .flex_shrink_0()
                    .border_t_1()
                    .border_color(rgb(LINE))
                    .child(
                        note(if self.busy.is_some() {
                            "正在处理…".into()
                        } else {
                            if self.status == "工程已保存" {
                                "✓   配置有效".into()
                            } else {
                                self.status.clone()
                            }
                        })
                        .truncate(),
                    )
                    .child(note(format!(
                        "   │   {}    │    {}    │    HCLK {} MHz",
                        txt(&self.state["project"]["packageName"]),
                        arr(&self.info["devices"])
                            .iter()
                            .find(|d| d["name"] == self.state["project"]["deviceName"])
                            .map(|d| txt(&d["core"]).replace("cortex-m", "Cortex-M"))
                            .unwrap_or_else(|| "STM32".into()),
                        self.state["clock"]["hclk"].as_f64().unwrap_or_default() / 1e6
                    )))
                    .child(gap())
                    .child({
                        let pads = arr(&self.state["pins"]);
                        let count = pads.iter().filter(|p| p["signal"].is_string()).count();
                        row()
                            .child(note(format!("已分配   {count} / {}", pads.len())))
                            .child(
                                div()
                                    .rounded_full()
                                    .overflow_hidden()
                                    .w(px(80.))
                                    .h(px(5.))
                                    .bg(rgb(LINE))
                                    .child(
                                        div()
                                            .h_full()
                                            .w(relative(count as f32 / pads.len().max(1) as f32))
                                            .bg(rgb(BLUE)),
                                    ),
                            )
                    })
                    .child(note("   │   STM32 SPL")),
            );
        if self.page == Page::Devices {
            root = root.child(self.devices(w, cx))
        }
        if let Some((_, start)) = &self.debug_confirm {
            root = root.child(self.debug_dialog(*start, cx));
        }
        if !self.memory_view.pin.is_empty() {
            if let Some(dialog) = self.memory_dialog(cx) {
                root = root.child(dialog);
            }
        }
        if self.library.open {
            root = root.child(self.packages(w, cx))
        }
        if let Some(e) = &self.edit {
            root = root.child(self.dialog(e, w, cx))
        }
        if self.updates.open {
            root = root.child(self.update_dialog(cx));
        }
        if let Some(message) = self.error.as_ref() {
            root = root.child(
                div()
                    .absolute()
                    .inset_0()
                    .occlude()
                    .bg(rgba(0x10213d66))
                    .flex()
                    .items_center()
                    .justify_center()
                    .child(
                        card()
                            .w(px(490.))
                            .gap_4()
                            .child(title("操作未完成"))
                            .child(
                                col()
                                    .id("error-details")
                                    .max_h(px(260.))
                                    .overflow_y_scroll()
                                    .child(message.clone()),
                            )
                            .child(row().child(gap()).child(self.primary(
                                "close-error",
                                "知道了",
                                Action::Dismiss,
                                cx,
                            ))),
                    ),
            )
        }
        root
    }
}
fn main() {
    if std::env::args().nth(1).as_deref() == Some("--apply-native") {
        if let Err(e) = install::apply() {
            eprintln!("{e:#}");
            std::process::exit(1)
        }
        return;
    }
    install::cleanup();
    if std::env::args().nth(1).as_deref() == Some("--check-runtime") {
        if let Err(e) = updates::check_runtime() {
            eprintln!("{e:#}");
            std::process::exit(1)
        }
        return;
    }
    std::panic::set_hook(Box::new(|err| {
        let _ = std::fs::write(
            engine::root().join("native/target/panic.log"),
            format!("{err}\n{}", std::backtrace::Backtrace::force_capture()),
        );
    }));
    gpui_platform::application()
        .with_assets(art::Assets)
        .run(|cx| {
            cx.on_window_closed(|cx, _| {
                if cx.windows().is_empty() {
                    cx.quit()
                }
            })
            .detach();
            let work = cx
                .primary_display()
                .map(|d| d.visible_bounds().size)
                .unwrap_or(size(px(1500.), px(940.)));
            let bounds = Bounds::centered(
                None,
                size(work.width.min(px(1500.)), work.height.min(px(940.))),
                cx,
            );
            #[cfg(feature = "ui-audit")]
            let bounds = if std::env::args().any(|s| s == "--narrow") {
                Bounds::centered(None, size(px(980.), px(640.)), cx)
            } else {
                bounds
            };
            let options = WindowOptions {
                window_bounds: Some(WindowBounds::Windowed(bounds)),
                window_min_size: Some(size(px(800.), px(480.))),
                titlebar: Some(TitlebarOptions {
                    title: Some("HiCode 2.0 · GPUI".into()),
                    appears_transparent: true,
                    ..Default::default()
                }),
                ..Default::default()
            };
            cx.open_window(options, |w, cx| cx.new(|cx| HiCode::new(w, cx)))
                .detach_and_log_err(cx);
            cx.activate(true);
        });
}
