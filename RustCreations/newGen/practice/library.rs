use std::collections::HashMap;
use std::collections::HashSet;

struct Library {
    books: HashMap<String, Book>,
    borrowers: HashSet<String>,
}

struct Book {
    title: String,
    author: Stirng,
    date: usize,
    borrowed: Option<String>,
}

fn returnOwnedString(data: Option<&str>) -> Option<String> {
    if let Some(string_slice) = data {
        return Some(string_slice.to_owned());
    }
    return None;
}

fn returnUsizeFromOString(data: Option<&str>) -> Option<usize> {
    if let Some(string_slice) = data { 
        match string_slice.parse::<usize> {
            Ok(n) => return Some(n),
            Err() => return None,
        }
    }
    return None;
}

fn commandAdd(lib: &mut Library, title: String, author: String, date: usize) {
    if lib.contains_key(title) {return};
    let newBook: Book = Book{title: title, author: author, date: date};
    lib.books.insert(title.to_owned(), newBook);
}

fn commandBorrow(lib: &mut Library, title: String, borrower: String) -> Option<Book> {
    if !lib.contains_key(title) {return None};
    let 
}

fn executeCommand(lib: &mut Library, command: String) -> Option<Book> {
    let segments: Vec<&str> = command.split(';').collect();
    if segments.len() < 1 {return None};

    let command: Vec<&str> = segments.get(0).split(' ').collect();
    if command.len() < 1 {
        command.push(segments.get(0));
    }

    let commandName: &str = command.get(0);
    match commandName {
        "add" => {
            let param1: Option<String> = returnOwnedString(command.get(1));
            let param2: Option<String> = returnOwnedString(segments.get(1));
            let param3: Option<usize> = returnUsizeFromOString(segments.get(2));
            if param1.is_none() || param2.is_none() || param3.is_none() {return None}; 
            commandAdd(lib, param1.unwrap(), param2.unwrap(), param3.unwrap());
            return None;
        },
        "borrow" => {
            let param1: Option<String> = returnOwnedString(command.get(1));
            let param2: Option<String> = returnOwnedString(segments.get(1));
            if param1.is_none() || param2.is_none() {return None}; 
            return commandBorrow(lib, param1.unwrap(), param2.unwrap());
        },
        "return" => {
            let param1: Option<String> = returnOwnedString(command.get(1));
            if param1.is_none() {return None}; 
            return commandReturn(lib, param1.unwrap());
        },
        "remove" => {
            let param1: Option<String> = returnOwnedString(command.get(1));
            if param1.is_none() {return None}; 
            return commandRemove(lib, param1.unwrap());
        },

        _ => return None;
    }
}

fn main() {

}