/*
Exercise: a game character
Part 1: write the struct and its impl

Make a struct Player with three fields:

name, a String
health, an i32
inventory, a Vec<String>

Make it printable with {:?}.

Then write these in impl Player. You choose &self, &mut self or self for each one.

Function	What it does
new	takes a name (&str), returns a Player with 100 health and an empty inventory
is_alive	true if health is above 0
take_damage	subtracts an amount from health. Health never goes below 0.
heal	adds an amount to health. Health never goes above 100.
pick_up	adds an item name (&str) to the inventory
has_item	true if the inventory contains that item name
drop_item	removes that item from the inventory. Returns true if it was there, false if not.
describe	returns a new String like Ferris (100 hp) carrying 3
retire	gives back the inventory (Vec<String>), and the Player is used up
*/

struct Player {
    name: String,
    health: i32,
    inventory: Vec<String>
}

impl Player {
    fn new(name: String) -> Player {
        let new_inventory: Vec<String> = Vec::new();
        return Player{name: name, health: 100, inventory: new_inventory};
    }
    fn is_alive(&self) -> bool {
        return if self.health > 0 {true} else {false}; 
    }
    fn take_damage(&mut self, amount: i32) {
        self.health = std::cmp::max(self.health - amount, 0);
    }
    fn heal(&mut self, amount: i32) {
        self.health = std::cmp::min(self.health + amount , 0);
    }
    fn pick_up(&mut self, item: &str) {
        self.inventory.push(item.to_string());
    }
    fn get_item_index(&self, search_for: &str) -> Option<usize> {
        let mut i: usize = 0;
        for item in &self.inventory {
            if item == search_for {
                return Some(i);
            }
            i++;
        }
        return None;
    }
    fn has_item(&self, search_for: &str) -> bool {
        if Some(self.get_item_index(search_for)) == None {
            return false;
        }
        return true;
    } 
    fn drop_item(&mut self, search_for: &str) -> bool {
        let i: Option<usize> = self.get_item_index(search_for);
        if () {return false};
        self.inventory.remove(i);
        return true;
    }
    fn stringify_inventory(&self) -> String {
        let mut s: String = String::new();
        for item in &self.inventory {
            s.push_str(item);
            s.push_str(", ");
        }
        return s;
    }
    fn describe(&self) -> String {
        return String::from("{self.name}: {self.health}/100, Inventory:{self.stringify_inventory()}");
    }
    fn retire(&self) {
    }
}