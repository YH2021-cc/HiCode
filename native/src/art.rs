use super::*;
use std::{borrow::Cow, sync::Arc};
pub enum PackageImage {}
impl Asset for PackageImage {
    type Source = Arc<Image>;
    type Output = Option<Arc<RenderImage>>;
    fn load(
        source: Self::Source,
        cx: &mut App,
    ) -> impl std::future::Future<Output = Self::Output> + Send + 'static {
        let renderer = cx.svg_renderer();
        async move { source.to_image_data(renderer).ok() }
    }
}
// GPUI caches both the decoded bitmap and a texture. Keep at most the current
// and incoming image for a changing diagram, and retire them independently.
#[derive(Default)]
pub struct Diagram {
    source: Option<Arc<Image>>,
    pub image: Option<Arc<RenderImage>>,
    pending: bool,
    queued: Option<Arc<Image>>,
}
impl Diagram {
    pub fn set(&mut self, svg: &str, cx: &mut App) {
        let next = picture(svg.as_bytes().to_vec());
        // Finish the in-flight raster before starting the latest revision.
        // Otherwise rapid pin edits can keep the first image blank indefinitely.
        if self.pending {
            self.queued = (self.source.as_ref() != Some(&next)).then_some(next);
            return;
        }
        self.start(next, cx);
    }
    fn start(&mut self, next: Arc<Image>, cx: &mut App) {
        if self.source.as_ref() == Some(&next) {
            return;
        }
        if let Some(old) = self.source.replace(next) {
            cx.remove_asset::<PackageImage>(&old);
        }
        self.pending = true;
    }
    pub fn clear(&mut self, w: &mut Window, cx: &mut App) {
        if let Some(old) = self.source.take() {
            cx.remove_asset::<PackageImage>(&old);
        }
        if let Some(old) = self.image.take() {
            cx.drop_image(old, Some(w));
        }
        self.pending = false;
        self.queued = None;
    }
    pub fn load(&mut self, w: &mut Window, cx: &mut App) {
        if self.pending
            && let Some(source) = &self.source
            && let Some(image) = w.use_asset::<PackageImage>(source, cx)
        {
            self.pending = false;
            if let Some(old) = self.image.take() {
                cx.drop_image(old, Some(w));
            }
            self.image = image;
            if let Some(next) = self.queued.take() {
                self.start(next, cx);
                w.request_animation_frame();
            }
        }
    }
}
pub struct Assets;
impl AssetSource for Assets {
    fn load(&self, path: &str) -> anyhow::Result<Option<Cow<'static, [u8]>>> {
        let src = include_str!("../../app/renderer/src/components/PackageDrawing.tsx");
        let d = match path {
            "logo" => {
                src.split_once("export const mark = '")
                    .unwrap()
                    .1
                    .split_once('\'')
                    .unwrap()
                    .0
            }
            "trash" => "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
            _ => {
                let Some(line) = src
                    .lines()
                    .find_map(|l| l.trim().strip_prefix(&format!("{path}: '")))
                else {
                    return Ok(None);
                };
                line.split_once('\'').unwrap().0
            }
        };
        let data = if path == "logo" {
            format!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><path transform="translate(10 13)" d="{d}"/></svg>"#
            )
        } else {
            format!(
                r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="black" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="{d}"/></svg>"#
            )
        };
        Ok(Some(Cow::Owned(data.into_bytes())))
    }
    fn list(&self, _: &str) -> anyhow::Result<Vec<SharedString>> {
        Ok(vec![])
    }
}
pub fn icon(name: &'static str, size: f32) -> Svg {
    svg()
        .path(name)
        .size(px(size))
        .flex_shrink_0()
        .text_color(rgb(BLUE))
}
pub fn picture(bytes: Vec<u8>) -> Arc<Image> {
    Arc::new(Image::from_bytes(ImageFormat::Svg, bytes))
}
pub fn ease(t: f32, x1: f32, y1: f32, x2: f32, y2: f32) -> f32 {
    if t >= 1. {
        return 1.;
    }
    if t <= 0. {
        return 0.;
    }
    let cubic = |u: f32, a: f32, b: f32| {
        3. * (1. - u) * (1. - u) * u * a + 3. * (1. - u) * u * u * b + u * u * u
    };
    let (mut l, mut r) = (0., 1.);
    for _ in 0..14 {
        let mid = (l + r) * 0.5;
        if cubic(mid, x1, x2) < t {
            l = mid
        } else {
            r = mid
        }
    }
    cubic((l + r) * 0.5, y1, y2)
}
pub fn glide(t: f32) -> f32 {
    ease(t / 0.305, 0.32, 0.08, 0.22, 1.)
}
// Bound the time consumed by one stalled paint without replaying completed motion.
pub fn resume_motion(start: &mut Instant, last: Instant, now: Instant, duration_ms: u64) {
    use std::time::Duration;
    let age = last.saturating_duration_since(*start);
    let gap = now.saturating_duration_since(last.max(*start));
    if age < Duration::from_millis(duration_ms) && gap > Duration::from_millis(80) {
        *start += gap - Duration::from_millis(40);
    }
}
pub fn press(seconds: f32) -> f32 {
    if seconds < 0.075 {
        1. - (1. - seconds / 0.075).powi(2)
    } else {
        (1. - (seconds - 0.075) / 0.16).max(0.).powi(2)
    }
}
pub fn switch(t: f32) -> f32 {
    ease(t / 0.32, 0.24, 0.84, 0.26, 1.24)
}
pub fn mix(a: u32, b: u32, p: f32) -> u32 {
    let channel =
        |n: u32| (((a >> n) & 255) as f32 * (1. - p) + ((b >> n) & 255) as f32 * p).round() as u32;
    (channel(16) << 16) | (channel(8) << 8) | channel(0)
}
pub struct Package {
    width: f32,
    height: f32,
    b: f32,
    dual: bool,
    balls: bool,
    count: usize,
    cols: f32,
}
impl Package {
    fn new(pkg: &str, len: usize) -> Self {
        let dual = ["SSOP", "SOIC", "DIP", "SO-"]
            .iter()
            .any(|x| pkg.contains(x));
        let balls = pkg.contains("BGA") || pkg.contains("WLCSP");
        let count = len.div_ceil(if dual { 2 } else { 4 }).max(1);
        let (width, height, b) = if count > 20 {
            (836., 782., 225.)
        } else {
            (810., 730., 184.)
        };
        Self {
            width,
            height,
            b,
            dual,
            balls,
            count,
            cols: (len as f32).sqrt().ceil(),
        }
    }
    fn bounds(&self, i: usize) -> (f32, f32, f32, f32) {
        if self.balls {
            let step = (2. * self.b - 70.) / self.cols;
            let pos = |n: f32| (n - self.cols / 2.) * step;
            return (
                pos(i as f32 % self.cols),
                pos((i as f32 / self.cols).floor()),
                step,
                step,
            );
        }
        let step = (2. * self.b - 30.) / self.count as f32;
        let pos = (i % self.count) as f32 * step - step * self.count as f32 / 2.;
        let b = self.b;
        match (i / self.count) * if self.dual { 2 } else { 1 } {
            0 => (-b - 88., pos, 88., step),
            1 => (pos, b, step, 88.),
            2 => (b, -pos - step, 88., step),
            _ => (-pos - step, -b - 88., step, 88.),
        }
    }
}
impl HiCode {
    pub fn package(&self, w: &Window, cx: &mut Cx) -> Div {
        let pins = arr(&self.state["packagePins"]);
        let pkg = Package::new(txt(&self.state["project"]["packageName"]), pins.len());
        let scale =
            ((f32::from(w.viewport_size().width) - pin_widths(w).0 - pin_widths(w).1 - 12.)
                / pkg.width)
                .min((f32::from(w.viewport_size().height) - 218.) / pkg.height)
                .max(0.35)
                * Self::tween(self.zoom_start, self.zoom_from, self.zoom);
        let (width, height) = (scale * pkg.width, scale * pkg.height);
        let mut drawing = div().relative().w(px(width)).h(px(height)).flex_shrink_0();
        if let Some(art) = &self.drawing.image {
            // Draw the case shadow as a GPUI primitive. SVG Gaussian blur otherwise
            // runs over millions of pixels on the CPU for every pin change.
            let half = pkg.b * scale;
            let shadow = div()
                .absolute()
                .left(px(width * 0.5 - half))
                .top(px(height * 0.5 - half))
                .size(px(2. * half))
                .rounded(px(15. * scale))
                .shadow(vec![BoxShadow {
                    color: rgba(0x22375832).into(),
                    offset: point(px(0.), px(10. * scale)),
                    blur_radius: px(24. * scale),
                    spread_radius: px(0.),
                    inset: false,
                }]);
            drawing = drawing.child(shadow).child(img(art.clone()).size_full())
        } else {
            return div()
                .size_full()
                .flex()
                .items_center()
                .justify_center()
                .child(note(if self.drawing.pending {
                    "正在绘制芯片封装…"
                } else {
                    "封装图不可用，请切换到引脚列表"
                }));
        }
        for (i, p) in pins.iter().enumerate() {
            if p["io"] != true {
                continue;
            }
            let name = show(&p["name"]);
            let (x, y, a, b) = pkg.bounds(i);
            let selected = name == self.pin;
            let pad = div()
                .id(("lead", i))
                .absolute()
                .left(px(width / 2. + x * scale))
                .top(px(height / 2. + y * scale))
                .w(px(a * scale))
                .h(px(b * scale))
                .rounded(px(4.))
                .cursor_pointer()
                .hover(|s| s.bg(rgba(0x265fff25)))
                .active(|s| s.bg(rgba(0x265fff50)))
                .on_click(cx.listener(move |this, _, _, cx| {
                    if this.busy.is_none() {
                        crate::sounds::play(crate::sounds::Cue::Option);
                    }
                    this.act(Action::Pin(name.clone()));
                    cx.notify()
                }));
            drawing = drawing.child(if selected {
                if a > b && a * scale > 32. {
                    pad.bg(rgb(BLUE))
                        .flex()
                        .items_center()
                        .justify_center()
                        .text_color(rgb(WHITE))
                        .text_size(px((b * scale * 0.6).min(14.)))
                        .child(self.pin.clone())
                } else {
                    pad.border_2().border_color(rgb(BLUE)).bg(rgba(0x265fff22))
                }
            } else {
                pad
            })
        }
        div()
            .size_full()
            .min_w(px(width))
            .min_h(px(height))
            .flex()
            .items_center()
            .justify_center()
            .pb(px(46.))
            .child(drawing)
    }
}
#[cfg(test)]
mod tests {
    use super::{Package, glide, press, switch};
    #[test]
    fn stalled_paint() {
        use std::time::{Duration, Instant};
        let ms = Duration::from_millis;
        let start = Instant::now();
        let mut t = start;
        super::resume_motion(&mut t, start, start + ms(410), 305);
        assert_eq!(start + ms(410) - t, ms(40));
        let mut t = start;
        super::resume_motion(&mut t, start + ms(310), start + ms(810), 305);
        assert_eq!(t, start);
        let mut t = start + ms(500);
        super::resume_motion(&mut t, start, start + ms(516), 305);
        assert_eq!(t, start + ms(500));
    }
    #[test]
    fn motion() {
        assert_eq!(press(0.), 0.);
        assert_eq!(press(0.075), 1.);
        assert_eq!(press(0.24), 0.);
        assert_eq!(glide(0.), 0.);
        assert_eq!(glide(0.305), 1.);
        assert!(switch(0.22) > 1.);
        assert_eq!(switch(0.32), 1.);
    }
    #[test]
    fn pads() {
        for (name, n) in [
            ("LQFP48", 48),
            ("LQFP144", 144),
            ("TSSOP20", 20),
            ("WLCSP143", 143),
            ("UFBGA176", 176),
        ] {
            let pkg = Package::new(name, n);
            for i in 0..n {
                let (x, y, w, h) = pkg.bounds(i);
                assert!(
                    x >= -pkg.width / 2.
                        && x + w <= pkg.width / 2.
                        && y >= -pkg.height / 2.
                        && y + h <= pkg.height / 2.
                );
            }
        }
    }
}
#[derive(Default)]
pub struct Rail(std::cell::Cell<Option<(Instant, f32, f32)>>);
impl Rail {
    pub fn moving(&self) -> bool {
        self.0
            .get()
            .is_some_and(|(start, _, _)| start.elapsed().as_millis() < 325)
    }
    pub fn position(&self, target: Option<f32>) -> Option<f32> {
        let Some(y) = target else {
            self.0.set(None);
            return None;
        };
        let Some((start, from, to)) = self.0.get() else {
            self.0.set(Some((Instant::now(), y, y)));
            return Some(y);
        };
        let current = from + (to - from) * glide(start.elapsed().as_secs_f32());
        if to != y {
            self.0.set(Some((Instant::now(), current, y)))
        }
        Some(current)
    }
    pub fn mark(&self, target: Option<f32>, rail: bool) -> Option<Div> {
        self.position(target).map(|y| {
            let marker = div()
                .absolute()
                .left(px(if rail { 12. } else { 0. }))
                .right(px(if rail { 20. } else { 0. }))
                .top(px(y))
                .h(px(34.))
                .rounded_md()
                .bg(rgb(TINT));
            if rail {
                marker.border_l(px(3.)).border_color(rgb(BLUE))
            } else {
                marker
            }
        })
    }
}
