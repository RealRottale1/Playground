use std::collections::HashSet;

const N: usize = 3; // 1 to 24

type Cube = [[[u8; N]; N]; 6];
type Flat = [u64; 6 * N];

fn encode(raw_cube: Cube) -> Flat {
    let mut flattened_cube: Flat = [0; 6 * N];
    for (i, raw_side) in raw_cube.iter().enumerate() {
        let length: usize = raw_side.len();
        for (j, raw_row) in raw_side.iter().enumerate() {
            let mut flat_value: u64 = 0;
            for (k, raw_value) in raw_row.iter().enumerate() {
                flat_value += *raw_value as u64 * 6u64.pow((length - (k+1)) as u32);
            }
            flattened_cube[j + length * i] = flat_value;
        }
    }
    return flattened_cube;
}

fn decode(v: u64) -> [u8; N] {
    let mut return_data: [u8; N] = [0; N];
    for i in 0..return_data.len() {
        return_data[i] = (v / 6u64.pow((N - 1 - i) as u32) % 6) as u8;
    }
    return return_data;
}

fn flatten_starter_cube() -> Flat {
    let raw_cube: Cube = [
        [[0,0,0],[0,0,0],[0,0,0]], // Top
        [[0,0,0],[0,0,0],[0,0,0]], // Front
        [[0,0,0],[0,0,0],[0,0,0]], // Right
        [[0,0,0],[0,0,0],[0,0,0]], // Bottom
        [[0,0,0],[0,0,0],[0,0,0]], // Back
        [[0,0,0],[0,0,0],[0,0,0]], // Left
    ];
    return encode(raw_cube);
}

fn unflatten_cube(current_cube: &Flat) -> Cube {
    let mut return_data: Cube = [[[0; N]; N]; 6];
    for i in 0..current_cube.len() {
        let decoded: [u8; N] = decode(current_cube[i]);
        for j in 0..decoded.len() {
            return_data[i / N][i % N][j] = decoded[j];
        }
    }
    return return_data;
}

fn flatten_mutations(unflat_mutations: Vec<Cube>) -> Vec<Flat> {
    let mut return_data: Vec<Flat> = Vec::new();
    for raw_cube in &unflat_mutations {
        return_data.push(encode(*raw_cube));
    }
    return return_data;
}

fn generate_mutations(current_cube: &Flat) -> Vec<Flat> {
    // For each face: (outward normal, direction columns grow, direction rows grow)
    // x = right, y = up, z = toward you
    const FACES: [([i32; 3], [i32; 3], [i32; 3]); 6] = [
        ([0, 1, 0], [1, 0, 0], [0, 0, 1]),    // Top
        ([0, 0, 1], [1, 0, 0], [0, -1, 0]),   // Front
        ([1, 0, 0], [0, 0, -1], [0, -1, 0]),  // Right
        ([0, -1, 0], [0, 0, -1], [-1, 0, 0]), // Bottom
        ([0, 0, -1], [0, 1, 0], [-1, 0, 0]),  // Back
        ([-1, 0, 0], [0, 1, 0], [0, 0, 1]),   // Left
    ];
    let dot = |a: [i32; 3], b: [i32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

    let unflat_cube = unflatten_cube(current_cube);
    let n = unflat_cube[0].len() as i32;
    let m = n - 1;
    let mut unflat_mutations = Vec::new();

    for axis in 0..3 {
        let (u, v) = ((axis + 1) % 3, (axis + 2) % 3);
        for layer in 0..n {
            let mut turned = unflat_cube;
            // 1, 2 and 3 quarter turns of this layer
            for _ in 0..3 {
                let before = turned;
                for (f, &(normal, right, down)) in FACES.iter().enumerate() {
                    for row in 0..n {
                        for col in 0..n {
                            // 3D position of this sticker (doubled, so it stays an integer)
                            let mut p = [0; 3];
                            for a in 0..3 {
                                p[a] = n * normal[a] + (2 * col - m) * right[a] + (2 * row - m) * down[a];
                            }
                            if (p[axis].clamp(-m, m) + m) / 2 != layer {
                                continue; // not in the layer being turned
                            }
                            // rotate 90 degrees around the axis
                            let mut q = p;
                            q[u] = -p[v];
                            q[v] = p[u];
                            // turn the 3D position back into face, row, column
                            let g = FACES.iter().position(|face| dot(face.0, q) == n).unwrap();
                            let new_row = ((dot(q, FACES[g].2) + m) / 2) as usize;
                            let new_col = ((dot(q, FACES[g].1) + m) / 2) as usize;
                            turned[g][new_row][new_col] = before[f][row as usize][col as usize];
                        }
                    }
                }
                unflat_mutations.push(turned);
            }
        }
    }
    return flatten_mutations(unflat_mutations);
}

fn is_finished(mutation: &Flat) -> bool {
    let mut prior_color: Option<u8> = None;
    let mut used_color: [bool; 6] = [false; 6];
    let row_length: usize = mutation.len()/6;
    for i in 0..mutation.len() {
        if mutation[i] % ((6u64.pow(row_length as u32) - 1) / 5) == 0 {
            if i % row_length == 0 {
                prior_color = Some((mutation[i] % 6) as u8);
                if used_color[prior_color.unwrap() as usize] == true {return false};
                used_color[prior_color.unwrap() as usize] = true;
            } else {
                if prior_color.unwrap() != (mutation[i] % 6) as u8 {return false};
            }
            continue;
        }
        return false;
    }
    return true;
}

fn retrace_history(past_mutations: &Vec<Flat>, mutation_history: Vec<(usize, Option<usize>)>) -> Vec<Flat> {
    let mut return_data: Vec<Flat> = Vec::new();
    let mut current_index = mutation_history.len()-1;
    loop {
        return_data.push(past_mutations[mutation_history[current_index].0].clone());
        if let Some(prior_index) = mutation_history[current_index].1 {
            current_index = prior_index;
            continue;
        }
        return_data.reverse();
        return return_data;
    }
}

fn solve_cube(start_cube: Flat) -> Option<Vec<Flat>> {
    if is_finished(&start_cube) { return Some(vec![start_cube]); }
    let mut past_mutations: Vec<Flat> = vec![start_cube.clone()];
    let mut mutation_history: Vec<(usize, Option<usize>)> = vec![(0, None)]; // past_mutation[i], parent_history 
    let mut queue: Vec<Flat> = vec![start_cube];
    let mut next_queue: Vec<Flat>  = Vec::new();
    let mut history_offset: usize = 0;
    let mut seen: HashSet<Flat> = HashSet::from([start_cube]);
    loop {
        for i in 0..queue.len() {
            for mutation in generate_mutations(&queue[i]) {
                if seen.insert(mutation)  {
                    next_queue.push(mutation.clone());
                    past_mutations.push(mutation.clone());
                    mutation_history.push((past_mutations.len()-1, Some(history_offset)));
                    if is_finished(&mutation) {return Some(retrace_history(&past_mutations, mutation_history.clone()))};
                }
            }
            history_offset += 1;
        }
        queue = std::mem::take(&mut next_queue);
        if queue.len() == 0 {return None};
    }
}

fn display_solo_sector(unflat_cube: &Cube, index: usize) {
    for i in 0..N {
        print!("{: <1$}", "", N);
        for k in 0..N {
            if index == 0 {
                print!("{}", unflat_cube[index][i][k]);         // Top
            } else {
                print!("{}", unflat_cube[index][N - 1 - k][i]); // Bottom, Back
            }
        }
        print!("\n");
    }
}

fn display_left_front_right(unflat_cube: &Cube) {
    for i in 0..N {
        for k in 0..N { print!("{}", unflat_cube[5][k][N - 1 - i]); }
        for k in 0..N { print!("{}", unflat_cube[1][i][k]); }
        for k in 0..N { print!("{}", unflat_cube[2][i][k]); }
        print!("\n");
    }
}

fn display_solution(solved_path: Vec<Flat>) {
    for flattened_cube in solved_path {
        let unflattened_cube: Cube = unflatten_cube(&flattened_cube);
        display_solo_sector(&unflattened_cube, 0);
        display_left_front_right(&unflattened_cube);
        display_solo_sector(&unflattened_cube, 3);
        display_solo_sector(&unflattened_cube, 4);
        print!("\n");
    }
}

fn main() {
    let starting_cube: Flat = flatten_starter_cube();
    if let Some(solved_path) = solve_cube(starting_cube) {
        println!("solved in {} moves", solved_path.len() - 1);
        display_solution(solved_path);
    } else {
        print!("unable to solve rubix cube");
    }
}