---
"@nerima-games/mx-redstone": minor
---

Continue a saved circuit instead of restarting it. A host that saves the level `observeSignalLevel` reports for a repeater, comparator or torch can pass it back as `emits` in the first snapshot that contains the component, and the circuit goes on from that tick: a door behind a locked repeater, a comparator or a two-torch latch stays open. A dispenser, dropper or note block that arrives already powered by the restored circuit does not act again, unless the host passes `triggered`. Later snapshots do not read `emits` for these kinds, and a component without it starts off as before. The remaining delay of a repeater, a torch's burnout, the remaining time of a button, plate, target or observer, and an action a dispenser or dropper had scheduled are not restored.

Public API: the existing optional `RedstoneComponentSnapshot.emits` now has a meaning for `repeater`, `comparator` and `torch`, which ignored it before. No names or required members are added.
