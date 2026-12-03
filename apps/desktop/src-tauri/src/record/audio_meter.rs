// Snapvere by Brendigo
//! Peak level of the mixed PCM16 samples actually submitted to the encoder.

pub(super) fn peak_permille(samples: impl Iterator<Item = i16>) -> u16 {
    let peak = samples.map(i16::unsigned_abs).max().unwrap_or(0);
    (u32::from(peak) * 1000 / 32768) as u16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pcm_peak_is_bounded_and_handles_signed_minimum() {
        assert_eq!(peak_permille(std::iter::empty()), 0);
        assert_eq!(peak_permille([0, 0].into_iter()), 0);
        assert_eq!(peak_permille([16384, -8192].into_iter()), 500);
        assert_eq!(peak_permille([i16::MIN, i16::MAX].into_iter()), 1000);
    }
}
