use super::*;
fn limits(s: &V) -> (u32, u32) {
    if s["project"]["family"] == "STM32F0" {
        return (3, 0);
    }
    let group = s["nvic"]["priorityGroup"].as_u64().unwrap_or(4).min(4);
    ((1u32 << group) - 1, (1u32 << (4 - group)) - 1)
}
impl HiCode {
    fn vector(&self, owner: &str, irqs: &V, i: usize, cx: &mut Cx) -> Div {
        let irq = &irqs[i];
        let name = txt(&irq["irq"]);
        let mut panel = card().child(
            row()
                .child(title(name.to_string()))
                .child(gap())
                .child(note(owner.to_string())),
        );
        let (a, b) = limits(&self.state);
        if matches!(name, "NMI_IRQn" | "HardFault_IRQn") {
            return panel.child(note("Fixed priority"));
        }
        let core = owner == "Core";
        for (key, max) in [("enabled", 1), ("preempt", a), ("sub", b)] {
            if max == 0 || irq[key].is_null() {
                continue;
            }
            let (op, payload, path) = if core {
                ("set-nvic", json!({"core":irqs}), format!("/core/{i}/{key}"))
            } else {
                (
                    "set-peripheral-config",
                    json!({"instance":owner,"patch":{"irqs":irqs}}),
                    format!("/patch/irqs/{i}/{key}"),
                )
            };
            let values = if key == "enabled" {
                vec![]
            } else {
                (0..=max).map(|n| json!(n)).collect()
            };
            panel = panel.child(self.field(
                &format!("{name} · {key}"),
                irq[key].clone(),
                values,
                op,
                payload,
                &path,
                cx,
            ))
        }
        panel
    }
    pub fn vectors(&self, only: Option<&str>, cx: &mut Cx) -> Div {
        let mut body = scroll("vector-list");
        if only.is_none() {
            let nvic = &self.state["nvic"];
            if self.state["project"]["family"] != "STM32F0" {
                body = body.child(card().child(self.field(
                    "Priority Group",
                    nvic["priorityGroup"].clone(),
                    vec![json!(0), json!(1), json!(2), json!(3), json!(4)],
                    "set-nvic",
                    json!({"priorityGroup":nvic["priorityGroup"]}),
                    "/priorityGroup",
                    cx,
                )))
            }
            for i in 0..arr(&nvic["core"]).len() {
                body = body.child(self.vector("Core", &nvic["core"], i, cx))
            }
        }
        let mut seen = std::collections::BTreeSet::new();
        for p in arr(&self.state["peripherals"]) {
            let id = txt(&p["instance"]);
            if p["active"] != true || only.is_some_and(|s| s != id) {
                continue;
            }
            for (i, irq) in arr(&p["irqs"]).iter().enumerate() {
                if seen.insert((txt(&irq["irq"]), txt(&irq["source"]))) {
                    body = body.child(self.vector(id, &p["irqs"], i, cx))
                }
            }
        }
        if seen.is_empty() && only.is_some() {
            body = body.child(note("No interrupt assigned"))
        }
        col().flex_1().min_h_0().child(body)
    }
    pub fn dma_overview(&self, cx: &mut Cx) -> Div {
        let mut list = scroll("dma-overview").child(title("DMA Requests"));
        let mut count = 0;
        for p in arr(&self.state["peripherals"]) {
            let id = txt(&p["instance"]);
            for d in arr(&p["dma"]) {
                count += 1;
                list = list.child(
                    card().child(
                        row()
                            .child(title(show(&d["request"])))
                            .child(note(show(&d["stream"])))
                            .child(note(show(&d["direction"])))
                            .child(gap())
                            .child(self.button(
                                format!("route-{count}"),
                                format!("{id}  →"),
                                true,
                                Action::Dma(id.into()),
                                cx,
                            )),
                    ),
                )
            }
        }
        if count == 0 {
            list = list.child(note("No DMA request assigned"))
        }
        col().flex_1().min_h_0().child(list)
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
