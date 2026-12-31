use super::*;

fn remove_dma_request((owner, index): (&V, usize)) -> V {
    let mut next = arr(&owner["dma"]).to_vec();
    next.remove(index);
    json!({"instance":owner["instance"],"patch":{"dma":next}})
}

fn dma_label(path: &str, value: &V) -> String {
    if path.starts_with("/patch/dma/") {
        match txt(value) {
            "p2m" => return "Peripheral to Memory".into(),
            "m2p" => return "Memory to Peripheral".into(),
            "m2m" => return "Memory to Memory".into(),
            "veryhigh" => return "Very High".into(),
            "low" | "medium" | "high" => {
                let mut v = show(value);
                v[..1].make_ascii_uppercase();
                return v;
            }
            _ => {}
        }
    }
    show(value)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct TabMarker {
    x: f32,
    y: f32,
    width: f32,
}

impl TabMarker {
    fn animate(self, from: Option<Self>, t: f32) -> Self {
        let start = from.unwrap_or(self);
        let lerp = |a: f32, b: f32| a + (b - a) * t;
        Self {
            x: lerp(start.x, self.x),
            y: lerp(start.y, self.y),
            width: lerp(start.width, self.width),
        }
    }
}

// Both the hit areas and the marker use these positions, including after a resize.
fn tab_layout(widths: &[f32], available: f32) -> Vec<TabMarker> {
    let (mut x, mut y) = (0., 0.);
    widths
        .iter()
        .map(|&width| {
            if x > 0. && x + width > available {
                x = 0.;
                y += 39.;
            }
            let item = TabMarker { x, y, width };
            x += width + 4.;
            item
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{TabMarker, tab_layout};
    #[test]
    fn dma_filtered_deletion_preserves_other_controllers() {
        let p = super::json!({"instance":"TIM1","dma":[
            {"stream":"DMA1 Channel2","request":"TIM1_UP"},
            {"stream":"DMA2 Channel1","request":"TIM1_CH1"}
        ]});
        let filtered = [(&p, 1)];
        let patch = super::remove_dma_request(filtered[0]);
        assert_eq!(patch["instance"], "TIM1");
        assert_eq!(patch["patch"]["dma"], super::json!([p["dma"][0]]));
        assert_eq!(super::arr(&p["dma"]).len(), 2);
    }
    #[test]
    fn tab_marker_crosses_unequal_tabs_without_pulsing() {
        let positions = tab_layout(&[140., 120., 110., 110., 110.], 700.);
        let mid = positions[4].animate(Some(positions[0]), 0.5);
        assert_eq!(
            mid,
            TabMarker {
                x: 248.,
                y: 0.,
                width: 125.
            }
        );
        assert_eq!(positions[1].animate(Some(mid), 0.), mid);
        assert_eq!(positions[1].animate(Some(mid), 1.), positions[1]);
        assert_eq!(positions[3].animate(None, 0.).x, 382.);
    }
    #[test]
    fn wrapped_marker_tracks_both_axes_and_reverses() {
        let items = tab_layout(&[140., 120., 110., 110.], 264.);
        assert_eq!((items[1].x, items[1].y), (144., 0.));
        assert_eq!((items[2].x, items[2].y), (0., 39.));
        let mid = items[2].animate(Some(items[1]), 0.5);
        assert_eq!((mid.x, mid.y), (72., 19.5));
        assert_eq!(items[1].animate(Some(mid), 0.), mid);
    }
}
fn choices(v: V) -> Vec<V> {
    arr(&v).to_vec()
}
impl HiCode {
    pub fn field(
        &self,
        label: &str,
        value: V,
        mut values: Vec<V>,
        op: &'static str,
        payload: V,
        path: &str,
        cx: &mut Cx,
    ) -> Div {
        if value.is_boolean() && values.is_empty() {
            values = vec![json!(true), json!(false)]
        }
        let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
        let field_key = if op == "middleware-edit" {
            show(&payload["key"])
        } else {
            format!("{path}{label}")
        };
        let dropdown = !values.is_empty();
        let edit = Edit {
            anchor: anchor.clone(),
            label: label.to_owned(),
            input: show(&value),
            values,
            op,
            payload,
            path: path.into(),
            is_num: value.is_number(),
            bounds: if op == "set-peripheral" {
                peripherals::bounds(
                    &self.state,
                    &self.id,
                    self.current(),
                    path.rsplit('/').next().unwrap_or(""),
                )
            } else {
                None
            },
        };
        if label.is_empty() && path.starts_with("/patch/dma/") {
            let id = txt(&edit.payload["instance"]);
            return row()
                .flex_1()
                .min_w_0()
                .on_children_prepainted(move |bounds, _, _| anchor.set(bounds.last().copied()))
                .child(
                    self.button(
                        format!("dma-cell-{id}-{path}"),
                        dma_label(path, &value),
                        false,
                        Action::Edit(edit),
                        cx,
                    )
                    .w_full()
                    .min_w_0()
                    .px_2()
                    .gap_1()
                    .rounded_md()
                    .border_1()
                    .border_color(rgb(LINE))
                    .bg(rgb(WHITE))
                    .child(gap())
                    .child(icon("down", 13.)),
                );
        }
        if op == "memory-group" {
            return row()
                .w(px(230.))
                .on_children_prepainted(move |bounds, _, _| anchor.set(bounds.last().copied()))
                .child(
                    self.button(
                        format!("field{field_key}"),
                        show(&value),
                        false,
                        Action::Edit(edit),
                        cx,
                    )
                    .w_full()
                    .border_1()
                    .border_color(rgb(LINE))
                    .justify_start()
                    .child(gap())
                    .child(icon("down", 14.)),
                );
        }
        row()
            .on_children_prepainted(move |bounds, _, _| anchor.set(bounds.last().copied()))
            .px_2()
            .h(px(46.))
            .flex_shrink_0()
            .border_b_1()
            .border_color(rgb(LINE))
            .child(
                div()
                    .w(px(if op == "set-label" {
                        72.
                    } else if op == "middleware-edit" {
                        310.
                    } else {
                        210.
                    }))
                    .max_w(relative(0.48))
                    .truncate()
                    .child(label.to_owned()),
            )
            .child(
                self.button(
                    format!("field{field_key}"),
                    show(&value),
                    false,
                    Action::Edit(edit),
                    cx,
                )
                .flex_1()
                .min_w_0()
                .justify_start()
                .border_1()
                .border_color(rgb(LINE))
                .child(gap())
                .child(note(if dropdown { "⌄" } else { "" }).text_color(rgb(BLUE)))
                .overflow_hidden(),
            )
    }
    pub fn dialog(&self, e: &Edit, w: &Window, cx: &mut Cx) -> Div {
        let enter = art::ease(
            self.edit_start.elapsed().as_secs_f32() / 0.17,
            0.,
            0.,
            0.58,
            1.,
        );
        if e.inline_field()
            && let Some(bounds) = e.anchor.get()
        {
            let width = f32::from(bounds.size.width).min(f32::from(w.viewport_size().width) - 16.);
            let x = f32::from(bounds.left()).clamp(
                8.,
                (f32::from(w.viewport_size().width) - width - 8.).max(8.),
            );
            let y = f32::from(bounds.top()).clamp(8., f32::from(w.viewport_size().height) - 46.);
            let valid = !e.is_num
                || e.input
                    .parse::<u64>()
                    .is_ok_and(|v| e.bounds.is_none_or(|(a, b)| (a..=b).contains(&v)));
            let mut editor = col()
                .absolute()
                .left(px(x))
                .top(px(y))
                .w(px(width))
                .gap_1()
                .occlude()
                .child(
                    self.textbox(Target::Field, "", cx)
                        .w_full()
                        .h(px(36.))
                        .border_color(rgb(if valid { BLUE } else { 0xc53b49 })),
                );
            if !valid {
                let hint = e.bounds.map_or_else(
                    || "请输入非负整数".to_owned(),
                    |(min, max)| format!("允许范围  {min} – {max}"),
                );
                editor = editor.child(
                    note(hint)
                        .absolute()
                        .top(px(if y + 72. > f32::from(w.viewport_size().height) {
                            -32.
                        } else {
                            39.
                        }))
                        .px_2()
                        .py_1()
                        .rounded_md()
                        .shadow_sm()
                        .bg(rgb(WHITE))
                        .text_color(rgb(0xc53b49)),
                );
            }
            return div()
                .absolute()
                .inset_0()
                .occlude()
                .child(div().absolute().inset_0().on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, _, _, cx| {
                        this.act(Action::Commit);
                        cx.notify();
                    }),
                ))
                .child(editor.opacity(0.7 + 0.3 * enter));
        }
        if !e.values.is_empty() {
            let size = w.viewport_size();
            let (vw, vh) = (f32::from(size.width), f32::from(size.height));
            let (x, y, width, height) = e
                .anchor
                .get()
                .map(|b| {
                    (
                        f32::from(b.origin.x),
                        f32::from(b.origin.y),
                        f32::from(b.size.width),
                        f32::from(b.size.height),
                    )
                })
                .unwrap_or((vw - 250., vh * 0.38, 230., 32.));
            let width = width.max(170.).min(vw - 16.);
            let x = x.clamp(8., vw - width - 8.);
            let h = (e.values.len() as f32 * 34. + 12.).min(340.).min(vh - 20.);
            let below = y + height + 5.;
            let y = if below + h <= vh - 6. {
                below
            } else {
                (y - h - 5.).clamp(6., vh - h - 6.)
            };
            let mut list = col()
                .gap_0()
                .relative()
                .id("options")
                .overflow_y_scroll()
                .track_scroll(&self.menu_scroll)
                .children(self.dropdown.mark(Some(self.preview as f32 * 34.), false));
            for (i, val) in e.values.iter().enumerate() {
                let selected = show(val) == e.input;
                let mut button = div()
                    .id(("option", i))
                    .flex()
                    .items_center()
                    .rounded_md()
                    .px_3()
                    .flex_shrink_0()
                    .h(px(34.))
                    .cursor_pointer()
                    .text_color(rgb(if selected || i == self.preview {
                        BLUE
                    } else {
                        INK
                    }))
                    .child(dma_label(&e.path, val))
                    .on_hover(cx.listener(move |this, inside: &bool, _, cx| {
                        if *inside {
                            this.preview = i;
                            cx.notify()
                        }
                    }))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this.busy.is_none() {
                            crate::sounds::play(crate::sounds::Cue::Option);
                        }
                        this.act(Action::Choose(i));
                        cx.notify()
                    }));
                if selected {
                    button = button.child(gap()).child(icon("check", 16.))
                }
                list = list.child(button)
            }
            return div()
                .absolute()
                .inset_0()
                .occlude()
                .child(div().absolute().inset_0().on_mouse_down(
                    MouseButton::Left,
                    cx.listener(|this, _, _, cx| {
                        this.act(Action::Cancel);
                        cx.notify()
                    }),
                ))
                .child(
                    col()
                        .absolute()
                        .occlude()
                        .left(px(x))
                        .top(px(y - 5. * (1. - enter)))
                        .w(px(width))
                        .h(px(h))
                        .p(px(5.))
                        .bg(rgb(WHITE))
                        .border_1()
                        .border_color(rgb(LINE))
                        .rounded_lg()
                        .shadow_lg()
                        .opacity(enter)
                        .child(list),
                );
        }
        let mut panel = card().w(px(410.)).shadow_lg().child(
            row()
                .child(title(e.label.clone()))
                .child(gap())
                .child(self.button("close", "×", false, Action::Cancel, cx)),
        );
        if let Some((min, max)) = e.bounds {
            panel = panel.child(
                note(format!("允许范围   {min}   –   {max}")).text_color(rgb(
                    if e.input
                        .parse::<u64>()
                        .is_ok_and(|n| (min..=max).contains(&n))
                    {
                        MUTED
                    } else {
                        0xc53b49
                    },
                )),
            )
        }
        if e.values.is_empty() {
            panel = panel
                .child(self.textbox(Target::Field, "请输入内容", cx).w_full())
                .child(note("Ctrl+A 全选，Ctrl+C 复制，Ctrl+V 粘贴，Enter 确认"))
                .child(self.primary("commit", "确定", Action::Commit, cx))
        }
        div()
            .absolute()
            .inset_0()
            .occlude()
            .bg(rgba(0x10213d66))
            .flex()
            .items_center()
            .justify_center()
            .child(panel.relative().top(px(6. * (1. - enter))).opacity(enter))
    }
    pub fn control_enter(&self, pane: Div) -> Div {
        let t = art::ease(
            self.memory_view.arrival.elapsed().as_secs_f32() / 0.22,
            0.,
            0.,
            0.58,
            1.,
        );
        pane.relative()
            .top(px(4. * (1. - t)))
            .opacity(0.35 + 0.65 * t)
    }
    pub fn params(&self, w: &Window, cx: &mut Cx) -> Div {
        let content = self.parameter_page(w, cx);
        if self.system_gate(&self.id) == Some(false) {
            return content.relative().child(
                div()
                    .absolute()
                    .inset_0()
                    .top(px(80.))
                    .occlude()
                    .bg(rgba(0xf3f7ff55)),
            );
        }
        content
    }
    fn parameter_page(&self, w: &Window, cx: &mut Cx) -> Div {
        let p = self.current();
        let routes = catalog::routes(txt(&self.state["project"]["deviceId"]), &self.id);
        let camera = p["camera"].is_object();
        let banks = arr(&p["memory"]);
        let memory = !banks.is_empty();
        let eth = p["eth"].is_array();
        let sdio = p["sdio"].is_array();
        let touch = p["touch"].is_object();
        let aux = p["auxiliary"].is_array();
        let crc = self.id == "CRC";
        let rtc = self.id == "RTC";
        let watchdog = matches!(self.id.as_str(), "IWDG" | "WWDG");
        let serial = p["kind"] == "serial";
        let dac = p["kind"] == "dac";
        let adc = p["kind"] == "adc";
        let i2c = p["kind"] == "i2c";
        let spi = matches!(txt(&p["kind"]), "spi" | "i2s");
        let timer = p["kind"] == "tim";
        let compact_header = f32::from(w.viewport_size().width) - pin_widths(w).0 < 820.;
        let mut header = row()
            .gap_3()
            .when(compact_header, |s| s.gap_1())
            .flex_shrink_0();
        if compact_header {
            header = header
                .child(
                    self.button("pinout", "Pinout", false, Action::Go(Page::Chip), cx)
                        .px(px(4.))
                        .w(px(72.)),
                )
                .child(icon("right", 14.));
        } else if p["special"].is_array()
            || p["system"].is_array()
            || matches!(self.id.as_str(), "GPIO" | "DMA")
            || camera
            || memory
            || eth
            || sdio
            || touch
            || aux
            || crc
            || rtc
            || watchdog
            || serial
            || adc
            || dac
            || timer
            || spi
            || i2c
            || p["kind"] == "can"
            || p["kind"] == "usb"
            || self.id == "NVIC"
        {
            header = header
                .child(
                    self.button("pinout", "Pinout", false, Action::Go(Page::Chip), cx)
                        .px(px(6.))
                        .w(px(77.64))
                        .bg(transparent_black()),
                )
                .child(icon("right", 14.))
                .child(
                    row()
                        .size(px(43.))
                        .rounded(px(12.))
                        .bg(rgb(0xe6eeff))
                        .justify_center()
                        .child(icon("cpu", 22.)),
                )
        }
        header = header
            .child(
                title(self.id.clone())
                    .text_size(px(22.))
                    .font_weight(FontWeight::BOLD),
            )
            .child(
                note(if serial {
                    "Serial Communication".into()
                } else if p["kind"] == "i2s" {
                    "Inter-IC Sound".into()
                } else if eth {
                    "Ethernet MAC".into()
                } else if sdio {
                    "SD / MMC Interface".into()
                } else if touch {
                    "Touch Sensing Controller".into()
                } else if aux {
                    match self.id.as_str() {
                        "IRTIM" => "Infrared Modulation",
                        "COMP1" | "COMP2" => "Analog Comparator",
                        _ => "Consumer Electronics Control",
                    }
                    .into()
                } else if crc || rtc {
                    show(&self.state["project"]["packageName"])
                } else if self.id == "IWDG" {
                    "Independent Watchdog".into()
                } else if self.id == "WWDG" {
                    "Window Watchdog".into()
                } else if p["kind"] == "can" {
                    "Controller Area Network".into()
                } else {
                    show(&self.state["project"]["packageName"])
                })
                .bg(rgb(WHITE))
                .px_2()
                .py(px(3.))
                .line_height(px(16.))
                .when(compact_header, |s| s.min_w_0().truncate())
                .rounded_md()
                .border_1()
                .border_color(rgb(LINE)),
            )
            .child(gap());
        if self.system_gate(&self.id) == Some(false)
            || ((p["special"].is_array() || p["system"].is_array())
                && self.id != "RCC"
                && self.id != "EXTI"
                && p["active"] != true)
        {
            header = header.child(note(if compact_header {
                "Disabled"
            } else {
                "Disabled · Enable in the sidebar"
            }));
        }
        header = header.child(
            self.primary("done", "Done", Action::Go(Page::Chip), cx)
                .w(px(78.))
                .h(px(36.4))
                .text_size(px(14.))
                .bg(rgb(0x265fff))
                .rounded(px(8.)),
        );
        let mut body = col()
            .flex_1()
            .min_w_0()
            .min_h_0()
            .font_family("Segoe UI")
            .bg(rgb(0xf5f8fd))
            .pt(px(18.))
            .pb_5()
            .px(px(if f32::from(w.viewport_size().width) >= 1250. {
                34.
            } else {
                16.
            }))
            .gap(px(16.))
            .child(header.mb(px(3.)).mr(px(-10.)));
        if matches!(self.id.as_str(), "FreeRTOS" | "LVGL") {
            if self.state["project"]["middlewareConfig"][self.id.to_lowercase()]["enabled"] != true
            {
                return body.child(card().child(note("请先使用左侧开关启用中间件。")));
            }
            let pages = arr(&self.state["nativeMiddleware"]);
            if pages.is_empty() {
                return body.child(note("正在读取配置…"));
            }
            return body.child(self.property_view(pages, "middleware-edit", cx));
        }
        if self.id == "GPIO" {
            return body.child(self.memory_view.arrive(self.memory_gpio(cx)));
        }
        if p["system"].is_array() && (self.id != "RCC" || arr(&p["system"]).len() == 1) {
            return body.child(self.memory_view.arrive(self.system_settings(p, None, cx)));
        }
        if self.id == "NVIC" {
            return body.child(self.vectors(None, cx));
        }
        if self.id == "DMA" {
            return body.child(self.dma_overview(cx));
        }
        let dma = !routes.is_empty() || !arr(&p["dma"]).is_empty();
        let mut sections = vec![(0, "Parameter Settings")];
        if touch {
            sections.push((5, "Touch Channels"));
        }
        let family = txt(&self.state["project"]["family"]);
        if rtc {
            sections = rtc::sections(family);
        }
        if camera || serial || adc || dac || p["kind"] == "i2s" || p["kind"] == "usb" {
            sections.push((4, "User Constants"))
        }
        if !rtc && !crc && self.id != "IWDG" && self.id != "IRTIM" {
            sections.push((1, "NVIC Settings"));
        }
        if !crc
            && !rtc
            && !watchdog
            && !serial
            && !adc
            && !dac
            && !timer
            && !spi
            && !i2c
            && !sdio
            && !camera
        {
            sections.push((2, "GPIO Settings"))
        }
        if dma || camera || spi || i2c || dac {
            sections.push((3, "DMA Settings"))
        }
        if camera || serial || adc || dac || timer || spi || i2c || sdio {
            sections.push((2, "GPIO Settings"))
        }
        if memory {
            body =
                body.child(self.memory_strip(banks, f32::from(w.viewport_size().width) - 270., cx));
            sections = vec![(0, "Parameter Settings"), (2, "GPIO Settings")];
        }
        if p["special"].is_array() {
            sections = vec![(0, "Parameter Settings")];
            if !arr(&p["irqs"]).is_empty() {
                sections.push((1, "NVIC Settings"));
            }
            if dma {
                sections.push((3, "DMA Settings"));
            }
            if matches!(self.id.as_str(), "SAI1" | "LTDC") {
                sections.push((2, "GPIO Settings"));
            }
        }
        let usb_pages = arr(&self.state["nativeUsb"][&self.id]);
        if p["kind"] == "usb" {
            for (i, page) in usb_pages.iter().enumerate() {
                let label = txt(&page["label"]);
                if label.ends_with("使用帮助") {
                    sections.push((10 + i, label));
                }
            }
        }
        let pane = sections.get(self.tab).map(|t| t.0).unwrap_or(0);
        let vw = f32::from(w.viewport_size().width);
        // The original editor reserves a scrollbar gutter below the fixed header.
        let gutter = 7.;
        body = body.pr(px(if vw >= 1250. {
            34. + gutter
        } else {
            16. + gutter
        }));
        let available = vw - pin_widths(w).0 - gutter - if vw >= 1250. { 68. } else { 32. };
        if watchdog && p["watchdog"].is_object() && self.tab == 0 {
            let mut page =
                body.child(self.watchdog_parameters(&p["watchdog"], available > 690., cx));
            if self.id == "WWDG" {
                page = page.child(
                    self.button("wwdg-nvic", "NVIC Settings", false, Action::Tab(1), cx)
                        .justify_start(),
                );
            }
            return page;
        }
        let wide_editor = vw - pin_widths(w).0 >= 760.;
        let badges: Vec<_> = sections
            .iter()
            .map(|(pane, _)| {
                if rtc {
                    rtc::badge(p, *pane)
                } else {
                    String::new()
                }
            })
            .collect();
        let widths: Vec<f32> = sections
            .iter()
            .enumerate()
            .map(|(i, (_, label))| {
                if rtc {
                    let base = label.chars().count() as f32 * 6.8 + 26.;
                    return base
                        + if badges[i].is_empty() {
                            0.
                        } else {
                            badges[i].len() as f32 * 6.5 + 12.
                        };
                }
                // Segoe UI 13px button widths including the horizontal padding.
                let (normal, selected) = match *label {
                    "Parameter Settings" => (136., 140.34),
                    "User Constants" => (112.44, 115.),
                    "NVIC Settings" => (105.55, 109.),
                    "DMA Settings" => (105.45, 109.),
                    "GPIO Settings" => (105.65, 109.),
                    other => return (other.len() as f32 * 7. + 26.).max(95.),
                };
                if i == self.tab { selected } else { normal }
            })
            .collect();
        let reset_below =
            serial && available < widths.iter().sum::<f32>() + 4. * widths.len() as f32 + 168.;
        let positions = tab_layout(&widths, available - 10.);
        let marker = positions.get(self.tab).unwrap_or(&positions[0]).animate(
            self.marker_from,
            art::glide(self.tab_start.elapsed().as_secs_f32()),
        );
        #[cfg(feature = "ui-audit")]
        if let Some(audit) = &self.audit {
            audit.tabs.set(Some((sections.len(), marker)));
        }
        let bottom = positions.last().unwrap().y;
        let mut tabs = row()
            .relative()
            .gap_0()
            .bg(rgb(WHITE))
            .p(px(5.))
            .h(px(46.4 + bottom))
            .border_b_1()
            .border_color(rgb(LINE))
            .rounded(px(11.))
            .flex_1()
            .min_w_0()
            .id("parameter-tabs")
            .overflow_x_scroll()
            .child(
                div()
                    .absolute()
                    .top(px(5.3 + marker.y))
                    .left(px(5. + marker.x))
                    .h(px(35.))
                    .w(px(marker.width))
                    .rounded(px(8.))
                    .bg(rgb(TINT)),
            );
        for (i, (_, label)) in sections.iter().enumerate() {
            tabs = tabs.child(
                self.button(
                    format!("param{i}"),
                    *label,
                    self.tab == i,
                    Action::ParameterTab(i, marker),
                    cx,
                )
                .absolute()
                .left(px(5. + positions[i].x))
                .top(px(5. + positions[i].y))
                .when(!badges[i].is_empty(), |tab| {
                    tab.child(note(badges[i].clone()).text_size(px(10.)))
                })
                .w(px(widths[i]))
                .h(px(35.))
                .flex_shrink_0()
                .px_1()
                .text_size(px(13.))
                .when(self.tab == i, |s| s.font_weight(FontWeight::SEMIBOLD))
                .bg(transparent_black()),
            )
        }
        if self.id == "RCC" && p["system"].is_array() {
            return body.child(self.system_settings(p, Some(row().child(tabs)), cx));
        }
        if serial && p["active"] == true {
            let reset = self
                .button(
                    "serial-reset",
                    "Reset Configuration",
                    false,
                    Action::Request("serial-change", json!({"instance":self.id,"key":"reset"})),
                    cx,
                )
                .border_1()
                .border_color(rgb(LINE));
            body = if reset_below {
                body.child(row().child(tabs))
                    .child(row().child(gap()).child(reset))
            } else {
                body.child(row().child(tabs).child(reset))
            };
            if pane == 0 {
                return body.child(self.communication_parameters(
                    &p["serial"],
                    "serial-change",
                    available > 690.,
                    cx,
                ));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        } else {
            if !memory || !txt(&banks[self.section.0.min(banks.len() - 1)]["id"]).contains("SDRAM")
            {
                body = body.child(row().child(tabs))
            }
        }
        if pane == 2 && !camera && !memory {
            return body.child(self.control_enter(self.memory_gpio(cx)));
        }
        if p["special"].is_array() && pane == 0 {
            return body.child(self.memory_view.arrive(self.extra_parameters(p, cx)));
        }
        if memory {
            let bank = &banks[self.section.0.min(banks.len() - 1)];
            body = body.child(card().p_3().child(self.parameter_field(
                &bank["bank"],
                "memory-change",
                None,
                cx,
            )));
            if pane == 2 {
                return body.child(self.memory_view.arrive(self.memory_gpio(cx)));
            }
            return body.child(self.memory_view.arrive(self.parameter_columns(
                &bank["groups"],
                "memory-change",
                self.section.0,
                available > 690.,
                cx,
            )));
        }
        if camera {
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
            if matches!(pane, 0 | 2) {
                return body.child(self.memory_view.arrive(self.camera_settings(
                    &p["camera"],
                    pane,
                    available > 690.,
                    cx,
                )));
            }
        }
        if touch && matches!(pane, 0 | 5) {
            let page = if pane == 0 { "settings" } else { "channels" };
            return body.child(self.parameter_columns(
                &p["touch"][page],
                "tsc-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if eth && pane == 0 {
            return body.child(self.parameter_columns(
                &p["eth"],
                "eth-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if sdio && pane == 0 {
            return body.child(self.parameter_columns(
                &p["sdio"],
                "sdio-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if aux && pane == 0 {
            return body.child(self.parameter_columns(
                &p["auxiliary"],
                "aux-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if crc && p["crc"].is_array() {
            if self.state["project"]["family"] != "STM32F0"
                && arr(&p["crc"])
                    .iter()
                    .all(|g| arr(&g["fields"]).iter().all(|f| !f["key"].is_string()))
            {
                let key = "spl:crc".to_owned();
                let (open, t) = self.group_state(&key);
                body = body.child(
                    self.button(
                        key.clone(),
                        "No additional parameters.",
                        false,
                        Action::Group(key),
                        cx,
                    )
                    .px_0()
                    .justify_start()
                    .bg(transparent_black())
                    .text_color(rgb(MUTED))
                    .child(icon(if open { "minus" } else { "plus" }, 14.)),
                );
                if t == 0. {
                    return body;
                }
                return body.child(
                    self.parameter_columns(&p["crc"], "crc-change", pane, available > 690., cx)
                        .opacity(t),
                );
            }
            return body.child(self.parameter_columns(
                &p["crc"],
                "crc-change",
                pane,
                available > 690.,
                cx,
            ));
        }
        if rtc && pane != 1 && p["rtc"].is_object() {
            return body.child(self.rtc_panel(p, pane, available > 690., cx));
        }
        if dac && p["dac"].is_object() {
            if pane == 0 {
                return body.child(self.dac_parameters(&p["dac"], wide_editor, cx));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        }
        if i2c && p["i2c"].is_object() && pane == 0 {
            return body.child(self.communication_parameters(
                &p["i2c"],
                "i2c-change",
                wide_editor,
                cx,
            ));
        }
        if spi && p["spi"].is_object() {
            if pane == 0 {
                return body.child(self.communication_parameters(
                    &p["spi"],
                    "spi-change",
                    wide_editor,
                    cx,
                ));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        }
        if timer && p["timer"].is_object() && pane == 0 {
            return body.child(self.timer_parameters(p, available, wide_editor, cx));
        }
        if adc && p["active"] == true {
            if pane == 0 {
                return body.child(self.adc_parameters(&p["adc"], wide_editor, cx));
            }
            if pane == 4 {
                return body.child(self.constants(p, cx));
            }
        }
        if p["kind"] == "usb" && pane >= 10 {
            return body.child(self.property_view(
                &usb_pages[pane - 10..=pane - 10],
                "usb-edit",
                cx,
            ));
        }
        if pane == 4 && p["kind"] == "usb" {
            return body.child(self.constants(p, cx));
        }
        let mut content = scroll(format!("props{}{}", self.id, self.tab))
            .p_4()
            .bg(rgb(WHITE))
            .rounded_lg();
        let mode = if p["active"] != true {
            json!("Enabled")
        } else {
            p["mode"].as_str().map_or(json!("Enabled"), |s| json!(s))
        };
        if pane == 0 && self.id == "RCC" {
            for (key, label, value, opts) in branches::rcc(&self.state) {
                content = content.child(self.field(
                    label,
                    value.clone(),
                    opts,
                    "set-rcc",
                    json!({(key):value}),
                    &format!("/{key}"),
                    cx,
                ))
            }
        } else if pane == 0 {
            if p["active"] != true {
                content = content.child(note("请先使用左侧开关启用外设。"));
                return body.child(content);
            }
            if p["can"].is_object() {
                return body.child(self.can_parameters(&p["can"], wide_editor, cx));
            }
            if !usb_pages.is_empty() {
                if self.section.0 == 0
                    && let Some(hardware) = self.usb_hardware(&usb_pages[0], wide_editor, cx)
                {
                    let mut container = col().flex_1().min_h_0().child(hardware);
                    if let Some(i) = usb_pages.iter().position(|page| {
                        matches!(
                            txt(&page["label"]),
                            "Device Descriptor" | "Class Parameters" | "Host Class"
                        )
                    }) {
                        container = container.child(
                            self.button(
                                "usb-stack",
                                "USB Stack Settings",
                                false,
                                Action::Section(i),
                                cx,
                            )
                            .justify_start(),
                        );
                    }
                    return body.child(container);
                }
                return body.child(self.property_view(usb_pages, "usb-edit", cx));
            }
            if !arr(&p["modes"]).is_empty() {
                content = content.child(self.field(
                    "Mode",
                    mode.clone(),
                    choices(p["modes"].clone()),
                    "set-peripheral",
                    json!({"instance":self.id,"mode":mode,"params":p["params"]}),
                    "/mode",
                    cx,
                ))
            }
            let params = &p["params"];
            if let Some(bar) = peripherals::metrics(&self.state, &self.id, params) {
                content = content.child(bar)
            }
            let mut defaults = if self.id.starts_with("TIM") {
                peripherals::timer_fields(&self.state, &self.id, params)
            } else {
                json!({})
            };
            if let Some(specs) = p["paramSpecs"].as_object() {
                for (k, s) in specs {
                    defaults[k] = if s["values"].is_array() {
                        s["values"].clone()
                    } else {
                        s["default"].clone()
                    }
                }
            }
            if let Some(params) = p["params"].as_object() {
                for (k, v) in params {
                    if defaults[k].is_null()
                        && !self.id.starts_with("TIM")
                        && !k.starts_with("filter")
                    {
                        defaults[k] = v.clone()
                    }
                }
            }
            let mut groups = std::collections::BTreeMap::new();
            for (key, def) in defaults.as_object().unwrap() {
                let (order, label) = peripherals::group(&self.id, key);
                groups
                    .entry((order, label))
                    .or_insert_with(Vec::new)
                    .push((key, def));
            }
            for ((_, label), mut entries) in groups {
                let key = format!("{}:{label}", self.id);
                let open = !self.folded.contains(&key);
                content = content.child(
                    self.button(format!("fold{key}"), label, false, Action::Fold(key), cx)
                        .justify_start()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(gap())
                        .child(
                            note(if open { "−" } else { "+" })
                                .text_size(px(19.))
                                .text_color(rgb(BLUE)),
                        )
                        .bg(rgb(BG)),
                );
                if !open {
                    continue;
                }
                entries.sort_by_key(|(k, _)| {
                    !k.ends_with("Mode") && *k != "prescaler" && *k != "filterEnabled"
                });
                for (key, def) in entries {
                    let value = if !p["params"][key].is_null() {
                        &p["params"][key]
                    } else if !p["paramSpecs"][key]["default"].is_null() {
                        &p["paramSpecs"][key]["default"]
                    } else if def.is_array() {
                        &def[0]
                    } else {
                        def
                    };
                    if value.is_null() || value.is_object() || value.is_array() {
                        continue;
                    }
                    let mut patch = json!({});
                    patch[key] = value.clone();
                    content = content.child(self.field(
                        &peripherals::label(key),
                        value.clone(),
                        choices(def.clone()),
                        "set-peripheral",
                        json!({"instance":self.id,"mode":mode,"params":patch}),
                        &format!("/params/{key}"),
                        cx,
                    ))
                }
            }
            if defaults.as_object().unwrap().is_empty() && arr(&p["modes"]).is_empty() {
                content = content.child(note("No configurable parameters for this mode."))
            }
        } else if pane == 1 {
            return body.child(self.control_enter(self.vectors(Some(&self.id), cx)));
        } else {
            return body.child(self.control_enter(self.peripheral_dma(p, routes, cx)));
        }
        body.child(content)
    }

    fn peripheral_dma(&self, p: &V, routes: Vec<V>, cx: &mut Cx) -> Div {
        let rows = (0..arr(&p["dma"]).len()).map(|i| (p, i)).collect();
        let choices = catalog::available(&self.state, p, routes)
            .into_iter()
            .map(|d| (p, d))
            .collect();
        self.dma_table(rows, choices, p["active"] == true, &self.id, cx)
    }

    // Keep the owner's original index even when only one DMA controller is visible.
    pub fn dma_table(
        &self,
        rows: Vec<(&V, usize)>,
        choices: Vec<(&V, V)>,
        active: bool,
        scope: &str,
        cx: &mut Cx,
    ) -> Div {
        let adding = self.dma_slot == "@choose";
        let selected = rows
            .iter()
            .position(|(p, i)| p["dma"][*i]["stream"] == self.dma_slot)
            .unwrap_or(0);
        let mut bar = row()
            .p_3()
            .flex_shrink_0()
            .rounded_lg()
            .border_1()
            .border_color(rgb(LINE))
            .bg(rgb(WHITE))
            .child(title("DMA Requests").text_size(px(15.)))
            .child(
                note(format!("{} assigned", rows.len()))
                    .bg(rgb(TINT))
                    .rounded_md()
                    .px_2()
                    .py_1(),
            )
            .child(gap());
        if rows.is_empty() || adding {
            bar = bar.child(
                note("Delete")
                    .p_2()
                    .border_1()
                    .border_color(rgb(LINE))
                    .rounded_md()
                    .opacity(0.55),
            );
        } else {
            bar = bar.child(
                self.button(
                    "delete-request",
                    "Delete",
                    false,
                    Action::Request("set-peripheral-config", remove_dma_request(rows[selected])),
                    cx,
                )
                .border_1()
                .border_color(rgb(LINE)),
            );
        }
        if active && (!choices.is_empty() || adding) {
            bar = bar.child(self.primary(
                "add-request",
                if adding { "Cancel" } else { "+  Add" },
                if let Some((owner, route)) =
                    choices.first().filter(|_| scope == "MemToMem" && !adding)
                {
                    let mut next = arr(&owner["dma"]).to_vec();
                    next.push(route.clone());
                    Action::Request(
                        "set-peripheral-config",
                        json!({"instance":"MEMTOMEM","patch":{"dma":next}}),
                    )
                } else {
                    Action::DmaSlot(if adding {
                        String::new()
                    } else {
                        "@choose".into()
                    })
                },
                cx,
            ));
        } else {
            bar = bar.child(note("+  Add").p_2().bg(rgb(TINT)).rounded_md());
        }
        let cells = |values: [String; 4]| {
            values.into_iter().fold(row().w_full().px_4(), |r, v| {
                r.child(div().flex_1().min_w_0().truncate().child(v))
            })
        };
        let mut table = col()
            .gap_0()
            .rounded_lg()
            .bg(rgb(WHITE))
            .border_1()
            .border_color(rgb(LINE))
            .overflow_hidden()
            .flex_shrink_0()
            .child(
                cells(
                    [
                        "DMA Request",
                        if self.state["project"]["family"] == "STM32F4" {
                            "Stream"
                        } else {
                            "Channel"
                        },
                        "Direction",
                        "Priority",
                    ]
                    .map(str::to_owned),
                )
                .h(px(42.))
                .bg(rgb(BG))
                .text_color(rgb(MUTED)),
            );
        for (i, (owner, index)) in rows.iter().enumerate() {
            let d = &owner["dma"][*index];
            let id = txt(&owner["instance"]);
            let memory = id == "MEMTOMEM";
            let req = txt(&d["request"]);
            let mut slots = vec![d["stream"].clone()];
            let chip = txt(&self.state["project"]["deviceId"]);
            for route in catalog::routes(chip, id) {
                if route["request"] != req || slots.contains(&route["stream"]) {
                    continue;
                }
                if self.id == "DMA"
                    && !memory
                    && txt(&route["stream"]).split_whitespace().next()
                        != txt(&d["stream"]).split_whitespace().next()
                {
                    continue;
                }
                if arr(&self.state["peripherals"])
                    .iter()
                    .filter(|v| v["active"] == true)
                    .flat_map(|v| arr(&v["dma"]))
                    .chain(arr(&self.state["dmaMemory"]))
                    .any(|row| row["stream"] == route["stream"])
                {
                    continue;
                }
                if chip.contains("STM32F100")
                    && matches!(req, "DAC1" | "DAC2" | "TIM6_UP" | "TIM7_UP")
                {
                    continue;
                }
                slots.push(route["stream"].clone());
            }
            let mut line = row()
                .w_full()
                .px_4()
                .h(px(48.))
                .flex_shrink_0()
                .when(!adding && selected == i, |s| s.bg(rgb(TINT)));
            let caption = if self.state["project"]["family"] == "STM32F4"
                && !memory
                && d["channel"].is_number()
            {
                format!("{req}  ·  CH{}", show(&d["channel"]))
            } else {
                req.to_owned()
            };
            line = line.child(
                self.button(
                    format!("dma-line-{i}"),
                    caption,
                    !adding && i == selected,
                    Action::DmaSlot(show(&d["stream"])),
                    cx,
                )
                .flex_1()
                .min_w_0()
                .px_0()
                .justify_start(),
            );
            for (key, options) in [
                ("stream", slots),
                (
                    "direction",
                    if id.starts_with("TIM") {
                        vec![json!("m2p"), json!("p2m")]
                    } else {
                        vec![]
                    },
                ),
                (
                    "priority",
                    vec![
                        json!("low"),
                        json!("medium"),
                        json!("high"),
                        json!("veryhigh"),
                    ],
                ),
            ] {
                let path = format!("/patch/dma/{index}/{key}");
                if options.len() <= 1 {
                    line = line.child(
                        div()
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .child(dma_label(&path, &d[key])),
                    );
                } else {
                    line = line.child(self.field(
                        "",
                        d[key].clone(),
                        options,
                        "set-peripheral-config",
                        json!({"instance":id,"patch":{"dma":owner["dma"]}}),
                        &path,
                        cx,
                    ));
                }
            }
            table = table.child(line);
        }
        if adding {
            let mut options = col().gap_1().p_2();
            for (p, route) in choices {
                options = options.child(self.dma_add(p, route, cx));
            }
            table = table.child(options);
        } else if rows.is_empty() {
            table = table.child(
                col()
                    .h(px(180.))
                    .items_center()
                    .justify_center()
                    .child(title("No requests assigned").text_size(px(15.)))
                    .child(note(if !active {
                        "Enable the peripheral in the sidebar."
                    } else if choices.is_empty() {
                        "No available DMA routes."
                    } else {
                        "Select Add to assign a request."
                    })),
            );
        }
        let mut list = scroll(format!("peripheral-dma-{scope}-{adding}"))
            .gap_4()
            .child(table);
        if !adding && !rows.is_empty() {
            let (owner, index) = rows[selected];
            list = list.child(self.dma_fields(owner, index, cx));
        }
        col().flex_1().min_h_0().gap_4().child(bar).child(list)
    }

    pub fn dma_add(&self, p: &V, route: V, cx: &mut Cx) -> Stateful<Div> {
        let id = txt(&p["instance"]);
        let mut rows = arr(&p["dma"]).to_vec();
        let request = txt(&route["request"]);
        let label = format!(
            "＋  {}   →   {}",
            if id.starts_with("I2S") {
                request.replacen("SPI", "I2S", 1)
            } else {
                request.to_string()
            },
            txt(&route["stream"])
        );
        let key = format!("add-{id}-{label}");
        rows.push(route);
        self.button(
            key,
            label,
            false,
            Action::Request(
                "set-peripheral-config",
                json!({"instance":id,"patch":{"dma":rows}}),
            ),
            cx,
        )
        .justify_start()
    }

    pub fn dma_fields(&self, p: &V, i: usize, cx: &mut Cx) -> Div {
        let d = &p["dma"][i];
        let id = txt(&p["instance"]);
        let memory = id == "MEMTOMEM";
        let sdio = id == "SDIO";
        let camera = id == "DCMI";
        let req = txt(&d["request"]);
        let mut header = row()
            .child(title(
                if memory { "Memory to Memory" } else { req }.to_owned(),
            ))
            .child(note(show(&d["stream"])))
            .child(gap());
        if self.id == "DMA" && !memory {
            header = header.child(self.button(
                "dma-owner",
                format!("{id} →"),
                false,
                Action::Dma(id.to_owned()),
                cx,
            ));
        }
        let mut content = card().flex_shrink_0().child(header);
        let mut fields = vec![
            ("mode", json!(["normal", "circular"])),
            ("memInc", json!([true, false])),
            ("periphInc", json!([false, true])),
        ];
        if memory {
            fields.retain(|(key, _)| *key != "mode");
            for name in ["memDataWidth", "periphDataWidth"] {
                fields.push((name, json!(["byte", "halfword", "word"])));
            }
        } else if req == "ADC1" && p["busDma"]["width"].is_string() {
            fields.retain(|(key, _)| *key != "periphInc");
            content = content.child(note(if p["busDma"]["width"] == "word" {
                "Shared ADC data · Word (32-bit)"
            } else {
                "Shared ADC data · Half-word (16-bit)"
            }));
        } else if sdio || camera {
            fields.retain(|(key, _)| *key != "periphInc");
            if sdio && txt(&d["stream"]).contains("Stream") {
                fields[0].1 = json!(["normal", "circular", "peripheral"]);
            }
            content = content.child(note("Peripheral / Memory · Word (32-bit)"));
        } else if !req.starts_with("DCMI") {
            for name in ["memDataWidth", "periphDataWidth"] {
                fields.push((name, json!(["byte", "halfword", "word"])));
            }
        }
        if txt(&d["stream"]).contains("Stream") {
            if !memory {
                fields.push(("useFifo", json!([false, true])));
                if !sdio {
                    fields.push(("buffer", json!([])));
                }
                fields.push(("doubleBuffer", json!([false, true])));
                if d["doubleBuffer"] == true {
                    fields.retain(|(key, _)| *key != "mode");
                    content = content.child(note("Double buffer · Circular mode"));
                }
            }
            if memory || d["useFifo"] == true {
                fields.push((
                    "fifoThreshold",
                    json!(["full", "threeQuarter", "half", "quarter"]),
                ));
                for key in ["periphBurst", "memBurst"] {
                    fields.push((key, json!(["single", "inc4", "inc8", "inc16"])))
                }
            }
        }
        if d["doubleBuffer"] == true && !memory {
            fields.push(("buffer2", json!([])));
        }
        for (key, values) in fields {
            let mut rows = p["dma"].clone();
            if matches!(key, "buffer" | "buffer2") {
                rows[i][key] = json!(if d[key].is_null() {
                    String::new()
                } else {
                    show(&d[key])
                });
            } else if rows[i][key].is_null() {
                rows[i][key] = values[0].clone()
            }
            let label = match key {
                "stream" => "Channel / Stream",
                "buffer" => "Buffer Address",
                "buffer2" => "Buffer 2 Address",
                "doubleBuffer" => "Double Buffer",
                "periphInc" if memory => "Source Increment",
                "memInc" if memory => "Destination Increment",
                "periphDataWidth" if memory => "Source Data Width",
                "memDataWidth" if memory => "Destination Data Width",
                _ => "",
            };
            let label = if label.is_empty() {
                peripherals::label(key)
            } else {
                label.to_owned()
            };
            content = content.child(self.field(
                &label,
                rows[i][key].clone(),
                choices(values),
                "set-peripheral-config",
                json!({"instance":id,"patch":{"dma":rows}}),
                &format!("/patch/dma/{i}/{key}"),
                cx,
            ));
            if matches!(key, "buffer" | "buffer2") {
                content = content.child(note(if sdio {
                    "Blank = pass buffer2 to the SDIO prepare function"
                } else {
                    "Blank = generated default · e.g. 0x20001000"
                }));
            }
        }
        content
    }
    pub fn clock(&self, cx: &mut Cx) -> Div {
        let c = &self.state["clock"];
        let mut panel = scroll("clock")
            .p_5()
            .child(
                row()
                    .child(title("时钟配置"))
                    .child(gap())
                    .child(self.button(
                        "resetClock",
                        "恢复自动计算",
                        false,
                        Action::Request("set-clock", V::Null),
                        cx,
                    )),
            )
            .child(clock::diagram(&self.state));
        let mut target = card().child(title("Clock Targets")).child(self.field(
            "Target HCLK (Hz)",
            c["hclk"].clone(),
            vec![],
            "target-hclk",
            json!({"hz":c["hclk"]}),
            "/hz",
            cx,
        ));
        if self.state["rcc"]["hse"] != "off" {
            target = target.child(self.field(
                "HSE (Hz)",
                c["hseHz"].clone(),
                vec![],
                "set-hse-frequency",
                json!({"freqHz":c["hseHz"]}),
                "/freqHz",
                cx,
            ))
        }
        for d in arr(&self.state["diagnostics"]) {
            if txt(&d["code"]).contains("CLOCK") || txt(&d["code"]).contains("PLL") {
                target = target.child(note(show(&d["message"])).text_color(rgb(0xb95618)))
            }
        }
        let fields = clock::fields(&self.state);
        let mut overrides = self.state["clockOverrides"].clone();
        for (key, _, v, _) in &fields {
            overrides[*key] = v.clone()
        }
        let mut pll = card().child(title("System Clock & Buses"));
        let mut sinks = card().child(title("Peripheral Clocks"));
        let rtc = &self.state["objectConfigs"]["RTC"];
        if !txt(&rtc["mode"]).is_empty() && rtc["mode"] != "Disabled" {
            let profile = &self.state["nativeClock"];
            let opts = if profile["lsePin"] == true {
                json!(["lse", "lsi", "hse"])
            } else {
                json!(["lsi", "hse"])
            };
            sinks=sinks.child(self.field("RTC Source",profile["rtcSource"].clone(),choices(opts),"set-peripheral",
              json!({"instance":"RTC","mode":rtc["mode"],"params":{"clockSource":profile["rtcSource"]}}),"/params/clockSource",cx))
        }
        for (is_branch, items) in [(false, fields), (true, branches::fields(&self.state))] {
            for (key, label, value, opts) in items {
                let mut patch = overrides.clone();
                patch[key] = value.clone();
                let field = self.field(
                    label,
                    value,
                    opts,
                    "set-clock",
                    patch,
                    &format!("/{key}"),
                    cx,
                );
                if is_branch {
                    sinks = sinks.child(field)
                } else {
                    pll = pll.child(field)
                }
            }
        }
        let mut rcc = card().child(title("Oscillators & Clock Output"));
        for (key, label, value, opts) in branches::rcc(&self.state) {
            rcc = rcc.child(self.field(
                label,
                value.clone(),
                opts,
                "set-rcc",
                json!({(key):value}),
                &format!("/{key}"),
                cx,
            ))
        }
        panel = panel.child(
            row()
                .items_start()
                .flex_shrink_0()
                .child(col().flex_1().min_w_0().child(target).child(pll))
                .child(col().flex_1().min_w_0().child(sinks).child(rcc)),
        );
        col().flex_1().min_h_0().child(panel)
    }
}

impl Edit {
    pub fn inline_field(&self) -> bool {
        if self.op == "system-change" {
            return self.values.is_empty() && self.anchor.get().is_some();
        }
        if self.op == "constant-draft" || self.path.starts_with("/patch/constants/") {
            return self.anchor.get().is_some();
        }
        self.is_num
            && self.values.is_empty()
            && self.anchor.get().is_some()
            && matches!(
                self.op,
                "adc-change"
                    | "dac-change"
                    | "timer-change"
                    | "can-change"
                    | "i2c-change"
                    | "spi-change"
                    | "rtc-change"
                    | "watchdog-change"
                    | "crc-change"
            )
    }
}
