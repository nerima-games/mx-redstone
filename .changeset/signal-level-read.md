---
"@nerima-games/mx-redstone": minor
---

Expose `observeSignalLevel(runtime, dimension, position)`, a read-only query for the signal level (0-15) of the redstone component at a position. Wire and sources report their own level, so a comparator reports its output; every other component reports the level driving it.
