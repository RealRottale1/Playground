use std::collections::HashSet;
use std::collections::HashMap;
use std::collections::BinaryHeap;
use std::collections::VecDeque;
use std::cmp::Reverse;

struct Edge {
    n2: usize,
    dir: i8,
    weight: i64,
}

pub struct Graph {
    nodes: HashMap<String, usize>,
    adjacency: HashMap<usize, Vec<Edge>>,
    node_id: usize,
}

impl Graph {
    pub fn new() -> Self {
        return Graph {
            nodes: HashMap::new(),
            adjacency: HashMap::new(),
            node_id: 0,
        };
    }

    // Helper Suite
    pub fn has_node(&self, name: &str) -> bool {
        return self.nodes.contains_key(name);
    }
    pub fn get_node_id(&self, name: &str) -> Option<usize> {
        return self.nodes.get(name).copied();
    }
    pub fn get_node_name(&self, node_id: usize) -> Option<String> {
        for (name, id) in &self.nodes {
            if *id == node_id {
                return Some(name.clone());
            }
        }
        return None;
    }
    pub fn convert_to_names(&self, v: Vec<usize>) -> Vec<String> {
        let mut return_vec: Vec<String> = Vec::new();
        for u in v {
            return_vec.push(self.get_node_name(u).unwrap());
        }
        return return_vec;
    }

    // Building Suite
    pub fn add_node(&mut self, name: &str) -> bool {
        if self.has_node(name) {return false};

        let owned_name: String = name.to_owned();
        self.nodes.insert(owned_name, self.node_id);
        self.node_id += 1;
        return true;
    }

    pub fn priv_rem_dead_node(&mut self, n1: usize, n2: usize) {
        if let Some(node_connections) = self.adjacency.get_mut(&n1) {
            node_connections.retain(|e| e.n2 != n2);
        }
    }
    pub fn rem_node(&mut self, name: &str) -> bool {
        if let Some(node_id) = self.get_node_id(name) {
            if let Some(node_connections) = self.adjacency.get(&node_id) {
                let neighbors: Vec<usize> = node_connections.iter().map(|e| e.n2).collect();
                for n in neighbors {
                    self.priv_rem_dead_node(n, node_id);
                }
            }
            self.nodes.remove(name);
            self.adjacency.remove(&node_id);
            return true;
        }
        return false;
    }
    pub fn rem_edge(&mut self, n1: &str, n2: &str) -> bool {
        if let Some(node1_id) = self.get_node_id(n1) && let Some(node2_id) = self.get_node_id(n2) {
            if let Some(node1_connections) = self.adjacency.get_mut(&node1_id) {
                node1_connections.retain(|e| e.n2 != node2_id);
            }
            if let Some(node2_connections) = self.adjacency.get_mut(&node2_id) {
                node2_connections.retain(|e| e.n2 != node1_id);
            }
            return true;
        }
        return false;
    }
    pub fn cnct_node(&mut self, n1: &str, n2: &str, weight: i64, dir: i8) -> bool {
        if dir < -1 || dir > 1 {return false};
        if !self.has_node(n1) || !self.has_node(n2) {return false};
        let n1_id: usize = self.get_node_id(n1).unwrap();
        let n2_id: usize = self.get_node_id(n2).unwrap();
        if n1_id == n2_id {return false};
        self.adjacency.entry(n1_id).or_default().push(Edge{n2: n2_id, dir: dir, weight: weight});
        self.adjacency.entry(n2_id).or_default().push(Edge{n2: n1_id, dir: -dir, weight: weight});
        return true;
    }

    // View Suite (read-only, for rendering)
    pub fn node_names(&self) -> Vec<String> {
        return self.nodes.keys().cloned().collect();
    }
    // Each edge once: (from, to, weight, both_ways). A one-way edge points from -> to.
    pub fn edge_list(&self) -> Vec<(String, String, i64, bool)> {
        let id_to_name: HashMap<usize, &String> = self.nodes.iter().map(|(n, id)| (*id, n)).collect();
        let mut return_vec = Vec::new();
        for (from_id, edges) in &self.adjacency {
            for e in edges {
                // dir -1 is the mirror of a dir 1 edge; dir 0 is stored on both ends, keep one
                if e.dir == -1 || (e.dir == 0 && *from_id > e.n2) {continue};
                return_vec.push((id_to_name[from_id].clone(), id_to_name[&e.n2].clone(), e.weight, e.dir == 0));
            }
        }
        return return_vec;
    }
}

pub struct BFS {
    explored: HashSet<usize>,
    trail: Vec<Vec<usize>>,
    locked: bool,
}

impl BFS {
    pub fn new() -> Self {
        return BFS {
            explored: HashSet::new(),
            trail: Vec::new(),
            locked: false,
        };
    }

    pub fn priv_get_next_nodes(&self, graph_data: &Graph, node_id: usize) -> Vec<usize> {
        let mut return_vec: Vec<usize> = Vec::new();
        if let Some(node_connections) = graph_data.adjacency.get(&node_id) {
            for e in node_connections {
                if e.dir != -1 && !self.explored.contains(&e.n2) {
                    return_vec.push(e.n2);
                }
            }
        }
        return return_vec;
    }

    pub fn run(&mut self, graph_data: &Graph, n1: &str, n2: &str) -> Option<Vec<String>> {
        if self.locked {return None};
        self.locked = true;

        if let Some(n1_id) = graph_data.get_node_id(n1) && let Some(n2_id) = graph_data.get_node_id(n2) {
            self.trail.push(vec![n1_id]);
            self.explored.insert(n1_id);
            loop {
                let mut next_trail: Vec<Vec<usize>> = Vec::new();
                for v in &self.trail {
                    let nv: Vec<usize> = self.priv_get_next_nodes(&graph_data, v.last().copied().unwrap());
                    if nv.len() > 0 {
                        for nvv in nv {
                            let mut cur: Vec<usize> = v.clone();
                            cur.push(nvv);
                            if nvv == n2_id {
                                return Some(graph_data.convert_to_names(cur));
                            }
                            next_trail.push(cur);
                            self.explored.insert(nvv);
                        }
                    }
                }
                self.trail = next_trail;
                if self.trail.len() <= 0 {return None};
            }
        }
        return None;
    }
}

pub struct DFS {
    explored: HashSet<usize>,
    locked: bool,
}

impl DFS {
    pub fn new() -> Self {
        return DFS {
            explored: HashSet::new(),
            locked: false,
        };
    }

    pub fn priv_recursive_run(&mut self, graph_data: &Graph, curr_id: usize, end_id: usize, d: usize) -> Option<Vec<usize>> {
        if let Some(node_connections) = graph_data.adjacency.get(&curr_id) {
            let depth = d + 1;
            for e in node_connections {
                if e.dir == -1 {continue};

                if e.n2 == end_id {
                    let mut path: Vec<usize> = vec![0; depth + 1];
                    path[depth] = end_id;
                    path[d] = curr_id;
                    return Some(path);
                }
                if !self.explored.contains(&e.n2) {
                    self.explored.insert(e.n2);
                    if let Some(mut path) = self.priv_recursive_run(graph_data, e.n2, end_id, depth) {
                        path[d] = curr_id;
                        return Some(path);
                    }
                }
            }
        }
        return None;
    }

    pub fn run(&mut self, graph_data: &Graph, n1: &str, n2: &str) -> Option<Vec<String>> {
        if self.locked {return None};
        self.locked = true;

        if let Some(n1_id) = graph_data.get_node_id(n1) && let Some(n2_id) = graph_data.get_node_id(n2) {
            if n1_id == n2_id {return Some(vec![n1.to_string()])}
            self.explored.insert(n1_id);
            if let Some(path) = self.priv_recursive_run(&graph_data, n1_id, n2_id, 0) {
                return Some(graph_data.convert_to_names(path));
            }
        }
        return None;
    }
} 

pub struct DjkBel {
    explored: HashSet<usize>,
    connection_map: HashMap<usize, (Option<usize>, i64)>,
    pub has_negative_loop: bool,
    locked: bool,
}

impl DjkBel {
    pub fn new() -> Self {
        return DjkBel {
            explored: HashSet::new(),
            connection_map: HashMap::new(),
            has_negative_loop: false,
            locked: false,
        };
    }

    pub fn priv_get_next_nodes(&mut self, graph_data: &Graph, node_id: usize) -> Option<Vec<(i64, usize)>> {
        if let Some(&my_entry) = self.connection_map.get(&node_id) {
            if let Some(node_connections) = graph_data.adjacency.get(&node_id) {
                let mut return_vec: Vec<(i64, usize)> = Vec::new();
                for e in node_connections {
                    if e.dir == -1 {continue};
                    if let Some(connection_entry) = self.connection_map.get_mut(&e.n2) {
                        if my_entry.1 != i64::MAX && my_entry.1 + e.weight < connection_entry.1 {
                            connection_entry.1 = my_entry.1 + e.weight;
                            connection_entry.0 = Some(node_id);
                            return_vec.push((connection_entry.1, e.n2));
                        }
                    }
                }
                return Some(return_vec);
            }
        }
        return None;
    }

    pub fn priv_construct_path(&self, start_id: usize, end_id: usize) -> Vec<usize> {
        let mut return_vec: Vec<usize> = Vec::new();
        let mut curr_id: usize = end_id;
        loop {
            if let Some(curr_data) = self.connection_map.get(&curr_id) {
                if let Some(prev_id) = curr_data.0 {
                    return_vec.push(curr_id);
                    curr_id = prev_id;
                    continue;
                } else {
                    return_vec.push(start_id);
                }
            }
            return_vec.reverse();
            return return_vec;
        }
    }

    pub fn priv_run_djk(&mut self, graph_data: &Graph, n1_id: usize, n2_id: usize) -> Option<Vec<String>> {
        let mut connect_heap: BinaryHeap<Reverse<(i64, usize)>> = BinaryHeap::new();
        connect_heap.push(Reverse((0, n1_id)));
        loop {
            if let Some(Reverse((_, node))) = connect_heap.pop() {
                if self.explored.contains(&node) {continue};
                self.explored.insert(node);
                if node == n2_id {
                    return Some(graph_data.convert_to_names(self.priv_construct_path(n1_id, n2_id)));
                }
                if let Some(next_vec) = self.priv_get_next_nodes(&graph_data, node) {
                    for entry in next_vec {
                        connect_heap.push(Reverse(entry));
                    }
                }
            } else {
                return None;
            }
        }
    }

    pub fn priv_run_bel(&mut self, graph_data: &Graph, n1_id: usize, n2_id: usize) -> Option<Vec<String>> {
        let negative_loop_at: usize = graph_data.nodes.len();
        for i in 0..=negative_loop_at {
            for (node_id, e_data) in &graph_data.adjacency {
                if let Some(&my_entry) = self.connection_map.get(node_id) {
                    for e in e_data {
                        if e.dir == -1 {continue} else if e.dir == 0 && e.weight < 0 && my_entry.1 != i64::MAX {
                            self.has_negative_loop = true;
                            return None;
                        }
                        if let Some(connection_entry) = self.connection_map.get_mut(&e.n2) {
                            if my_entry.1 != i64::MAX && my_entry.1 + e.weight < connection_entry.1 {
                                if i == negative_loop_at {
                                    self.has_negative_loop = true;
                                    return None;
                                }
                                connection_entry.1 = my_entry.1 + e.weight;
                                connection_entry.0 = Some(*node_id);
                            }
                        }
                    }
                }
            }
        }
        if let Some(n2_edge) = self.connection_map.get(&n2_id) {
            if n2_edge.1 == i64::MAX {
                return None;
            }
            return Some(graph_data.convert_to_names(self.priv_construct_path(n1_id, n2_id)));
        }
        return None;
    }

    pub fn run(&mut self, graph_data: &Graph, n1: &str, n2: &str) -> Option<Vec<String>> {
        if self.locked {return None};
        self.locked = true;

        if let Some(n1_id) = graph_data.get_node_id(n1) && let Some(n2_id) = graph_data.get_node_id(n2) {
            let mut use_bell: bool = false;
            for (_, id) in &graph_data.nodes {
                self.connection_map.insert(*id, (None, if *id == n1_id {0} else {i64::MAX}));
                
                if !use_bell {
                    if let Some(edge_vec) = graph_data.adjacency.get(&id) {
                        for e in edge_vec {
                            if e.weight < 0 {
                                use_bell = true;
                                break;
                            }
                        }
                    }
                }
            }

            if use_bell {
                return self.priv_run_bel(&graph_data, n1_id, n2_id);
            } else {
                return self.priv_run_djk(&graph_data, n1_id, n2_id);
            }
        }
        return None;
    }
}

pub struct CHU {
    pub edges: Vec<(String, String, i64)>,
    pub total_weight: i64,
    locked: bool,
}

impl CHU {
    pub fn new() -> Self {
        return CHU {
            edges: Vec::new(),
            total_weight: 0,
            locked: false,
        };
    }

    fn priv_solve(n: usize, root: usize, edges: &[(usize, usize, i64)]) -> Option<Vec<usize>> {
        let mut best_in: Vec<Option<usize>> = vec![None; n];
        for (i, &(u, v, w)) in edges.iter().enumerate() {
            if u == v || v == root {continue};
            if best_in[v].map_or(true, |b| w < edges[b].2) {
                best_in[v] = Some(i);
            }
        }
        if (0..n).any(|v| v != root && best_in[v].is_none()) {return None};
        let parent = |v: usize| edges[best_in[v].unwrap()].0;

        let mut cycle_of: Vec<Option<usize>> = vec![None; n];
        let mut walked_by: Vec<Option<usize>> = vec![None; n];
        let mut cycles: usize = 0;
        for start in 0..n {
            let mut v = start;
            while v != root && walked_by[v].is_none() {
                walked_by[v] = Some(start);
                v = parent(v);
            }

            if v != root && walked_by[v] == Some(start) {
                let mut x = v;
                loop {
                    cycle_of[x] = Some(cycles);
                    x = parent(x);
                    if x == v {break};
                }
                cycles += 1;
            }
        }
        if cycles == 0 {
            return Some((0..n).filter(|&v| v != root).map(|v| best_in[v].unwrap()).collect());
        }

        let mut new_id: Vec<usize> = vec![0; n];
        let mut new_n: usize = cycles;
        for v in 0..n {
            new_id[v] = match cycle_of[v] {
                Some(c) => c,
                None => {new_n += 1; new_n - 1},
            };
        }
        let mut new_edges: Vec<(usize, usize, i64)> = Vec::new();
        let mut came_from: Vec<usize> = Vec::new();
        for (i, &(u, v, w)) in edges.iter().enumerate() {
            if new_id[u] == new_id[v] {continue};
            let w = if cycle_of[v].is_some() { w - edges[best_in[v].unwrap()].2 } else { w };
            new_edges.push((new_id[u], new_id[v], w));
            came_from.push(i);
        }
        let picked = Self::priv_solve(new_n, new_id[root], &new_edges)?;

        let mut tree: Vec<usize> = picked.iter().map(|&j| came_from[j]).collect();
        let mut entered: Vec<bool> = vec![false; n];
        for &i in &tree {
            entered[edges[i].1] = true;
        }
        for v in 0..n {
            if cycle_of[v].is_some() && !entered[v] {
                tree.push(best_in[v].unwrap());
            }
        }
        return Some(tree);
    }

    pub fn run(&mut self, graph_data: &Graph, n1: &str) -> Option<Vec<String>> {
        if self.locked {return None};
        self.locked = true;

        let root_id = graph_data.get_node_id(n1)?;
        let ids: Vec<usize> = graph_data.nodes.values().copied().collect();
        let index: HashMap<usize, usize> = ids.iter().enumerate().map(|(i, &id)| (id, i)).collect();
        let mut edges: Vec<(usize, usize, i64)> = Vec::new();
        for (from, e_data) in &graph_data.adjacency {
            for e in e_data {
                if e.dir == -1 {continue};
                edges.push((index[from], index[&e.n2], e.weight));
            }
        }

        let tree = Self::priv_solve(ids.len(), index[&root_id], &edges)?;
        let name = |i: usize| graph_data.get_node_name(ids[i]).unwrap();
        let mut children: HashMap<usize, Vec<usize>> = HashMap::new();
        for &i in &tree {
            let (u, v, w) = edges[i];
            children.entry(u).or_default().push(v);
            self.edges.push((name(u), name(v), w));
            self.total_weight += w;
        }

        let mut order: Vec<String> = Vec::new();
        let mut queue: VecDeque<usize> = VecDeque::from([index[&root_id]]);
        while let Some(u) = queue.pop_front() {
            order.push(name(u));
            if let Some(c) = children.get(&u) {
                queue.extend(c);
            }
        }
        return Some(order);
    }
}