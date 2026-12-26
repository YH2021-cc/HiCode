use super::*;

struct Hint(String);
impl Render for Hint {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        card().max_w(px(350.)).shadow_md().child(self.0.clone())
    }
}
impl HiCode {
    pub fn usb_view(&self, pages: &[V], cx: &mut Cx) -> Div {
        let index = self.usb.0.min(pages.len() - 1);
        let y = Self::tween(self.usb.2, self.usb.1, index as f32);
        let mut nav = col().relative().gap_0().child(
            div()
                .absolute()
                .top(px(y * 38.))
                .h(px(38.))
                .w_full()
                .bg(rgb(TINT))
                .rounded_md()
                .border_l_2()
                .border_color(rgb(BLUE)),
        );
        for (i, p) in pages.iter().enumerate() {
            nav = nav.child(
                self.button(
                    format!("usb{i}"),
                    if i == 0 {
                        "Hardware".to_owned()
                    } else {
                        show(&p["label"])
                    },
                    i == index,
                    Action::Usb(i),
                    cx,
                )
                .bg(transparent_black())
                .justify_start()
                .h(px(38.))
                .w_full()
                .text_size(px(13.)),
            );
        }
        let page = &pages[index];
        let mut panel = scroll(format!("usb-{}-{index}", self.id))
            .p_4()
            .bg(rgb(WHITE))
            .rounded_lg()
            .min_w_0()
            .border_1()
            .border_color(rgb(LINE));
        for (i, r) in arr(&page["rows"]).iter().enumerate() {
            let label = show(&r["label"]);
            if let Some(facts) = r["facts"].as_array() {
                let mut strip = row();
                for pair in facts {
                    strip = strip.child(
                        col()
                            .flex_1()
                            .p_3()
                            .bg(rgb(BG))
                            .rounded_md()
                            .child(note(show(&pair[0])))
                            .child(div().text_color(rgb(BLUE)).child(show(&pair[1]))),
                    )
                }
                panel = panel.child(strip);
            } else if let Some(t) = r["title"].as_str() {
                panel = panel.child(
                    row()
                        .mt_2()
                        .pb_2()
                        .border_b_1()
                        .border_color(rgb(LINE))
                        .child(div().w(px(3.)).h(px(17.)).bg(rgb(BLUE)).rounded_full())
                        .child(title(t.to_owned())),
                )
            } else if let Some(code) = r["code"].as_str() {
                let snippet = code.to_owned();
                panel = panel.child(
                    col()
                        .p_3()
                        .rounded_lg()
                        .bg(rgb(BG))
                        .child(
                            row().child(note("C · 标准库示例")).child(gap()).child(
                                row()
                                    .id("usb-copy")
                                    .cursor_pointer()
                                    .text_color(rgb(BLUE))
                                    .px_2()
                                    .rounded_md()
                                    .hover(|s| s.bg(rgb(TINT)))
                                    .active(|s| s.opacity(0.7))
                                    .child("复制代码")
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        cx.write_to_clipboard(ClipboardItem::new_string(
                                            snippet.clone(),
                                        ));
                                        this.status = "示例代码已复制".into();
                                        cx.notify()
                                    })),
                            ),
                        )
                        .child(
                            div()
                                .font_family("Consolas")
                                .text_size(px(13.))
                                .child(code.to_owned()),
                        ),
                )
            } else if let Some(t) = r["body"].as_str() {
                panel = panel.child(div().line_height(px(23.)).child(t.to_owned()))
            } else if let Some(cells) = r["cells"].as_array() {
                let mut line = row().p_2().bg(rgb(if i % 2 == 1 { BG } else { WHITE }));
                for c in cells {
                    line = line.child(div().flex_1().child(show(c)))
                }
                panel = panel.child(line)
            } else {
                let tip = txt(&r["tip"]).to_owned();
                let field = if r["key"].is_string() {
                    self.field(
                        &label,
                        r["value"].clone(),
                        arr(&r["values"]).to_vec(),
                        "usb-edit",
                        json!({"id":self.id,"key":r["key"],"value":r["value"]}),
                        "/value",
                        cx,
                    )
                } else {
                    row()
                        .px_2()
                        .min_h(px(42.))
                        .child(div().w(px(210.)).child(label))
                        .child(
                            div()
                                .flex_1()
                                .text_color(rgb(if r["bad"] == true { 0xc93d32 } else { BLUE }))
                                .child(show(&r["value"])),
                        )
                };
                if tip.is_empty() || self.edit.is_some() {
                    panel = panel.child(field)
                } else {
                    panel = panel.child(
                        field
                            .id(("usb-tip", i))
                            .tooltip(move |_, cx| cx.new(|_| Hint(tip.clone())).into()),
                    )
                }
            }
        }
        div()
            .flex()
            .gap_3()
            .flex_1()
            .min_h_0()
            .child(
                scroll("usb-nav")
                    .flex_none()
                    .w(px(218.))
                    .bg(rgb(WHITE))
                    .rounded_lg()
                    .p_2()
                    .child(nav),
            )
            .child(panel)
    }
}
