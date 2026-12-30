use super::*;
fn limits(s: &V) -> (u32, u32) {
    if s["project"]["family"] == "STM32F0" {
        return (3, 0);
    }
    let group = s["nvic"]["priorityGroup"].as_u64().unwrap_or(4).min(4);
    ((1u32 << group) - 1, (1u32 << (4 - group)) - 1)
}

const OP: &str = "nvic-change";
#[derive(Clone)]
pub enum Event {
    Sort(u8),
}
#[derive(Default)]
pub struct View {
    pub search: String,
    pub focus: bool,
    pub filter: String,
    sort: u8,
    motion: Option<(String, Instant)>,
}
impl View {
    pub fn apply(&mut self, event: Event) {
        match event {
            Event::Sort(i) => {
                self.sort = if self.sort == i { 0 } else { i };
                self.mark(format!("sort{i}"))
            }
        }
    }
    pub fn mark(&mut self, k: String) {
        self.motion = Some((k, Instant::now()))
    }
    pub fn moving(&self) -> bool {
        self.motion
            .as_ref()
            .is_some_and(|(_, t)| t.elapsed().as_millis() < 320)
    }
}

fn enabled(row: &V) -> bool {
    row["core"] == true || row["enabled"] == true || row["forced"] == true
}
fn cell(w: f32) -> Div {
    row().w(px(w)).flex_shrink_0().justify_center()
}
fn label(s: &str, w: f32) -> Div {
    cell(w).child(note(s.to_owned()).font_weight(FontWeight::SEMIBOLD))
}
fn edit(irq: &str, key: &str, value: V) -> Action {
    Action::Request(OP, json!({"irq":irq,"key":key,"value":value}))
}

impl HiCode {
    fn check(&self, k: String, value: bool, action: Option<Action>, cx: &mut Cx) -> Div {
        let t = self
            .irq_view
            .motion
            .as_ref()
            .filter(|(name, _)| name == &k)
            .map(|(_, t)| art::switch(t.elapsed().as_secs_f32()))
            .unwrap_or(1.);
        let mark = row()
            .size(px(18.))
            .justify_center()
            .border_1()
            .rounded_sm()
            .border_color(rgb(if value { BLUE } else { 0xbbc9df }))
            .bg(rgb(if value { BLUE } else { WHITE }))
            .children(value.then(|| icon("check", 14. * t).text_color(rgb(WHITE))));
        let Some(a) = action else {
            return row().opacity(0.55).child(mark);
        };
        row().child(
            self.button(
                format!("irq-check-{k}"),
                "",
                false,
                Action::IrqCheck(k, Box::new(a)),
                cx,
            )
            .w(px(30.))
            .h(px(30.))
            .px_0()
            .gap_0()
            .bg(transparent_black())
            .child(mark),
        )
    }
    fn irq_choice(&self, key: &str, value: V, values: Vec<V>, payload: V, cx: &mut Cx) -> Div {
        let anchor = std::rc::Rc::new(std::cell::Cell::new(None));
        let capture = anchor.clone();
        let dropdown = Edit {
            anchor,
            label: key.to_owned(),
            input: show(&value),
            values,
            op: if key == "show" { "vector-filter" } else { OP },
            payload,
            path: "/value".into(),
            is_num: false,
            bounds: None,
        };
        div()
            .min_w_0()
            .w_full()
            .on_children_prepainted(move |b, _, _| capture.set(b.last().copied()))
            .child(
                self.button(
                    format!("irq-choice-{key}"),
                    show(&value),
                    false,
                    Action::Edit(dropdown),
                    cx,
                )
                .w_full()
                .border_1()
                .border_color(rgb(LINE))
                .justify_start()
                .gap_1()
                .child(gap())
                .child(icon("down", 14.)),
            )
    }
    fn priority_control(
        &self,
        r: &V,
        key: &str,
        max: u32,
        on: bool,
        uses_rtos: bool,
        cx: &mut Cx,
    ) -> Div {
        let irq = txt(&r["irq"]);
        let current = r[key].as_u64().unwrap_or(0).min(max as u64);
        if !on || max == 0 {
            return row()
                .w_full()
                .px_3()
                .h(px(34.))
                .rounded_md()
                .bg(rgb(BG))
                .border_1()
                .border_color(rgb(LINE))
                .child(note(current.to_string()))
                .child(gap())
                .child(icon("down", 13.));
        }
        let min = if key == "preempt" && uses_rtos { 5 } else { 0 };
        self.irq_choice(
            &format!("{irq}-{key}"),
            json!(current),
            (min..=max).map(|n| json!(n)).collect(),
            json!({"irq":irq,"key":key,"value":current}),
            cx,
        )
    }

    pub(super) fn rtc_alarm_priority(&self, cx: &mut Cx) -> Option<Div> {
        let family = txt(&self.state["project"]["family"]);
        let irq = match family {
            "STM32F0" => "RTC_IRQn",
            "STM32F1" => "RTCAlarm_IRQn",
            _ => "RTC_Alarm_IRQn",
        };
        let vector = arr(&self.state["nativeVectors"])
            .iter()
            .find(|v| v["irq"] == irq)?;
        let (pre, sub) = limits(&self.state);
        let uses = pre >= 5
            && self.state["project"]["middlewareConfig"]["freertos"]["enabled"] == true
            && self.state["nvic"]["usesRtos"][irq] == true;
        let mut fields = row().gap_4();
        for (label, key, max) in [("Preemption", "preempt", pre), ("Sub Priority", "sub", sub)] {
            if key == "sub" && family == "STM32F0" {
                continue;
            }
            fields = fields.child(
                col()
                    .flex_1()
                    .min_w_0()
                    .child(note(label))
                    .child(self.priority_control(vector, key, max, enabled(vector), uses, cx)),
            );
        }
        Some(controls::parameter_card("Interrupt Priority", irq).child(fields))
    }
    fn vector_row(
        &self,
        r: &V,
        only: Option<&str>,
        code: bool,
        rtos: bool,
        f0: bool,
        cx: &mut Cx,
    ) -> Div {
        let n = &self.state["nvic"];
        let irq = txt(&r["irq"]);
        let source = only.filter(|_| r["activeSources"].is_array());
        let on = source.map_or_else(
            || enabled(r),
            |id| arr(&r["activeSources"]).iter().any(|s| s == id),
        );
        let core = r["core"] == true;
        let fixed = r["fixed"] == true;
        let init = !core
            && irq != "SysTick_IRQn"
            && arr(&r["owners"]).iter().any(|v| !txt(v).starts_with("__"));
        let mut detail = irq.to_owned();
        for req in arr(&r["requests"]) {
            if only.is_none_or(|owner| req["owner"] == owner) {
                detail.push_str(" · ");
                detail.push_str(txt(&req["name"]));
            }
        }
        let scoped = only.is_some() && !rtos;
        let mut line = row()
            .px_3()
            .py_2()
            .flex_shrink_0()
            .min_w(px(if rtos || code { 772. } else { 608. }))
            .bg(rgb(if on { 0xf6f9ff } else { WHITE }))
            .border_b_1()
            .border_color(rgb(LINE))
            .child(
                col()
                    .gap_0()
                    .flex_1()
                    .min_w_0()
                    .child(show(&r["name"]))
                    .child(note(detail)),
            );
        let check = |key: &str, value: bool, editable: bool, w: f32, cx: &mut Cx| {
            cell(w).child(self.check(
                format!("{irq}-{key}"),
                value,
                editable.then(|| match source {
                    Some(id) if key == "enabled" => {
                        Action::Request(OP, json!({"irq":irq,"key":key,"value":!value,"source":id}))
                    }
                    _ => edit(irq, key, json!(!value)),
                }),
                cx,
            ))
        };
        if code {
            let in_init = n["initEnabled"][irq] != false;
            return line
                .child(check("initEnabled", in_init, init, 165., cx))
                .child(check(
                    "handlers",
                    n["handlers"][irq] != false,
                    !core && irq != "SysTick_IRQn",
                    168.,
                    cx,
                ))
                .child(check(
                    "sequence",
                    arr(&n["order"]).iter().any(|i| i == irq),
                    init && in_init,
                    114.,
                    cx,
                ));
        }
        line = line.child(check(
            "enabled",
            on,
            !core && !fixed && r["forced"] != true,
            if scoped { 84. } else { 64. },
            cx,
        ));
        let (a, b) = limits(&self.state);
        let uses = rtos && a >= 5 && n["usesRtos"][irq] == true;
        for (key, max, width) in [
            ("preempt", a, if scoped { 198. } else { 144. }),
            ("sub", b, if scoped { 198. } else { 110. }),
        ] {
            if key == "sub" && f0 {
                continue;
            }
            let c = cell(width).when(scoped, |s| s.px(px(26.)));
            line = line.child(if fixed {
                c.child(note("—"))
            } else {
                c.child(self.priority_control(r, key, max, on, uses, cx))
            });
        }
        if rtos {
            line = line.child(check("usesRtos", uses, on && init && a >= 5, 166., cx))
        }
        line
    }

    pub fn vectors(&self, only: Option<&str>, cx: &mut Cx) -> Div {
        let n = &self.state["nvic"];
        let v = &self.irq_view;
        let code = only.is_none() && self.tab == 1;
        let f0 = self.state["project"]["family"] == "STM32F0";
        let rtos = !f0 && self.state["project"]["middlewareConfig"]["freertos"]["enabled"] == true;
        let query = v.search.trim().to_lowercase();
        let mut rows: Vec<_> = arr(&self.state["nativeVectors"])
            .iter()
            .filter(|r| {
                let owners = arr(&r["owners"]);
                if let Some(scope) = only {
                    return owners.iter().any(|s| s == scope);
                }
                if !query.is_empty()
                    && !format!("{} {}", txt(&r["name"]), txt(&r["irq"]))
                        .to_lowercase()
                        .contains(&query)
                    && !arr(&r["requests"])
                        .iter()
                        .any(|q| txt(&q["name"]).to_lowercase().contains(&query))
                {
                    return false;
                }
                if code || v.filter == "enabled interrupts" {
                    return enabled(r);
                }
                v.filter == "all interrupts" || r["core"] == true || !owners.is_empty()
            })
            .collect();
        if only.is_none() {
            match v.sort {
                1 => rows.sort_by_key(|r| {
                    (
                        r["preempt"].as_u64(),
                        r["sub"].as_u64(),
                        txt(&r["irq"]).to_string(),
                    )
                }),
                2 => rows.sort_by_key(|r| txt(&r["name"]).to_lowercase()),
                _ => (),
            }
        }
        let mut body = col().flex_1().min_h_0().min_w_0();
        if only.is_none() {
            let mut tabs = row()
                .relative()
                .p_1()
                .gap_0()
                .bg(rgb(WHITE))
                .rounded_lg()
                .flex_shrink_0()
                .child(
                    div()
                        .absolute()
                        .top(px(4.))
                        .left(px(4.
                            + Self::tween(self.tab_start, self.tab_from, self.tab as f32)
                                * 154.))
                        .w(px(154.))
                        .h(px(34.))
                        .bg(rgb(TINT))
                        .rounded_md(),
                );
            for (i, name) in ["NVIC", "Code generation"].into_iter().enumerate() {
                tabs = tabs.child(
                    self.button(
                        format!("nvic-tab-{i}"),
                        name,
                        self.tab == i,
                        Action::Tab(i),
                        cx,
                    )
                    .w(px(154.))
                    .bg(transparent_black()),
                )
            }
            body = body.child(tabs);
            let mut tools = card().p_3().flex_shrink_0();
            if !code {
                let group = n["priorityGroup"].as_u64().unwrap_or(4).min(4);
                let mut bar = row().flex_wrap().child("Priority Group");
                if f0 {
                    bar = bar.child(note("2 bits for pre-emption priority"))
                } else {
                    if !rtos {
                        bar = bar.child(div().w(px(92.)).child(self.irq_choice(
                            "priorityGroup",
                            json!(group),
                            (0..=4).map(|g| json!(g)).collect(),
                            json!({"key":"priorityGroup","value":group}),
                            cx,
                        )))
                    }
                    bar = bar.child(note(format!(
                        "{group} bits for pre-emption priority, {} bits for subpriority",
                        4 - group
                    )))
                }
                tools = tools.child(bar)
            }
            let mut filter = row().flex_wrap().child(
                self.textbox(Target::Irq, "Search interrupts", cx)
                    .min_w(px(160.))
                    .flex_1(),
            );
            if !code {
                let current = if v.filter.is_empty() {
                    "available interrupts"
                } else {
                    &v.filter
                };
                filter = filter
                    .child(note("Show"))
                    .child(div().w(px(206.)).child(self.irq_choice(
                        "show",
                        json!(current),
                        vec![
                            json!("available interrupts"),
                            json!("enabled interrupts"),
                            json!("all interrupts"),
                        ],
                        V::Null,
                        cx,
                    )))
            }
            tools = tools.child(filter.child(note(format!(
                "{} interrupt{}",
                rows.len(),
                if rows.len() == 1 { "" } else { "s" }
            ))));
            if !code {
                let force = n["forceDma"] == true;
                let mut bar = row().gap_3().flex_wrap().text_size(px(13.)).child(
                    row()
                        .gap_1()
                        .child(self.check(
                            "force".into(),
                            force,
                            Some(edit("", "forceDma", json!(!force))),
                            cx,
                        ))
                        .child("Force DMA channels Interrupts"),
                );
                for (i, name) in [
                    (
                        1,
                        if f0 {
                            "Sort by Preemption Priority"
                        } else {
                            "Sort by Preemption Priority and Sub Priority"
                        },
                    ),
                    (2, "Sort by interrupt name"),
                ] {
                    bar = bar.child(
                        row()
                            .gap_1()
                            .child(self.check(
                                format!("sort{i}"),
                                v.sort == i,
                                Some(Action::IrqView(Event::Sort(i))),
                                cx,
                            ))
                            .child(name),
                    )
                }
                tools = tools.child(bar)
            }
            body = body.child(tools)
        }
        let scoped = only.is_some() && !rtos;
        let mut heading = row()
            .px_3()
            .py_3()
            .bg(rgb(BG))
            .flex_shrink_0()
            .min_w(px(if rtos || code { 772. } else { 608. }))
            .child(
                div()
                    .flex_1()
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(if code {
                        "Enabled interrupt table"
                    } else {
                        "NVIC Interrupt Table"
                    }),
            );
        if code {
            heading = heading
                .child(label("Generate Enable in Init", 165.))
                .child(label("Generate IRQ handler", 168.))
                .child(label("Init sequence", 114.))
        } else {
            heading = heading
                .child(label("Enable", if scoped { 84. } else { 64. }))
                .child(label(
                    "Preemption Priority",
                    if scoped { 198. } else { 144. },
                ));
            if !f0 {
                heading = heading.child(label("Sub Priority", if scoped { 198. } else { 110. }))
            }
            if rtos {
                heading = heading.child(label("Uses FreeRTOS functions", 166.))
            }
        }
        let visible_rows = rows.len().max(1);
        let mut list = scroll(format!(
            "vector-list-{}-{}-{}-{}",
            self.id, code, query, v.filter
        ))
        .overflow_x_scroll()
        .bg(rgb(WHITE))
        .gap_0()
        .rounded_lg()
        .border_1()
        .border_color(rgb(LINE))
        .child(heading);
        if rows.is_empty() {
            list = list.child(note("No matching interrupts").p_4())
        }
        for r in rows {
            list = list.child(self.vector_row(r, only, code, rtos, f0, cx))
        }
        let order = arr(&n["order"]);
        if code && !order.is_empty() {
            list = list.child(title("Interrupt unmasking order").m_3());
            for (i, irq) in order.iter().enumerate() {
                if !arr(&self.state["nativeVectors"])
                    .iter()
                    .any(|r| r["irq"] == *irq && enabled(r))
                {
                    continue;
                }
                let mut bar = row()
                    .px_3()
                    .py_1()
                    .flex_shrink_0()
                    .child(note((i + 1).to_string()))
                    .child(show(irq))
                    .child(gap());
                for (delta, name) in [(-1, "Move up"), (1, "Move down")] {
                    if (0..order.len() as i32).contains(&(i as i32 + delta)) {
                        bar = bar.child(self.button(
                            format!("move-{i}-{delta}"),
                            name,
                            false,
                            edit(txt(irq), "move", json!(delta)),
                            cx,
                        ))
                    }
                }
                list = list.child(bar)
            }
        }
        if only.is_some() {
            list = list
                .flex_grow(0.)
                .flex_basis(px(46. + visible_rows as f32 * 57.));
        }
        body.child(list)
    }
    pub fn dma_overview(&self, cx: &mut Cx) -> Div {
        let chip = txt(&self.state["project"]["deviceId"]);
        let controllers = catalog::controllers(chip);
        let filter = controllers.get(self.tab).copied().unwrap_or("DMA1");
        let memory = filter == "MemToMem";
        let mem = json!({"instance":"MEMTOMEM","active":true,"dma":self.state["dmaMemory"]});
        let mut tabs = row()
            .relative()
            .p_1()
            .bg(rgb(WHITE))
            .rounded_lg()
            .gap_0()
            .child(
                div()
                    .absolute()
                    .top(px(4.))
                    .left(px(4.
                        + 128.
                            * Self::tween(
                                self.tab_start,
                                self.tab_from,
                                self.tab as f32,
                            )))
                    .w(px(128.))
                    .h(px(34.))
                    .bg(rgb(TINT))
                    .rounded_md(),
            );
        for (i, name) in controllers.iter().enumerate() {
            tabs = tabs.child(
                self.button(
                    format!("dma-tab-{i}"),
                    *name,
                    i == self.tab,
                    Action::Tab(i),
                    cx,
                )
                .w(px(128.))
                .bg(transparent_black()),
            );
        }
        let mut list = scroll(format!("dma-routes-{filter}"))
            .gap_1()
            .child(title("DMA Requests"));
        let mut assigned = Vec::new();
        let mut available = Vec::new();
        for p in arr(&self.state["peripherals"])
            .iter()
            .filter(|p| !memory && p["active"] == true)
            .chain(memory.then_some(&mem))
        {
            let id = txt(&p["instance"]);
            for (i, d) in arr(&p["dma"]).iter().enumerate() {
                if memory || txt(&d["stream"]).starts_with(filter) {
                    assigned.push((p, i));
                }
            }
            for route in catalog::available(&self.state, p, catalog::routes(chip, id)) {
                if memory || txt(&route["stream"]).starts_with(filter) {
                    available.push((p, route));
                }
            }
        }
        let selected = assigned
            .iter()
            .position(|(p, i)| p["dma"][*i]["stream"] == self.dma_slot)
            .unwrap_or(0);
        for (n, (p, i)) in assigned.iter().enumerate() {
            let d = &p["dma"][*i];
            let slot = txt(&d["stream"]);
            let label = if memory {
                slot.to_string()
            } else {
                format!("{}  ·  {slot}", txt(&d["request"]))
            };
            list = list.child(
                self.button(
                    format!("dma-{slot}"),
                    label,
                    n == selected,
                    Action::DmaSlot(slot.into()),
                    cx,
                )
                .justify_start(),
            );
        }
        if assigned.is_empty() {
            list = list.child(note("No DMA request assigned"));
        }
        list = list.child(title("Add DMA Request").mt_3());
        if available.is_empty() {
            list = list.child(note("No free request for this controller"));
        }
        for (p, route) in available {
            list = list.child(self.dma_add(p, route, cx));
        }
        let detail = if let Some((p, i)) = assigned.get(selected) {
            self.dma_fields(p, *i, cx)
        } else {
            card().child(title("DMA Settings")).child(note(if memory {
                "Choose a free DMA channel or stream to configure memory transfers."
            } else {
                "Enable a peripheral in Pinout, then select an available DMA request."
            }))
        };
        let detail = scroll(format!("dma-detail-{filter}-{selected}"))
            .child(self.memory_view.arrive(detail));
        col().flex_1().min_h_0().child(tabs).child(
            row()
                .flex_1()
                .min_h_0()
                .items_start()
                .child(card().h_full().w(px(300.)).child(list))
                .child(
                    div()
                        .flex()
                        .flex_col()
                        .min_w_0()
                        .flex_1()
                        .h_full()
                        .child(detail),
                ),
        )
    }
}
#[cfg(test)]
mod tests {
    use super::{json, limits};
    #[test]
    fn priority_width() {
        for g in 0..=4 {
            assert_eq!(
                limits(&json!({"project":{"family":"STM32F0"},"nvic":{"priorityGroup":g}})),
                (3, 0)
            );
            let (a, b) =
                limits(&json!({"project":{"family":"STM32F1"},"nvic":{"priorityGroup":g}}));
            assert_eq!((a + 1) * (b + 1), 16);
        }
    }
}
