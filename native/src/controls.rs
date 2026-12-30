use super::*;

pub struct ToolbarTip(pub String);
impl Render for ToolbarTip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .px_3()
            .py_2()
            .bg(rgb(WHITE))
            .border_1()
            .border_color(rgb(LINE))
            .rounded_md()
            .shadow_md()
            .text_size(px(12.))
            .text_color(rgb(INK))
            .child(self.0.clone())
    }
}
struct Tip(String);
impl Render for Tip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        card().max_w(px(320.)).shadow_md().child(self.0.clone())
    }
}

use super::serial::hint;

pub fn system_label(field: &V) -> Stateful<Div> {
    let hint = show(&field["hint"]);
    row()
        .gap_1()
        .child(show(&field["label"]))
        .child(note("ⓘ").text_color(rgb(BLUE)))
        .id(SharedString::from(format!(
            "system-help-{}",
            show(&field["label"])
        )))
        .tooltip(move |_, cx| cx.new(|_| Tip(hint.clone())).into())
}

pub fn parameter_card(name: impl Into<SharedString>, detail: &str) -> Div {
    card()
        .rounded(px(14.))
        .text_color(rgb(0x15294a))
        .px(px(18.))
        .pt_0()
        .pb(px(22.))
        .gap(px(12.5))
        .min_w_0()
        .flex_shrink_0()
        .child(
            row()
                .h(px(52.))
                .flex_shrink_0()
                .mb(px(3.))
                .border_b_1()
                .border_color(rgb(LINE))
                .child(div().w(px(3.)).h(px(16.)).rounded_full().bg(rgb(BLUE)))
                .child(title(name).text_size(px(15.)))
                .child(gap())
                .child(note(detail.to_owned())),
        )
}
impl HiCode {
    pub fn parameter_field(
        &self,
        f: &V,
        op: &'static str,
        index: Option<usize>,
        cx: &mut Cx,
    ) -> Div {
        let key = txt(&f["key"]);
        let help_id = f["helpId"].as_str().unwrap_or(key);
        let label = show(&f["label"]);
        let mut entry = if op == "system-change" {
            col()
        } else {
            col().gap(px(6.)).child(
                row()
                    .h(px(19.5))
                    .line_height(px(19.5))
                    .text_color(rgb(0x455d82))
                    .gap_1()
                    .text_size(px(13.))
                    .font_weight(FontWeight::MEDIUM)
                    .child(label.clone())
                    .when(!key.is_empty(), |s| {
                        s.child(note("ⓘ").text_color(rgb(MUTED)))
                    })
                    .id(SharedString::from(format!("help-{op}-{help_id}-{label}")))
                    .tooltip({
                        let tip = f["hint"].as_str().unwrap_or_else(|| hint(key)).to_owned();
                        move |_, cx| cx.new(|_| Tip(tip.clone())).into()
                    }),
            )
        };
        if f["disabled"] == true || (key == "dmaAccessMode" && arr(&f["options"]).len() == 1) {
            return entry.child(
                row()
                    .h(px(35.))
                    .px(px(10.))
                    .rounded(px(8.))
                    .border_1()
                    .border_color(rgb(LINE))
                    .bg(rgb(BG))
                    .text_color(rgb(MUTED))
                    .child(show(&f["value"]))
                    .child(gap())
                    .child(icon("down", 14.)),
            );
        }
        if key.is_empty() && op == "spi-change" && label == "Actual Baud Rate" {
            return entry.child(
                col()
                    .h(px(48.5))
                    .items_center()
                    .gap_2()
                    .child(
                        div()
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(rgb(BLUE))
                            .child(show(&f["value"])),
                    )
                    .child(note(show(&f["hint"]))),
            );
        }
        if key.is_empty() {
            entry = entry.child(
                row()
                    .h(px(36.))
                    .px_3()
                    .bg(rgb(BG))
                    .rounded_md()
                    .text_color(rgb(if f["bad"] == true { 0xc34334 } else { BLUE }))
                    .child(show(&f["value"])),
            );
        } else {
            let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
            let capture = anchor.clone();
            let values = arr(&f["options"])
                .iter()
                .map(|opt| opt["text"].clone())
                .collect::<Vec<_>>();
            let dropdown = !values.is_empty();
            let value = show(&f["value"]);
            let edit = Edit {
                anchor,
                label,
                input: value.clone(),
                values,
                op,
                payload: if op == "usb-edit" {
                    json!({"id":self.id,"key":key,"value":f["value"]})
                } else {
                    json!({"instance":self.id,"key":key,"value":f["value"],"index":index})
                },
                path: "/value".into(),
                is_num: !dropdown && f["textInput"] != true,
                bounds: f["min"].as_u64().zip(f["max"].as_u64()),
            };
            let mut control = self
                .button(format!("{op}-{key}"), value, false, Action::Edit(edit), cx)
                .justify_start()
                .w_full()
                .min_w_0()
                .h(px(35.))
                .rounded(px(8.))
                .px(px(10.))
                .text_color(rgb(0x172741))
                .border_1()
                .border_color(rgb(0xd7e0ee));
            if dropdown {
                control = control.child(gap()).child(icon("down", 14.))
            }
            let mut line = row().gap_0().child(
                div()
                    .flex_1()
                    .min_w_0()
                    .on_children_prepainted(move |bounds, _, _| capture.set(bounds.last().copied()))
                    .child(control),
            );
            if op == "watchdog-change" && matches!(key, "window" | "reload" | "counter") {
                if let Some(value) = f["value"].as_u64() {
                    line = line.child(note(format!("0x{value:X}")).ml_2());
                }
            }
            if key == "baudRate" {
                let mut steps = col().gap_0();
                for (id, delta, text) in [("inc", 100, "▲"), ("dec", -100, "▼")] {
                    let next =
                        (f["value"].as_i64().unwrap_or(115200) + delta).clamp(1200, 10500000);
                    steps = steps.child(
                        self.button(
                            format!("baud{id}"),
                            text,
                            false,
                            Action::Request(
                                "serial-change",
                                json!({"instance":self.id,"key":key,"value":next}),
                            ),
                            cx,
                        )
                        .w(px(28.))
                        .h(px(18.))
                        .text_size(px(9.))
                        .rounded_sm()
                        .border_1()
                        .border_color(rgb(LINE))
                        .px_0()
                        .bg(rgb(BG))
                        .line_height(px(16.)),
                    )
                }
                line = line.child(steps).child(note("Bits/s").ml_1())
            }
            entry = entry.child(line)
        }
        entry
    }
    pub fn spl_options(&self, fields: &[V], op: &'static str, wide: bool, cx: &mut Cx) -> Div {
        let key = format!("spl:{}", self.id);
        let (open, t) = self.group_state(&key);
        let mut section = col().gap_0().flex_shrink_0().child(
            self.button(
                key.clone(),
                "Advanced SPL Settings",
                false,
                Action::Group(key),
                cx,
            )
            .w_full()
            .h(px(42.))
            .justify_start()
            .bg(rgb(WHITE))
            .border_1()
            .border_color(rgb(LINE))
            .child(gap())
            .child(icon(if open { "minus" } else { "plus" }, 14.)),
        );
        if t > 0. {
            let body = self.field_card("Standard Peripheral Library", fields, op, wide, cx);
            let mut frame = div().overflow_hidden().flex_shrink_0().opacity(t);
            if t < 1. {
                frame = frame.h(px((90.
                    + fields.len().div_ceil(if wide { 2 } else { 1 }) as f32 * 76.)
                    * t));
            }
            section = section.child(frame.child(body));
        }
        section
    }
    pub fn field_card(
        &self,
        title: &str,
        fields: &[V],
        op: &'static str,
        wide: bool,
        cx: &mut Cx,
    ) -> Div {
        let count = fields.len();
        let detail = format!("{count:02} field{}", if count == 1 { "" } else { "s" });
        let mut card = parameter_card(title.to_owned(), &detail);
        let cols = if wide && count > 1 { 2 } else { 1 };
        for chunk in fields.chunks(cols) {
            let mut line = div().flex().gap(px(20.)).min_w_0().flex_shrink_0();
            for i in 0..cols {
                let mut cell = div().flex_1().min_w_0();
                if let Some(f) = chunk.get(i) {
                    cell = cell.child(self.parameter_field(f, op, None, cx));
                }
                line = line.child(cell);
            }
            card = card.child(line);
        }
        card
    }

    pub fn parameter_group(
        &self,
        name: impl Into<SharedString>,
        rows: &V,
        op: &'static str,
        cx: &mut Cx,
    ) -> Div {
        let mut panel = parameter_card(name, "");
        for f in arr(rows) {
            panel = panel.child(self.parameter_field(f, op, None, cx));
        }
        panel
    }

    pub fn parameter_columns(
        &self,
        page: &V,
        op: &'static str,
        pane: usize,
        wide: bool,
        cx: &mut Cx,
    ) -> Div {
        let groups = arr(page);
        let mut left = col().min_w_0().gap_4();
        let mut right = col().min_w_0().gap_4();
        for (i, group) in groups.iter().enumerate() {
            let panel = self.parameter_group(show(&group["title"]), &group["fields"], op, cx);
            if wide && i % 2 == 1 {
                right = right.child(panel);
            } else {
                left = left.child(panel);
            }
        }
        let layout = if wide && groups.len() > 1 {
            div()
                .flex()
                .gap_4()
                .min_w_0()
                .flex_shrink_0()
                .child(left.flex_1())
                .child(right.flex_1())
        } else {
            left.flex_shrink_0()
        };
        col()
            .flex_1()
            .min_h_0()
            .child(scroll(format!("{op}-{pane}")).child(layout))
    }
}
