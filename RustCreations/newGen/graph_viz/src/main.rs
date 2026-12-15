mod dynamic_graph;
mod render;

use std::sync::mpsc;
use dynamic_graph::{Graph, BFS, DFS, DjkBel, CHU};
use macroquad::prelude::*;
use render::Layout;

// One typed line, without the Enter.
fn run_command(line: &str, graph: &mut Graph, trace: &mut Vec<String>, step: &mut usize) {
    let words: Vec<&str> = line.split_whitespace().collect();
    match words.as_slice() {
        ["add", name] => {graph.add_node(name);},
        ["rem", name] => {graph.rem_node(name);},
        // parse::<T>() turns text into any number type and fails on bad text or out-of-range values.
        ["cnct", n1, n2, weight, dir] => match (weight.parse::<i64>(), dir.parse::<i8>()) {
            (Ok(weight), Ok(dir)) => if !graph.cnct_node(n1, n2, weight, dir) {
                println!("cnct failed: both nodes must exist, differ, and dir must be -1, 0 or 1");
            },
            _ => println!("usage: cnct <n1> <n2> <weight: whole number> <dir: -1, 0 or 1>"),
        },
        ["ucnct", n1, n2] => {graph.rem_edge(n1, n2);},
        ["bfs", from, to] => set_trace(BFS::new().run(graph, from, to), trace, step),
        ["dfs", from, to] => set_trace(DFS::new().run(graph, from, to), trace, step),
        ["djk", from, to] => {
            let mut solver = DjkBel::new();
            let path = solver.run(graph, from, to);
            if solver.has_negative_loop {println!("negative loop: no shortest path")};
            set_trace(path, trace, step);
        },
        ["chu", root] => {
            let mut solver = CHU::new();
            let order = solver.run(graph, root);
            if order.is_some() {println!("tree weight {}: {:?}", solver.total_weight, solver.edges)};
            set_trace(order, trace, step);
        },
        // One past the last node clears the glow, which marks the trace as done.
        ["nex"] => if *step < trace.len() {*step += 1},
        _ => println!("unknown command: {line}"),
    }
}

// A new search always replaces the old trace and restarts nex at the first node.
fn set_trace(path: Option<Vec<String>>, trace: &mut Vec<String>, step: &mut usize) {
    *trace = path.unwrap_or_default();
    *step = 0;
    if trace.is_empty() {println!("no path")};
}

#[macroquad::main("Graph Viewer")]
async fn main() {
    let mut graph = Graph::new();
    let mut layout = Layout::new();
    let mut trace: Vec<String> = Vec::new();
    let mut step: usize = 0;

    // read_line blocks until Enter, so it lives on its own thread; the window keeps drawing meanwhile.
    let (tx, rx) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in std::io::stdin().lines() {
            let Ok(line) = line else {break};
            if tx.send(line).is_err() {break};
        }
    });

    loop {
        while let Ok(line) = rx.try_recv() {
            run_command(line.trim(), &mut graph, &mut trace, &mut step);
        }

        clear_background(WHITE);
        layout.step(&graph);
        layout.draw(&graph, trace.get(step).map(|s| s.as_str()));
        next_frame().await;
    }
}
