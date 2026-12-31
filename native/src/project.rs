use super::*;
use std::collections::BTreeMap;

#[derive(Default)]
struct Directory {
    dirs: BTreeMap<String, Directory>,
    files: BTreeMap<String, usize>,
}
enum ProjectRow {
    Folder(String, String, bool, f32),
    File(String, usize, f32),
}
impl Directory {
    fn folders(&self, parent: &str, keys: &mut Vec<String>) {
        for (name, sub) in &self.dirs {
            let key = format!("{parent}{name}/");
            sub.folders(&key, keys);
            keys.push(key);
        }
    }
    fn add(&mut self, path: &str, index: usize) {
        if let Some((head, tail)) = path.split_once('/') {
            self.dirs.entry(head.into()).or_default().add(tail, index);
        } else if !path.is_empty() {
            self.files.insert(path.into(), index);
        }
    }
}

// Mirror the project manager's virtual SDK tree without creating or reading files.
pub fn complete_preview(files: &mut Vec<V>, project: &V) {
    let (family, core) = match txt(&project["family"]) {
        "STM32F0" => ("STM32F0xx", "cm0"),
        "STM32F1" => ("STM32F10x", "cm3"),
        "STM32F4" => ("STM32F4xx", "cm4"),
        _ => return,
    };
    let stem = family.to_ascii_lowercase();
    let mut add = |path: String| {
        if !files.iter().any(|f| f["path"] == path) {
            files.push(json!({"path":path,"placeholder":true}));
        }
    };
    add(format!("Drivers/CMSIS/Include/core_{core}.h"));
    for header in [format!("{stem}.h"), format!("system_{stem}.h")] {
        add(format!("Drivers/CMSIS/Device/ST/{family}/Include/{header}"));
    }
    for part in ["gpio", "rcc"] {
        add(format!(
            "Drivers/{family}_StdPeriph_Driver/inc/{stem}_{part}.h"
        ));
        add(format!(
            "Drivers/{family}_StdPeriph_Driver/src/{stem}_{part}.c"
        ));
    }
    let misc = if family == "STM32F0xx" {
        "stm32f0xx_misc.c"
    } else {
        "misc.c"
    };
    add(format!("Drivers/{family}_StdPeriph_Driver/src/{misc}"));
    if project["toolchain"] == "mdk" {
        add("MDK-ARM/Project.uvprojx".into());
        add("MDK-ARM/Project.uvoptx".into());
    } else {
        add("cmake/arm-none-eabi.cmake".into());
        add("CMakeLists.txt".into());
    }
}
fn badge(path: &str) -> (&'static str, u32) {
    if path.starts_with("Drivers/") || path.starts_with("startup_") {
        ("SDK", 0x7d58c6)
    } else if matches!(path, "Core/Inc/main.h" | "Core/Src/main.c") {
        ("USER", BLUE)
    } else if path.starts_with("cmake/")
        || path.starts_with("MDK-ARM/")
        || path.ends_with(".ld")
        || path == "CMakeLists.txt"
    {
        ("CFG", 0xb36a23)
    } else {
        ("GEN", 0x08875e)
    }
}
fn highlight(s: &str) -> StyledText {
    let mut spans = vec![];
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let start = i;
        let b = bytes[i];
        i += 1;
        let color = match b {
            b'/' if bytes.get(i) == Some(&b'/') => {
                while i < bytes.len() && bytes[i] != b'\n' {
                    i += 1
                }
                0x208468
            }
            b'/' if bytes.get(i) == Some(&b'*') => {
                i += 1;
                while i < bytes.len() && !bytes[i..].starts_with(b"*/") {
                    i += 1
                }
                i = (i + 2).min(bytes.len());
                0x208468
            }
            b'"' | b'\'' => {
                while i < bytes.len() {
                    let c = bytes[i];
                    i += 1;
                    if c == b'\\' && i < bytes.len() {
                        i += 1
                    } else if c == b || c == b'\n' {
                        break;
                    }
                }
                0xa04b14
            }
            b'#' | b'_' | b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' => {
                while i < bytes.len() && (bytes[i].is_ascii_alphanumeric() || bytes[i] == b'_') {
                    i += 1
                }
                if b == b'#' {
                    0x8b45bc
                } else if b.is_ascii_digit() {
                    0xab501e
                } else if matches!(
                    &s[start..i],
                    "void"
                        | "int"
                        | "return"
                        | "static"
                        | "while"
                        | "for"
                        | "if"
                        | "else"
                        | "break"
                        | "const"
                        | "typedef"
                        | "enum"
                        | "uint8_t"
                        | "uint16_t"
                        | "uint32_t"
                        | "struct"
                        | "volatile"
                        | "switch"
                        | "case"
                ) {
                    BLUE
                } else if bytes.get(i) == Some(&b'(') {
                    0x046b98
                } else {
                    continue;
                }
            }
            _ => continue,
        };
        spans.push((
            start..i,
            HighlightStyle {
                color: Some(rgb(color).into()),
                ..Default::default()
            },
        ));
    }
    StyledText::new(s.to_owned()).with_highlights(spans)
}
impl HiCode {
    pub fn pick_project_dir(&mut self, cx: &mut Cx) {
        let project = self.state["project"]["path"].clone();
        let paths = cx.prompt_for_paths(PathPromptOptions {
            files: false,
            directories: true,
            multiple: false,
            prompt: Some("选择工程目录".into()),
        });
        cx.spawn(async move |this, cx| {
            let picked = paths.await;
            let _ = this.update(cx, |this, cx| {
                if project != this.state["project"]["path"] {
                    return;
                }
                match picked {
                    Ok(Ok(Some(paths))) => {
                        if let Some(dir) = paths.first() {
                            this.send("update-project", json!({"projectDir":dir}));
                        }
                    }
                    Ok(Err(e)) => this.error = Some(e.to_string()),
                    _ => {}
                }
                cx.notify()
            });
        })
        .detach();
    }
    fn file_rows(&self, dir: &Directory, parent: &str, depth: f32, rows: &mut Vec<ProjectRow>) {
        let mut dirs = dir.dirs.iter().collect::<Vec<_>>();
        dirs.sort_by_key(|(name, _)| match name.as_str() {
            "Core" => 0,
            "Drivers" => 1,
            "Middlewares" => 2,
            "cmake" => 3,
            "build" => 5,
            _ => 4,
        });
        for (name, sub) in dirs {
            let key = format!("project:{parent}{name}/");
            let open = !self.folded.contains(&key);

            rows.push(ProjectRow::Folder(name.clone(), key, open, depth));
            if open {
                self.file_rows(sub, &format!("{parent}{name}/"), depth + 1., rows)
            }
        }
        for (name, i) in &dir.files {
            rows.push(ProjectRow::File(name.clone(), *i, depth));
        }
    }
    fn project_row(&self, entry: &ProjectRow, cx: &mut Cx) -> Stateful<Div> {
        match entry {
            ProjectRow::Folder(name, key, open, depth) => {
                let open = *open;
                self.button(
                    key.clone(),
                    format!("{}   {name}", if open { "⌄" } else { "›" }),
                    false,
                    Action::Fold(key.clone()),
                    cx,
                )
                .justify_start()
                .h(px(23.))
                .text_size(px(12.))
                .bg(transparent_black())
                .pl(px(8. + depth * 14.))
                .text_color(rgb(BLUE))
                .truncate()
            }
            ProjectRow::File(name, i, depth) => {
                let (kind, color) = badge(txt(&self.files[*i]["path"]));
                self.button(
                    format!("file{i}"),
                    "",
                    *i == self.file,
                    Action::File(*i),
                    cx,
                )
                .justify_start()
                .h(px(23.))
                .text_size(px(12.))
                .when(*i != self.file, |s| s.bg(transparent_black()))
                .pl(px(25. + depth * 14.))
                .child(div().min_w_0().truncate().child(name.clone()))
                .child(
                    note(kind)
                        .text_size(px(9.))
                        .text_color(rgb(color))
                        .bg(rgb(art::mix(WHITE, color, 0.09)))
                        .px_1()
                        .rounded_sm()
                        .flex_shrink_0(),
                )
                .overflow_hidden()
            }
        }
    }
    fn source_view(&self, cx: &mut Cx) -> Div {
        let mut dir = Directory::default();
        for (i, f) in self.files.iter().enumerate() {
            let path = txt(&f["path"]);
            if path.starts_with("startup_") && path.ends_with(".s") {
                dir.add(&format!("Core/Startup/{path}"), i)
            } else {
                dir.add(path, i)
            }
        }
        let current = self.state["project"]["structure"] == "current";
        dir.dirs.entry("build".into()).or_default();
        if current {
            dir.add("BSP/Board/", 0);
            for name in ["App", "BSP", "Interfaces", "Components", "Middlewares"] {
                dir.dirs.entry(name.into()).or_default();
            }
        }
        let mut keys = vec![];
        dir.folders("project:", &mut keys);
        let mut buttons = row();
        for (id, label, hint) in [
            (
                "legacy",
                "结构 1 · 旧版",
                "Middlewares 仅在启用时生成，不使用 User 目录",
            ),
            (
                "current",
                "结构 2 · 当前",
                "App / BSP / Middlewares 始终生成，可为空目录",
            ),
        ] {
            let on = (id == "current") == current;
            buttons = buttons.child(
                self.button(
                    id,
                    "",
                    on,
                    Action::Request("update-project", json!({"structure":id})),
                    cx,
                )
                .flex_1()
                .h(px(48.))
                .justify_start()
                .bg(rgb(if on { TINT } else { BG }))
                .border_1()
                .border_color(rgb(if on { BLUE } else { LINE }))
                .child(
                    div()
                        .size(px(12.))
                        .rounded_full()
                        .border(px(if on { 4. } else { 1. }))
                        .border_color(rgb(if on { BLUE } else { LINE })),
                )
                .child(
                    col()
                        .gap_0()
                        .child(label)
                        .child(note(hint).text_size(px(10.))),
                ),
            );
        }
        let tools = row()
            .child(
                note(format!(
                    "{}  ·  结构 {}",
                    if self.state["project"]["toolchain"] == "mdk" {
                        "MDK-ARM"
                    } else {
                        "CMake + GCC"
                    },
                    if current { 2 } else { 1 }
                ))
                .p_2()
                .bg(rgb(BG))
                .rounded_md(),
            )
            .child(gap())
            .child(
                self.button(
                    "expand-project",
                    "全部展开",
                    false,
                    Action::ProjectFolders(vec![]),
                    cx,
                )
                .border_1()
                .border_color(rgb(LINE)),
            )
            .child(
                self.button(
                    "fold-project",
                    "全部折叠",
                    false,
                    Action::ProjectFolders(keys),
                    cx,
                )
                .border_1()
                .border_color(rgb(LINE)),
            )
            .child(
                self.button(
                    "refresh-preview",
                    "刷新",
                    false,
                    Action::Request("preview-files", V::Null),
                    cx,
                )
                .border_1()
                .border_color(rgb(LINE)),
            );
        let mut panel = card()
            .flex_1()
            .min_h_0()
            .p(px(18.))
            .shadow_md()
            .gap_3()
            .child(title("工程结构与代码").text_size(px(15.)))
            .child(note(
                "选择结构 1 或结构 2，预览目录与构建系统接入方式。此页面只读，不会写入文件。",
            ))
            .child(buttons)
            .child(tools);
        let Some(f) = self.files.get(self.file) else {
            return panel.child(note(if self.busy.is_some() {
                "正在生成预览…"
            } else {
                "暂无预览文件"
            }));
        };
        let code = if f["placeholder"] == true {
            "该文件属于 SDK 或尚未生成，生成代码后可查看。"
        } else {
            txt(&f["content"])
        };
        let heading = row()
            .pb_2()
            .border_b_1()
            .border_color(rgb(LINE))
            .child(icon("code", 16.))
            .child(
                div()
                    .flex_1()
                    .truncate()
                    .font_family("Consolas")
                    .child(show(&f["path"])),
            )
            .when(f["content"].is_string(), |s| {
                s.child(
                    self.button("copy-source", "复制代码", false, Action::CopyCode, cx)
                        .bg(rgb(TINT)),
                )
            });
        let mut entries = Vec::new();
        self.file_rows(&dir, "", 0., &mut entries);
        let tree = div()
            .flex_1()
            .h_full()
            .min_h_0()
            .max_w(px(300.))
            .bg(rgb(BG))
            .rounded_lg()
            .p_2()
            .pr_2()
            .border_r_1()
            .border_color(rgb(LINE))
            .child(
                uniform_list(
                    "project-files",
                    entries.len(),
                    cx.processor(move |this, range: std::ops::Range<usize>, _w, cx| {
                        range
                            .map(|i| this.project_row(&entries[i], cx))
                            .collect::<Vec<_>>()
                    }),
                )
                .size_full(),
            );
        let fade = art::ease(
            (self.content_start.elapsed().as_secs_f32() / 0.2).min(1.),
            0.,
            0.,
            0.58,
            1.,
        );
        let body = div()
            .id(SharedString::from(format!("code-{}", self.file)))
            .opacity(fade)
            .flex_1()
            .min_h_0()
            .overflow_scroll()
            .flex()
            .gap_4()
            .p_2()
            .font_family("Consolas")
            .line_height(px(22.))
            .child(
                div().flex_shrink_0().text_color(rgb(0x92a5bf)).child(
                    (1..=code.lines().count())
                        .map(|n| n.to_string())
                        .collect::<Vec<_>>()
                        .join("\n"),
                ),
            )
            .child(
                div()
                    .flex_shrink_0()
                    .font_family("Consolas")
                    .whitespace_nowrap()
                    .line_height(px(22.))
                    .child(highlight(code)),
            );
        panel = panel.child(
            div().flex().gap_3().flex_1().min_h_0().child(tree).child(
                col()
                    .flex_1()
                    .min_w_0()
                    .bg(rgb(0xf8fafe))
                    .rounded_lg()
                    .border_1()
                    .border_color(rgb(LINE))
                    .pt_2()
                    .px_2()
                    .child(heading)
                    .child(body),
            ),
        );
        panel.child(note("结构 1 仅在启用 FreeRTOS 或 LVGL 时生成 Middlewares。结构 2 始终生成 App、BSP 和 Middlewares。"))
    }
    pub fn code(&self, cx: &mut Cx) -> Div {
        let p = &self.state["project"];
        let mut nav = col().relative().gap_0();
        let offset = Self::tween(self.tab_start, self.tab_from, self.tab as f32);
        nav = nav.child(
            div()
                .absolute()
                .left_0()
                .right_0()
                .top(px(offset * 42.))
                .h(px(42.))
                .rounded_lg()
                .bg(rgb(TINT)),
        );
        for (i, name) in ["工程信息", "生成选项", "工程结构与代码"]
            .iter()
            .enumerate()
        {
            nav = nav.child(
                self.button(
                    format!("project-tab{i}"),
                    format!("{}     {}", i + 1, name),
                    self.tab == i,
                    Action::Tab(i),
                    cx,
                )
                .bg(transparent_black())
                .justify_start()
                .h(px(42.)),
            );
        }
        let overview = col()
            .pt_5()
            .border_t_1()
            .border_color(rgb(LINE))
            .child(title("生成概览").text_size(px(14.)))
            .child(show(&p["deviceName"]))
            .child(note(show(&p["packageName"])))
            .child(note(if p["toolchain"] == "mdk" {
                "Keil MDK"
            } else {
                "CMake + GCC"
            }))
            .child(note(format!(
                "HCLK    {} MHz",
                self.state["clock"]["hclk"].as_f64().unwrap_or_default() / 1e6
            )))
            .child(note(format!(
                "已启用外设    {}",
                arr(&self.state["peripherals"])
                    .iter()
                    .filter(|x| x["active"] == true)
                    .count()
            )))
            .child(note(format!(
                "已分配引脚    {}",
                arr(&self.state["pins"])
                    .iter()
                    .filter(|x| x["signal"].is_string())
                    .count()
            )));
        let side = col()
            .bg(rgb(WHITE))
            .w(px(196.))
            .flex_shrink_0()
            .p_3()
            .gap_4()
            .border_r_1()
            .border_color(rgb(LINE))
            .child(title("工程设置").mt_3())
            .child(nav)
            .child(overview);
        let heading = row()
            .child(
                col()
                    .gap_1()
                    .child(title("代码生成").text_size(px(18.)))
                    .child(note(format!(
                        "{}   ·   {}   ·   CMake / MDK",
                        show(&p["deviceName"]),
                        show(&p["packageName"])
                    ))),
            )
            .child(gap())
            .child(self.primary(
                "generate",
                "生成代码",
                Action::Request("generate", V::Null),
                cx,
            ));
        let mut main = col()
            .px(px(44.))
            .pt(px(21.))
            .pb(px(36.))
            .gap_3()
            .flex_1()
            .min_w_0()
            .child(heading);
        if self.tab == 2 {
            main = main.child(self.memory_view.arrive(self.source_view(cx)));
        } else {
            let mut settings = card().flex_shrink_0();
            if self.tab == 0 {
                let field = |key: &str, label: &str, cx: &mut Cx| {
                    let (value, values) = if key == "toolchain" {
                        (
                            json!(if p[key] == "mdk" {
                                "MDK-ARM"
                            } else {
                                "CMake + GCC"
                            }),
                            vec![json!("MDK-ARM"), json!("CMake + GCC")],
                        )
                    } else {
                        (p[key].clone(), vec![])
                    };
                    let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
                    let edit = Edit {
                        anchor: anchor.clone(),
                        label: label.into(),
                        input: show(&value),
                        values,
                        op: "update-project",
                        payload: json!({(key):p[key]}),
                        path: format!("/{key}"),
                        is_num: value.is_number(),
                        bounds: None,
                    };
                    col()
                        .min_w_0()
                        .gap_1()
                        .on_children_prepainted(move |bounds, _, _| {
                            anchor.set(bounds.last().copied())
                        })
                        .child(note(label.to_owned()).text_size(px(13.)))
                        .child(
                            self.button(
                                format!("project-{key}"),
                                "",
                                false,
                                Action::Edit(edit),
                                cx,
                            )
                            .w_full()
                            .justify_start()
                            .border_1()
                            .border_color(rgb(LINE))
                            .h(px(36.))
                            .when(key == "sdkPath", |s| s.bg(rgb(BG)))
                            .child(div().flex_1().truncate().child(show(&value)))
                            .when(key == "toolchain", |s| s.child(icon("down", 14.))),
                        )
                };
                let location = PathBuf::from(txt(&p["path"]));
                let on = p["generateUnderRoot"] == true;
                settings=settings.flex_grow(1.).gap(px(14.)).p(px(18.)).shadow_md()
                    .child(title("工程信息").text_size(px(15.)))
                    .child(field("name","Project Name",cx))
                    .child(col().gap_1().child(note("Project Location").text_size(px(13.)))
                        .child(row().child(row().h(px(36.)).flex_1().min_w_0().rounded_md().px_2().border_1().border_color(rgb(LINE)).child(div().truncate().child(location.parent().unwrap_or(&location).display().to_string())))
                        .child(self.button("project-path","Browse",false,Action::ProjectDir,cx).bg(rgb(BG)).border_1().border_color(rgb(LINE)))))
                    .child(row().items_end().child(field("toolchain","Toolchain / IDE",cx).flex_1())
                        .child(self.button("root-output","",false,Action::Request("update-project",json!({"generateUnderRoot":!on})),cx)
                            .child(row().size(px(14.)).rounded_sm().border_1().border_color(rgb(if on{BLUE}else{MUTED})).when(on,|s|s.bg(rgb(BLUE)).child(icon("check",12.).text_color(rgb(WHITE)))))
                            .child(note("Generate Under Root"))))
                    .child(row().relative().gap_3().border_1().border_color(rgb(LINE)).rounded_lg().mt_2().p_4()
                        .child(note("Linker Settings").absolute().top(px(-9.)).left(px(14.)).px_1().bg(rgb(WHITE)))
                        .child(field("heapSize","Minimum Heap Size",cx).flex_1())
                        .child(field("stackSize","Minimum Stack Size",cx).flex_1()))
                    .child(field("sdkPath","Standard Peripheral Library",cx))
                    .child(note("标准库由固件包提供。F0 芯片显示 STM32F0xx，F1 芯片显示 STM32F1xx，F4 芯片显示 STM32F4xx。").mt_3());
            } else {
                settings = settings
                    .flex_grow(1.)
                    .p(px(18.))
                    .shadow_md()
                    .child(title("Library Copy Mode").text_size(px(15.)))
                    .child(note("选择标准库文件复制到工程的方式。").my_3());
                for (mode, all, label, hint) in [
                    (
                        "copy",
                        true,
                        "Copy all used libraries into the project folder",
                        "完整复制所用库，便于离线分发。",
                    ),
                    (
                        "copy",
                        false,
                        "Copy only the necessary library files",
                        "仅复制实际使用的标准库文件。",
                    ),
                    (
                        "reference",
                        false,
                        "Add necessary library files as reference",
                        "通过本机固件包路径引用源码。",
                    ),
                ] {
                    let selected = p["sdkMode"] == mode
                        && (mode == "reference"
                            || p["sdkCopyAll"].as_bool().unwrap_or(false) == all);
                    settings = settings.child(
                        self.button(
                            format!("copy-{mode}-{all}"),
                            "",
                            selected,
                            Action::Request(
                                "update-project",
                                json!({"sdkMode":mode,"sdkCopyAll":all}),
                            ),
                            cx,
                        )
                        .justify_start()
                        .h(px(60.))
                        .bg(rgb(BG))
                        .border_1()
                        .border_color(rgb(LINE))
                        .text_size(px(12.))
                        .w_full()
                        .child(
                            div()
                                .size(px(14.))
                                .rounded_full()
                                .bg(rgb(WHITE))
                                .border(px(if selected { 4. } else { 1. }))
                                .border_color(rgb(if selected { BLUE } else { MUTED })),
                        )
                        .child(col().gap_1().child(label).child(note(hint))),
                    );
                }
                settings = settings.child(
                    title("Generated Files")
                        .text_size(px(15.))
                        .mt_2()
                        .pt_3()
                        .border_t_1()
                        .border_color(rgb(LINE)),
                );
                for (key, label) in [
                    (
                        "peripheralPair",
                        "Generate peripheral initialization as a pair of .c/.h files per peripheral",
                    ),
                    (
                        "backupGenerated",
                        "Backup previously generated files when re-generating",
                    ),
                    ("keepUserCode", "Keep User Code when re-generating"),
                    (
                        "deleteUnused",
                        "Delete previously generated files when not re-generated",
                    ),
                ] {
                    let hint = match key {
                        "peripheralPair" => "当前生成器固定按外设生成独立 .c/.h 文件。",
                        "backupGenerated" => "重新生成代码时，自动备份旧版本的生成文件。",
                        "keepUserCode" => "重新生成代码时，保留用户编写的自定义代码。",
                        _ => "自动删除不再需要的旧生成文件。",
                    };
                    let label = col()
                        .gap_0()
                        .text_size(px(12.))
                        .child(label)
                        .child(note(hint));
                    let fixed = key == "peripheralPair";
                    let on = fixed || p["codegenFlags"][key] == true;
                    let mark = div()
                        .size(px(17.))
                        .rounded_sm()
                        .border_1()
                        .border_color(rgb(if on { BLUE } else { LINE }))
                        .bg(rgb(if on { BLUE } else { WHITE }))
                        .child(if on {
                            icon("check", 15.).text_color(rgb(WHITE))
                        } else {
                            icon("check", 15.).opacity(0.)
                        });
                    if fixed {
                        settings = settings.child(
                            row()
                                .px_3()
                                .h(px(50.))
                                .bg(rgb(BG))
                                .opacity(0.7)
                                .child(mark)
                                .child(label),
                        )
                    } else {
                        settings = settings.child(
                            self.button(
                                format!("toggle-{key}"),
                                "",
                                false,
                                Action::Request(
                                    "update-project",
                                    json!({"codegenFlags":{(key):!on}}),
                                ),
                                cx,
                            )
                            .justify_start()
                            .bg(rgb(BG))
                            .h(px(50.))
                            .child(mark)
                            .child(label),
                        )
                    }
                }
            }
            main = main.child(
                scroll(format!("project-{}", self.tab)).child(self.memory_view.arrive(settings)),
            );
        }
        div().flex().flex_1().min_h_0().child(side).child(main)
    }
}

#[cfg(test)]
mod tests {
    use super::{Directory, arr, catalog, complete_preview, json, txt};
    #[test]
    fn sdk_tree_is_preview_only() {
        let data = catalog::load().unwrap();
        for d in arr(&data["devices"]) {
            for tool in ["mdk", "gcc"] {
                let project = json!({"family":d["family"],"toolchain":tool});
                let mut files = vec![json!({"path":"Core/Src/main.c","content":"original"})];
                complete_preview(&mut files, &project);
                let misc = if d["family"] == "STM32F0" {
                    "/stm32f0xx_misc.c"
                } else {
                    "/misc.c"
                };
                assert!(files.iter().any(|f| txt(&f["path"]).ends_with(misc)));
                let once = files.clone();
                complete_preview(&mut files, &project);
                assert_eq!(once, files);
                assert_eq!(files[0]["content"], "original");
                assert!(
                    files[1..]
                        .iter()
                        .all(|f| f["placeholder"] == true && f["content"].is_null())
                );
                let mut root = Directory::default();
                for (i, f) in files.iter().enumerate() {
                    root.add(txt(&f["path"]), i);
                }
                let mut keys = vec![];
                root.folders("project:", &mut keys);
                assert!(keys.contains(&"project:Drivers/CMSIS/Include/".to_string()));
                assert_eq!(root.dirs.contains_key("MDK-ARM"), tool == "mdk");
                assert_eq!(root.dirs.contains_key("cmake"), tool == "gcc");
            }
        }
    }
}
