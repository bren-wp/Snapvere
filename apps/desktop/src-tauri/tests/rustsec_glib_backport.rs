// Snapvere by Brendigo
#![cfg(target_os = "linux")]
use gtk::glib::{variant::ToVariant, Variant};

#[test]
fn variant_string_iterator_preserves_forward_and_reverse_values() {
    let v = Variant::array_from_iter::<String>([
        "zero".to_variant(),
        "one".to_variant(),
        "two".to_variant(),
        "three".to_variant(),
    ]);
    let mut iter = v.array_iter_str().unwrap();
    assert_eq!(iter.next(), Some("zero"));
    assert_eq!(iter.next_back(), Some("three"));
    assert_eq!(iter.nth(1), Some("two"));
    assert_eq!(iter.next(), None);
    assert_eq!(v.array_iter_str().unwrap().last(), Some("three"));
}
