use std::collections::{HashMap, HashSet};
use macroquad::prelude::*;
use crate::dynamic_graph::Graph;

const R: f32 = 24.0; // node radius (px)
const IDEAL: f32 = 150.0; // preferred edge length (px)
const MARGIN: f32 = 50.0;

// Force-directed layout (Fruchterman-Reingold) plus a push of nodes off edges they aren't part of.
// Call step() every frame. It does nothing unless nodes or edges were added/removed; then it runs
// the whole simulation to rest before returning, so the screen only ever shows the settled layout.
pub struct Layout {
    pos: HashMap<String, Vec2>,
    temp: f32,
    shape: (Vec<String>, Vec<(String, String)>), // sorted node names + edge ends seen last time
}

impl Layout {
    pub fn new() -> Self {
        return Layout { pos: HashMap::new(), temp: 0.0, shape: (Vec::new(), Vec::new()) };
    }

    pub fn step(&mut self, graph: &Graph) {
        let mut names = graph.node_names();
        let edges = graph.edge_list();
        names.sort();
        let mut ends: Vec<(String, String)> = edges.iter().map(|e| (e.0.clone(), e.1.clone())).collect();
        ends.sort();
        let shape = (names, ends);
        if shape == self.shape {return};
        self.shape = shape;

        self.temp = IDEAL * 0.5;
        while self.temp >= 0.5 {
            self.relax(&self.shape.0.clone(), &edges);
        }
    }

    // One simulation tick.
    fn relax(&mut self, names: &[String], edges: &[(String, String, i64, bool)]) {
        // Sync with the graph: drop removed nodes, place new ones next to a neighbor (or the middle).
        self.pos.retain(|k, _| names.contains(k));
        let centroid = if self.pos.is_empty() { Vec2::ZERO }
            else { self.pos.values().copied().sum::<Vec2>() / self.pos.len() as f32 };
        for n in names {
            if self.pos.contains_key(n) {continue};
            let anchor = edges.iter().find_map(|(a, b, _, _)| {
                if a == n { self.pos.get(b) } else if b == n { self.pos.get(a) } else { None }
            }).copied().unwrap_or(centroid);
            let jitter = vec2(rand::gen_range(-1.0, 1.0), rand::gen_range(-1.0, 1.0)) * IDEAL * 0.5;
            self.pos.insert(n.clone(), anchor + jitter);
        }

        let idx: HashMap<&str, usize> = names.iter().enumerate().map(|(i, n)| (n.as_str(), i)).collect();
        let p: Vec<Vec2> = names.iter().map(|n| self.pos[n]).collect();
        let mut disp = vec![Vec2::ZERO; p.len()];

        // Every pair of nodes pushes apart.
        for i in 0..p.len() {
            for j in i + 1..p.len() {
                let d = p[i] - p[j];
                let dist = d.length().max(1.0);
                let f = d / dist * (IDEAL * IDEAL / dist);
                disp[i] += f;
                disp[j] -= f;
            }
        }
        let pairs: HashSet<(usize, usize)> = edges.iter()
            .map(|(a, b, _, _)| { let (x, y) = (idx[a.as_str()], idx[b.as_str()]); (x.min(y), x.max(y)) })
            .collect();
        for &(a, b) in &pairs {
            // Edges pull their two ends together like springs.
            let d = p[b] - p[a];
            let dist = d.length().max(1.0);
            let f = d / dist * (dist * dist / IDEAL);
            disp[a] += f;
            disp[b] -= f;
            // Nodes sitting on (or near) an edge they don't belong to get pushed off it.
            for c in 0..p.len() {
                if c == a || c == b {continue};
                let t = ((p[c] - p[a]).dot(d) / d.length_squared().max(1.0)).clamp(0.0, 1.0);
                let away = p[c] - (p[a] + d * t);
                let dist = away.length().max(1.0);
                let clear = IDEAL * 0.5;
                if dist < clear {
                    let f = away / dist * (clear - dist) * 2.0;
                    disp[c] += f;
                    disp[a] -= f * 0.5;
                    disp[b] -= f * 0.5;
                }
            }
        }
        // Weak pull to the center keeps disconnected pieces from drifting off.
        for i in 0..p.len() {
            disp[i] -= p[i] * 0.05;
        }

        for (i, n) in names.iter().enumerate() {
            let len = disp[i].length();
            if len > 0.0 {
                *self.pos.get_mut(n).unwrap() += disp[i] / len * len.min(self.temp);
            }
        }
        self.temp *= 0.98;
    }

    // World -> screen: center the layout and shrink it (never grow it) to fit the window.
    fn transform(&self) -> impl Fn(Vec2) -> Vec2 {
        let (mut lo, mut hi) = (Vec2::splat(f32::MAX), Vec2::splat(f32::MIN));
        for p in self.pos.values() {
            lo = lo.min(*p);
            hi = hi.max(*p);
        }
        let size = (hi - lo).max(Vec2::ONE);
        let avail = vec2(screen_width(), screen_height()) - Vec2::splat(2.0 * (MARGIN + R));
        let scale = (avail / size).min_element().min(1.0).max(0.05);
        let (mid, screen_mid) = ((lo + hi) / 2.0, vec2(screen_width(), screen_height()) / 2.0);
        return move |p| (p - mid) * scale + screen_mid;
    }

    // glow: the node the trace is currently on.
    pub fn draw(&self, graph: &Graph, glow: Option<&str>) {
        if self.pos.is_empty() {return};
        let to_screen = self.transform();
        let edges = graph.edge_list();
        let one_way: HashSet<(&str, &str)> = edges.iter()
            .filter(|e| !e.3).map(|e| (e.0.as_str(), e.1.as_str())).collect();

        for (a, b, w, both) in &edges {
            let (Some(pa), Some(pb)) = (self.pos.get(a), self.pos.get(b)) else {continue};
            // A->B and B->A as two one-way edges: nudge each sideways so they sit side by side.
            let offset = if !both && one_way.contains(&(b.as_str(), a.as_str())) { 7.0 } else { 0.0 };
            draw_edge(to_screen(*pa), to_screen(*pb), *w, *both, offset);
        }
        for (name, p) in &self.pos {
            draw_node(name, to_screen(*p), glow == Some(name.as_str()));
        }
    }
}

fn arrow_head(tip: Vec2, dir: Vec2) {
    let perp = vec2(-dir.y, dir.x);
    let back = tip - dir * 14.0;
    draw_triangle(tip, back + perp * 6.0, back - perp * 6.0, DARKGRAY);
}

fn draw_edge(from: Vec2, to: Vec2, weight: i64, both: bool, offset: f32) {
    let dir = (to - from).normalize_or_zero();
    if dir == Vec2::ZERO {return};
    let perp = vec2(-dir.y, dir.x);
    let a = from + dir * R + perp * offset;
    let b = to - dir * R + perp * offset;
    draw_line(a.x, a.y, b.x, b.y, 2.0, DARKGRAY);
    arrow_head(b, dir);
    if both {
        arrow_head(a, -dir);
    }

    // Weight sits at the middle, just above the line (or on its own side for a side-by-side pair).
    let side = if offset != 0.0 { perp } else if perp.y <= 0.0 { perp } else { -perp };
    let text = weight.to_string();
    let dims = measure_text(&text, None, 20, 1.0);
    let center = (a + b) / 2.0 + side * 14.0;
    let (x, y) = (center.x - dims.width / 2.0, center.y + dims.offset_y / 2.0);
    draw_rectangle(x - 2.0, y - dims.offset_y - 1.0, dims.width + 4.0, dims.height + 3.0, WHITE);
    draw_text(&text, x, y, 20.0, BLACK);
}

fn draw_node(name: &str, c: Vec2, glow: bool) {
    if glow {
        for i in (1..=5).rev() {
            draw_circle(c.x, c.y, R + i as f32 * 4.0, Color::new(1.0, 0.85, 0.0, 0.12));
        }
    }
    draw_circle(c.x, c.y, R, if glow { YELLOW } else { WHITE });
    draw_circle_lines(c.x, c.y, R, 2.0, BLACK);

    // Shrink long names until they fit inside the circle.
    let mut size: u16 = 24;
    let mut dims = measure_text(name, None, size, 1.0);
    while dims.width > 2.0 * R - 8.0 && size > 10 {
        size -= 2;
        dims = measure_text(name, None, size, 1.0);
    }
    draw_text(name, c.x - dims.width / 2.0, c.y + dims.offset_y / 2.0, size as f32, BLACK);
}
