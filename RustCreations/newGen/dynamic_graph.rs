use std::collections::HashSet;
use std::collections::HashMap;
use std::collections::BinaryHeap;
use std::cmp::Reverse;

struct Edge {
    n2: usize,
    dir: i8,
    weight: i64,
}

struct Graph {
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
    pub fn has_adjacency(&self, id: usize) -> bool {
        return self.adjacency.contains_key(&id);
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
}

struct BFS {
    explored: HashSet<usize>,
    trail: Vec<Vec<usize>>,
}

impl BFS {
    pub fn new() -> Self {
        return BFS {
            explored: HashSet::new(),
            trail: Vec::new(),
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

    pub fn run(mut self, graph_data: &Graph, n1: &str, n2: &str) -> Option<Vec<String>> {
        if let Some(n1_id) = graph_data.get_node_id(n1) && let Some(n2_id) = graph_data.get_node_id(n2) {
            self.trail.push(vec![n1_id]);
            self.explored.insert(n1_id);
            loop {
                let mut next_trail: Vec<Vec<usize>> = Vec::new();
                for v in &self.trail {
                    let mut nv: Vec<usize> = self.priv_get_next_nodes(&graph_data, v.last().copied().unwrap());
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

struct DFS {
    explored: HashSet<usize>,
}

impl DFS {
    pub fn new() -> Self {
        return DFS {
            explored: HashSet::new(),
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

    pub fn run(mut self, graph_data: &Graph, n1: &str, n2: &str) -> Option<Vec<String>> {
        if let Some(n1_id) = graph_data.get_node_id(n1) && let Some(n2_id) = graph_data.get_node_id(n2) {
            if n1_id == n2_id {return Some(vec![n1.to_string()])}
            self.explored.insert(n1_id);
            if let Some(mut path) = self.priv_recursive_run(&graph_data, n1_id, n2_id, 0) {
                return Some(graph_data.convert_to_names(path));
            }
        }
        return None;
    }
} 

struct DJK {
    explored: HashSet<usize>,
    connection_map: HashMap<usize, (Option<usize>, i64)>,
}

impl DJK {
    pub fn new() -> Self {
        return DJK {
            explored: HashSet::new(),
            connection_map: HashMap::new(),
        };
    }

    pub fn priv_get_next_nodes(&mut self, graph_data: &Graph, node_id: usize) -> Option<Vec<(i64, usize)>> {
        if let Some(&my_entry) = self.connection_map.get(&node_id) {
            if let Some(node_connections) = graph_data.adjacency.get(&node_id) {
                let mut return_vec: Vec<(i64, usize)> = Vec::new();
                for e in node_connections {
                    if e.dir == -1 {continue};
                    if let Some(mut connection_entry) = self.connection_map.get_mut(&e.n2) {
                        if my_entry.1 + e.weight < connection_entry.1 {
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

    pub fn run(mut self, graph_data: &Graph, n1: &str, n2: &str) -> Option<Vec<String>> {
        if let Some(n1_id) = graph_data.get_node_id(n1) && let Some(n2_id) = graph_data.get_node_id(n2) {
            for (_, id) in &graph_data.nodes {
                self.connection_map.insert(*id, (None, if *id == n1_id {0} else {i64::MAX}));
            }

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
                    break;
                }
            }
        }
        return None;
    }
}

struct CLE {

}

impl CLE {
    pub fn new() -> Self {
        return CLE {
            explored: HashSet::new(),
            connection_map: HashMap::new(),
        };
    }
    pub fn run(mut self, graph_data: &Graph) -> Option<Vec<String>> {
        
    }
}

fn main() {
    let mut test_graph = Graph::new();
}