//print_score	takes an i32 and prints score: 7
fn print_score(v: &i32) {
    print!("{v}");
}

//reset	sets that i32 to 0
fn reset(v: &mut i32) {
    *v = 0;
}

//biggest	takes an array of 5 i32, returns the biggest number
fn biggest(arr: &[i32]) -> Option<i32> {
    if arr.len() == 0 {
        return None;
    }
    let mut v: i32 = arr[0];
    for i in 1..arr.len() {
        if v < arr[i] {
            v = arr[i];
        }
    }
    return Some(v);
}

//add_one_to_each	adds 1 to every number in an array of 5 i32
fn add_one_to_each(arr: &mut [i32]) {
    for i in 0..arr.len() {
        arr[i] += 1;
    }
}

//char_count	takes some text, returns how many characters it has
fn char_count(c: &str) -> usize {
    let c_v: Vec<char> = c.chars().collect();
    return c_v.len();
}

//exclaim	adds ! to the end of a String
fn exclaim(c: &mut String) {
    c.push('!');
}

//add_score	takes a Vec<i32> and a number, pushes the number into the Vec
fn add_score(v: &mut Vec<i32>, n: i32) {
    v.push(n);
}

//sum_all	takes a Vec<i32>, returns the total of all its numbers
fn sum_all(v: &Vec<i32>) -> i32 {
    let mut s: i32 = 0;
    for i in 0..v.len() {
        s += v[i];
    }
    return s;
}

//swap_ends	swaps the first and last number of an i32 list. Does nothing if it has fewer than 2.
fn swap_ends(v: &mut [i32]) {
    if v.len() < 2 {
        return;
    }
    let f_value: i32 = v[0];
    let last_index: usize = v.len()-1;
    v[0] = v[last_index];
    v[last_index] = f_value;
}

//count_above	takes a Vec<i32> and a limit, returns how many numbers are bigger than the limit
fn count_above(v: &Vec<i32>, l: i32) -> usize {
    let mut c: usize = 0;
    for n in v {
        if *n > l {
            c += 1;
        }
    }
    return c;
}

//longest	takes a list of Strings, returns the address of the longest one (not a copy). Ties: the first wins. Empty list: return None.
fn longest(v: &[String]) -> Option<&String> {
    if v.len() == 0 {
        return None;
    }
    let mut largest_len: usize = v[0].len();
    let mut largest_index: usize = 0;
    for i in 1..v.len() {
        let i_len: usize = v[i].len();
        if i_len > largest_len {
            largest_len = i_len;
            largest_index = i;
        }
    }
    return Some(&v[largest_index]);
}

//make_greeting	takes a name, returns a new String like Hi, cat!
fn make_greeting(s: &str) -> String {
    let r_s: String = format!("Hi, {s}!");
    return r_s;
}

//shout_all	changes every String in a Vec<String> to uppercase, in place
fn shout_all(v: &mut Vec<String>) {
    for i in 0..v.len() {
        v[i] = v[i].to_uppercase();
    }
}

//total_len	returns the total number of bytes across all the Strings in a list
fn total_len(v: &Vec<String>) -> usize {
    let mut byte_count = 0;
    for w in v {
        byte_count += w.len();
    }
    return byte_count;
}

//move_all	takes two Vec<i32>, moves every number from the first onto the end of the second. The first ends up empty.
fn move_all(v1: &mut Vec<i32>, v2: &mut Vec<i32>) {
    for i in 0..v1.len() {
        v2.push(v1[i]);
    }
    v1.clear();
}