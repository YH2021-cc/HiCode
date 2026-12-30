use super::*;
use std::{cell::RefCell, ops::Range, rc::Rc};

#[derive(Copy, Clone, PartialEq, Eq, Debug)]
pub enum Target {
    Field,
    Search,
    Pin,
    Package,
    Irq,
}

type Layout = Rc<RefCell<Option<(ShapedLine, Pixels)>>>;
#[derive(Default)]
pub struct Cursor {
    owner: Option<Target>,
    anchor: usize,
    caret: usize,
    marked: Option<Range<usize>>,
    layout: Layout,
}
fn byte(s: &str, offset: usize) -> usize {
    let mut pos = 0;
    for (i, c) in s.char_indices() {
        pos += c.len_utf16();
        if pos > offset {
            return i;
        }
    }
    s.len()
}
fn bytes(s: &str, r: Range<usize>) -> Range<usize> {
    byte(s, r.start)..byte(s, r.end.max(r.start))
}
fn units(s: &str, r: Range<usize>) -> Range<usize> {
    s[..r.start].encode_utf16().count()..s[..r.end].encode_utf16().count()
}
fn safe(s: &str, i: usize) -> usize {
    let mut n = i.min(s.len());
    while !s.is_char_boundary(n) {
        n -= 1
    }
    n
}
impl Cursor {
    fn ends(&self, target: Target, s: &str) -> (usize, usize) {
        if self.owner == Some(target) {
            (safe(s, self.anchor), safe(s, self.caret))
        } else {
            (s.len(), s.len())
        }
    }
    pub(super) fn select(&mut self, t: Target, a: usize, b: usize) {
        self.owner = Some(t);
        self.anchor = a;
        self.caret = b;
        self.marked = None;
    }
}
impl HiCode {
    fn target(&self) -> Option<Target> {
        if self.error.is_some() || self.updates.open || self.debug_confirm.is_some() {
            return None;
        }
        if let Some(e) = &self.edit {
            return e.values.is_empty().then_some(Target::Field);
        }
        if self.library.open {
            return self.library.confirm.is_none().then_some(Target::Package);
        }
        if !self.memory_view.pin.is_empty() {
            return None;
        }
        match self.page {
            Page::Params if self.irq_view.focus && self.id == "NVIC" => Some(Target::Irq),
            Page::Chip if self.pin_focus => Some(Target::Pin),
            Page::Chip | Page::Devices | Page::Params => Some(Target::Search),
            _ => None,
        }
    }
    fn contents(&self, t: Target) -> &str {
        match t {
            Target::Field => self.edit.as_ref().map_or("", |e| e.input.as_str()),
            Target::Pin => &self.pin_query,
            Target::Search => &self.query,
            Target::Package => &self.library.query,
            Target::Irq => &self.irq_view.search,
        }
    }
    fn selection(&self, t: Target) -> Range<usize> {
        let (a, b) = self.cursor.ends(t, self.contents(t));
        a.min(b)..a.max(b)
    }
    fn insert(
        &mut self,
        r: Option<Range<usize>>,
        text: &str,
        mark: bool,
        selection: Option<Range<usize>>,
        w: &mut Window,
        cx: &mut Cx,
    ) {
        let Some(t) = self.target() else { return };
        if t == Target::Pin {
            if self.pin_query.is_empty() {
                self.pin_start = Instant::now()
            }
            self.pin_index = 0;
            self.pin_scroll = ScrollHandle::new();
        }
        let old = self.contents(t);
        let range = r
            .map(|r| bytes(old, r))
            .or_else(|| {
                self.cursor
                    .marked
                    .clone()
                    .filter(|r| self.cursor.owner == Some(t) && old.get(r.clone()).is_some())
            })
            .unwrap_or_else(|| self.selection(t));
        let pos = range.start;
        let value = text.replace(['\n', '\r', '\t'], " ");
        let target = match t {
            Target::Field => &mut self.edit.as_mut().unwrap().input,
            Target::Search => &mut self.query,
            Target::Pin => &mut self.pin_query,
            Target::Package => &mut self.library.query,
            Target::Irq => &mut self.irq_view.search,
        };
        target.replace_range(range, &value);
        let end = pos + value.len();
        if let Some(sel) = selection {
            let relative = bytes(&value, sel);
            self.cursor
                .select(t, pos + relative.start, pos + relative.end);
        } else {
            self.cursor.select(t, end, end)
        }
        self.cursor.marked = (mark && !value.is_empty()).then_some(pos..end);
        w.notify_text_input_changed(&self.focus);
        cx.notify();
    }
    pub fn input_keys(&mut self, k: &Keystroke, w: &mut Window, cx: &mut Cx) -> bool {
        let Some(t) = self.target() else { return false };
        if self.cursor.owner == Some(t) && self.cursor.marked.is_some() {
            return true;
        }
        let s = self.contents(t);
        let range = self.selection(t);
        let (a, b) = self.cursor.ends(t, s);
        let prev = s[..b].char_indices().next_back().map_or(0, |(i, _)| i);
        let next = s[b..].chars().next().map_or(b, |c| b + c.len_utf8());
        match (k.modifiers.control, k.key.as_str()) {
            (true, "a") => self.cursor.select(t, 0, s.len()),
            (true, "c" | "x") => {
                if !range.is_empty() {
                    cx.write_to_clipboard(ClipboardItem::new_string(s[range].to_owned()));
                    if k.key == "x" {
                        self.insert(None, "", false, None, w, cx)
                    }
                }
            }
            (true, "v") => {
                if let Some(s) = cx.read_from_clipboard().and_then(|v| v.text()) {
                    self.insert(None, &s, false, None, w, cx)
                }
            }
            (_, "backspace" | "delete") => {
                if range.is_empty() {
                    self.cursor
                        .select(t, b, if k.key == "delete" { next } else { prev })
                }
                self.insert(None, "", false, None, w, cx)
            }
            (_, "left" | "right" | "home" | "end") => {
                let to = match k.key.as_str() {
                    "home" => 0,
                    "end" => s.len(),
                    "left" if k.modifiers.control => 0,
                    "right" if k.modifiers.control => s.len(),
                    "left" if !k.modifiers.shift && !range.is_empty() => range.start,
                    "right" if !k.modifiers.shift && !range.is_empty() => range.end,
                    "left" => prev,
                    _ => next,
                };
                self.cursor
                    .select(t, if k.modifiers.shift { a } else { to }, to)
            }
            _ => return false,
        }
        w.notify_text_selection_changed(&self.focus);
        cx.stop_propagation();
        cx.notify();
        true
    }

    pub fn textbox(&self, t: Target, placeholder: &'static str, cx: &mut Cx) -> Stateful<Div> {
        let active = self.target() == Some(t);
        let s = self.contents(t);
        let empty = s.is_empty();
        let text: SharedString = if empty {
            placeholder.into()
        } else {
            s.to_owned().into()
        };
        let sel = self.selection(t);
        let caret = self.cursor.ends(t, s).1;
        let marked = self
            .cursor
            .marked
            .clone()
            .filter(|r| self.cursor.owner == Some(t) && s.get(r.clone()).is_some());
        let focus = self.focus.clone();
        let view = cx.entity();
        let layout = if active {
            self.cursor.layout.clone()
        } else {
            Layout::default()
        };
        let mouse = layout.clone();
        let drag = layout.clone();
        let surface = canvas(
            |_, _, _| (),
            move |bounds, _, w, cx| {
                let style = w.text_style();
                let run = TextRun {
                    len: text.len(),
                    font: style.font(),
                    color: rgb(if empty { MUTED } else { INK }).into(),
                    background_color: None,
                    underline: None,
                    strikethrough: None,
                };
                let line = w.text_system().shape_line(text, px(13.), &[run], None);
                let cursor = line.x_for_index(caret);
                let shift = if active {
                    (cursor + px(4.) - bounds.size.width).max(px(0.))
                } else {
                    px(0.)
                };
                let left = bounds.left() - shift;
                if active {
                    w.handle_input(&focus, ElementInputHandler::new(bounds, view), cx);
                    let x = left + line.x_for_index(sel.start);
                    let width = if sel.is_empty() {
                        px(1.)
                    } else {
                        line.x_for_index(sel.end) - line.x_for_index(sel.start)
                    };
                    w.paint_quad(fill(
                        Bounds::new(point(x, bounds.top() + px(2.)), size(width, px(18.))),
                        rgb(if sel.is_empty() { BLUE } else { 0xcfe0ff }),
                    ));
                    if let Some(m) = marked {
                        let start = line.x_for_index(m.start);
                        w.paint_quad(fill(
                            Bounds::new(
                                point(left + start, bounds.bottom() - px(2.)),
                                size(line.x_for_index(m.end) - start, px(1.)),
                            ),
                            rgb(BLUE),
                        ));
                    }
                }
                let _ = line.paint(
                    point(left, bounds.top()),
                    bounds.size.height,
                    TextAlign::Left,
                    None,
                    w,
                    cx,
                );
                *layout.borrow_mut() = Some((line, left));
            },
        )
        .h(px(22.))
        .w_full();
        div()
            .id(SharedString::from(format!("text-{t:?}")))
            .px_2()
            .h(px(34.))
            .min_w_0()
            .flex()
            .items_center()
            .rounded_md()
            .border_1()
            .border_color(rgb(if active && (!empty || t == Target::Field) {
                BLUE
            } else {
                LINE
            }))
            .bg(rgb(if active { WHITE } else { BG }))
            .cursor_text()
            .when(
                matches!(t, Target::Pin | Target::Search)
                    && matches!(self.page, Page::Chip | Page::Params),
                |s| s.gap_2().child(icon("search", 14.)),
            )
            .child(div().min_w_0().flex_1().overflow_hidden().child(surface))
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(move |this, e: &MouseDownEvent, w, cx| {
                    this.pin_focus = t == Target::Pin;
                    if !this.pin_focus {
                        this.pin_query.clear()
                    }
                    this.irq_view.focus = t == Target::Irq;
                    let s = this.contents(t);
                    let i = mouse.borrow().as_ref().map_or(s.len(), |(line, x)| {
                        line.closest_index_for_x(e.position.x - *x)
                    });
                    let pos = safe(s, i);
                    if e.click_count >= 2 {
                        this.cursor.select(t, 0, s.len())
                    } else {
                        this.cursor.select(t, pos, pos)
                    }
                    this.focus.focus(w, cx);
                    cx.notify()
                }),
            )
            .on_mouse_move(cx.listener(move |this, e: &MouseMoveEvent, w, cx| {
                if e.dragging() && this.target() == Some(t) {
                    if let Some((line, x)) = drag.borrow().as_ref() {
                        let pos = safe(
                            this.contents(t),
                            line.closest_index_for_x(e.position.x - *x),
                        );
                        this.cursor.select(t, this.cursor.anchor, pos);
                        w.notify_text_selection_changed(&this.focus);
                        cx.notify()
                    }
                }
            }))
    }
}
impl EntityInputHandler for HiCode {
    fn text_for_range(
        &mut self,
        r: Range<usize>,
        actual: &mut Option<Range<usize>>,
        _: &mut Window,
        _: &mut Cx,
    ) -> Option<String> {
        let s = self.contents(self.target()?);
        let b = bytes(s, r);
        *actual = Some(units(s, b.clone()));
        Some(s[b].into())
    }
    fn selected_text_range(
        &mut self,
        _: bool,
        _: &mut Window,
        _: &mut Cx,
    ) -> Option<UTF16Selection> {
        let t = self.target()?;
        let s = self.contents(t);
        let (a, b) = self.cursor.ends(t, s);
        Some(UTF16Selection {
            range: units(s, self.selection(t)),
            reversed: a > b,
        })
    }
    fn set_selected_text_range(&mut self, r: Range<usize>, w: &mut Window, cx: &mut Cx) {
        if let Some(t) = self.target() {
            let b = bytes(self.contents(t), r);
            self.cursor.select(t, b.start, b.end);
            w.notify_text_selection_changed(&self.focus);
            cx.notify()
        }
    }
    fn text_length_utf16(&mut self, _: &mut Window, _: &mut Cx) -> Option<usize> {
        Some(self.contents(self.target()?).encode_utf16().count())
    }
    fn marked_text_range(&self, _: &mut Window, _: &mut Cx) -> Option<Range<usize>> {
        let t = self.target()?;
        if self.cursor.owner != Some(t) {
            return None;
        }
        let s = self.contents(t);
        let r = self.cursor.marked.clone()?;
        s.get(r.clone())?;
        Some(units(s, r))
    }
    fn unmark_text(&mut self, w: &mut Window, cx: &mut Cx) {
        self.cursor.marked = None;
        w.notify_text_input_changed(&self.focus);
        cx.notify()
    }
    fn replace_text_in_range(
        &mut self,
        r: Option<Range<usize>>,
        text: &str,
        w: &mut Window,
        cx: &mut Cx,
    ) {
        self.insert(r, text, false, None, w, cx)
    }
    fn replace_and_mark_text_in_range(
        &mut self,
        r: Option<Range<usize>>,
        text: &str,
        selection: Option<Range<usize>>,
        w: &mut Window,
        cx: &mut Cx,
    ) {
        self.insert(r, text, true, selection, w, cx)
    }
    fn bounds_for_range(
        &mut self,
        r: Range<usize>,
        bounds: Bounds<Pixels>,
        _: &mut Window,
        _: &mut Cx,
    ) -> Option<Bounds<Pixels>> {
        let b = bytes(self.contents(self.target()?), r);
        let layout = self.cursor.layout.borrow();
        let (line, x) = layout.as_ref()?;
        Some(Bounds::from_corners(
            point(*x + line.x_for_index(b.start), bounds.top()),
            point(*x + line.x_for_index(b.end), bounds.bottom()),
        ))
    }
    fn selection_bounds_for_range(
        &mut self,
        r: Range<usize>,
        bounds: Bounds<Pixels>,
        w: &mut Window,
        cx: &mut Cx,
    ) -> Vec<Bounds<Pixels>> {
        self.bounds_for_range(r, bounds, w, cx)
            .into_iter()
            .collect()
    }
    fn character_index_for_point(
        &mut self,
        p: Point<Pixels>,
        _: &mut Window,
        _: &mut Cx,
    ) -> Option<usize> {
        let s = self.contents(self.target()?);
        let layout = self.cursor.layout.borrow();
        let (line, x) = layout.as_ref()?;
        Some(
            s[..safe(s, line.closest_index_for_x(p.x - *x))]
                .encode_utf16()
                .count(),
        )
    }
}
#[cfg(test)]
mod tests {
    use super::{byte, bytes, units};
    #[test]
    fn utf16_across_mixed_text() {
        let s = "引脚🟢PA0";
        assert_eq!(&s[bytes(s, 1..4)], "脚🟢");
        assert_eq!(units(s, bytes(s, 2..6)), 2..6);
        assert_eq!(byte(s, 3), byte(s, 2));
        assert_eq!(byte(s, 200), s.len());
    }
}
