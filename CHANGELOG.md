# @nerima-games/mx-redstone

## 0.9.0

### Minor Changes

- Continue a saved circuit instead of restarting it. A host that saves the level `observeSignalLevel` reports for a repeater, comparator or torch can pass it back as `emits` in the first snapshot that contains the component, and the circuit goes on from that tick: a door behind a locked repeater, a comparator or a two-torch latch stays open. A dispenser, dropper or note block that arrives already powered by the restored circuit does not act again, unless the host passes `triggered`. Later snapshots do not read `emits` for these kinds, and a component without it starts off as before. The remaining delay of a repeater, a torch's burnout, the remaining time of a button, plate, target or observer, and an action a dispenser or dropper had scheduled are not restored.
  
  Public API: the existing optional `RedstoneComponentSnapshot.emits` now has a meaning for `repeater`, `comparator` and `torch`, which ignored it before. No names or required members are added.

## 0.8.0

### Minor Changes

- Time a pressure plate the way vanilla does when the host reports who stands on it. A host sets the new optional snapshot fields `plate` (`'wooden'`, `'stone'`, `'light-weighted'` or `'heavy-weighted'`) and `occupants` (`living` and `other` entity counts, non-negative integers). An idle plate powers on the tick an occupant arrives. A powered plate then ignores arrivals and departures until its re-check, which comes every 10 redstone ticks (20 game ticks) for a wooden or stone plate and every 5 (10 game ticks) for a weighted plate. The re-check counts again: someone still there keeps the plate powered and a weighted plate takes the new strength, and nobody there releases it. A stone plate counts living entities only; the other kinds count every entity. A plate without `plate` keeps the `active` and `emits` the host declares, so existing snapshots are unaffected.
  
  Public type changes: no required member is added. `PressurePlateKind`, `PlateOccupants`, `OccupantCount`, `plateOccupantSignal`, `plateCheckTicks` and `PlateTimer` are new exports; `RedstoneComponentSnapshot` and `Component` gain the optional `plate` and `occupants`; `TimedCircuitState.plates`, `TimedCircuitWithBlockPower.plates` and `RedstoneCellTimers.plate` are new fields.

- Let a comparator read a container through a block that conducts redstone, as vanilla does. When the block directly behind a comparator is not a container and the host's `RedstoneHostLookup.isRedstoneConductiveAt` says it conducts, `componentForBlock` and `redstoneSnapshotFromRealm` now read the container one block further back through `readContainerSlots`; `inputFrom` stays on the block directly behind. A host that does not supply `isRedstoneConductiveAt` sees no change. Vanilla reads through only when that block carries less than 15 power, and this snapshot step cannot know that, so a block carrying 15 is also read through.
  
  No public type changes.

- Open and close both halves of a door when either half is powered, as vanilla does. When a host passes a door's packed state, `componentForBlock` now sets the new optional snapshot field `otherHalf` (the cell above a lower half or below an upper half), and the runtime emits the same `powered` transition for both halves when power reaches either one. A door without packed state, or whose `otherHalf` cell is not in the snapshot, follows its own power as before.
  
  Public type changes: `RedstoneComponentSnapshot` gains the optional `otherHalf`. No required member is added.

- Delay a dispenser's and a dropper's `RedstoneTriggerEvent` by two redstone ticks (four game ticks) after the rising edge that powers it, as vanilla does. The event is emitted even if power is lost before it is due, and its `facing` is read from the snapshot of the tick it fires in. Note-block triggers are still emitted in the tick power arrives. Hosts therefore see `dispenser` and `dropper` trigger events two redstone ticks later than before, and a host that syncs a snapshot without the block in between sees none.

- Expose a read-only query for hopper and dispenser power conditions.

- Delay a lit redstone lamp's switch-off by two redstone ticks (four game ticks) after it loses power, as vanilla does. The `lit: true` transition is still emitted in the tick power arrives, and a lamp that is removed from the snapshot is still reported unlit at once. Hosts see the `lit: false` `LampTransition` two redstone ticks later than before, and see none if the lamp is powered again when the delay expires.

- Extend short repeater input pulses to the configured delay.

- Expose `observeSignalLevel(runtime, dimension, position)`, a read-only query for the signal level (0-15) of the redstone component at a position. Wire and sources report their own level, so a comparator reports its output; every other component reports the level driving it.

- Keep a target block powered after a projectile hit, as vanilla does. A host reports a hit with the new `RedstoneWorldRuntimeService.hitTarget(dimension, position, hit)`. `TargetHit` gains an optional `projectile` (`TargetProjectile`: `'arrow'`, `'trident'` or `'other'`) that the host chooses; a hit without it counts as `'other'`, so existing `targetSignal` callers are unaffected. A hit holds the target for 10 redstone ticks (20 game ticks) for an arrow or trident and 4 redstone ticks (8 game ticks) otherwise, at the signal strength of the first hit. A hit while the target is still held changes neither the strength nor the release, as in vanilla's `TargetBlock`. A target that nothing has hit keeps the `active` and `emits` the host declares.
  
  Public type changes: `hitTarget` is a new required member of `RedstoneWorldRuntimeService`, so a hand-written implementation of that service must add it; `targetHoldTicks`, `TargetProjectile` and `TargetTimer` are new exports; `TimedCircuitState.targets`, `TimedCircuitWithBlockPower.targets`, `RedstoneCellTimers.target` and `RedstoneWorldState.pendingTargetHits` are new fields.

- Attempt to relight burned-out torches after 80 redstone ticks.

### Patch Changes

- Update vulnerable Vite and semver dependencies.

## 0.7.1

### Patch Changes

- Pin `@nerima-games/mc-sim` to 0.11.1 and `@nerima-games/mc-worldgen` to 0.9.1.

- Document the 0.7.0 release details omitted from its notes: `@nerima-games/mc-kernel` 0.17.0, `@nerima-games/mc-sim` 0.11.0, and `@nerima-games/mc-worldgen` 0.9.0 pins. The adapter maps `sticky_piston` to a sticky piston component using its `facing` and `extended` state, and `redstone_wall_torch` to a torch component using its `lit` state and `facing` to locate its inversion source.

## 0.7.0

### Minor Changes

- [#55](https://github.com/nerima-games/mx-redstone/pull/55) [`0879699`](https://github.com/nerima-games/mx-redstone/commit/0879699b265201d2f9c7a8cdfcea8795789a8b2e) Thanks [@takeokunn](https://github.com/takeokunn)! - Read redstone component facing, delay, mode, and powered state from encoded block state, and advance the runtime on simulation ticks.

## 0.6.1

### Patch Changes

- Add optional solid-block redstone conduction support. `RedstoneHostBlock.strongPowerTo` carries lever and button attachment positions into component snapshots. The optional `RedstoneHostLookup.isButtonActive` callback defaults to inactive when omitted. Hosts must provide `strongPowerTo` on applicable host blocks and pass the `isRedstoneConductiveAt` callback to `syncSnapshot` to enable conduction; omitting either keeps the existing behavior for that path.

- Expose internal power tick provenance helpers and result types for debugging, add a browser debug UI for 23 redstone scenarios, and expand runtime verification coverage.

## 0.6.0

### Minor Changes

- Pin `@nerima-games/mc-sim` to `0.9.0` and `@nerima-games/mc-worldgen` to `0.8.0`.

## 0.5.0

### Minor Changes

- Adopt Effect 4. Add hopper transfer candidate selection and dispenser action planning. Publish QA placement fixtures at `@nerima-games/mx-redstone/qa/redstone-placement-items`, and document piston planning operations for host integration.

- Pin `@nerima-games/mc-kernel` to 0.14.0 and `@nerima-games/mc-sim` to 0.7.1. Use the simulator plan API to combine lamp, piston, hopper transfer, and cooldown changes from one world snapshot into a single commit. If planning or commit fails, restore the entire drained event batch; publish redstone events only after commit succeeds. Powered hoppers continue to advance cooldown while item transfer is disabled.

## 0.4.0

### Minor Changes

- [#31](https://github.com/nerima-games/mx-redstone/pull/31) [`ff1eac7`](https://github.com/nerima-games/mx-redstone/commit/ff1eac7ae179970130310e7b565295fd4b9f0972) Thanks [@takeokunn](https://github.com/takeokunn)! - Enforce the no-type-assertion lint rule as an error and align documentation with the current public package boundary.

## 0.3.3

### Patch Changes

- [#20](https://github.com/nerima-games/mx-redstone/pull/20) [`d50aa71`](https://github.com/nerima-games/mx-redstone/commit/d50aa711689a614bd1bc41a0343e81965175312a) Thanks [@takeokunn](https://github.com/takeokunn)! - Renamed `domain/timed-power-graph.ts` and `test/timed-power-graph.test.ts` to `domain/power-timing.ts` and `test/power-timing.test.ts` — no behaviour change, just the evidence path the cross-repo feature catalog's `redstone/repeater-and-sticky-piston` row has always declared for repeater delay and button pulse timing.
  
  Fixed a latent mislabel found while renaming: the per-tick override `advanceTimedCircuit` builds for a resolved repeater was tagged `kind: 'observer'`. It produced the correct result today only because `power-graph.ts` happened to route an `active`-bearing observer and an `active`-bearing repeater through code that agreed on the number — a coincidence a future change to either path could have silently broken. The override is now tagged `'repeater'`, and `power-graph.ts` recognises an `active`-bearing repeater as pre-resolved rather than re-deriving its output from a rear input the override never carried.
  
  Added coverage for two angles the existing suite did not reach: a non-clock timed circuit reaching a true fixed point (state stops changing under further ticks rather than drifting), and a repeater's delay holding at the exact redstone-tick count across several frame rates that do not divide the fixed tick length evenly — so a delay boundary landing mid-frame is exercised, not just one that lands on a tick.

## 0.3.2

### Patch Changes

- [#18](https://github.com/nerima-games/mx-redstone/pull/18) [`23a318c`](https://github.com/nerima-games/mx-redstone/commit/23a318c9642dc6736b9d4df795346560a8b23d62) Thanks [@takeokunn](https://github.com/takeokunn)! - Align internal pins to the current published versions
  
  - `@nerima-games/mc-sim` to 0.4.2
  - `@nerima-games/mc-worldgen` to 0.3.2
  Each of these upstream releases contained a pin change and no source change,
  so no behaviour moves with this bump.

## 0.3.1

### Patch Changes

- [#16](https://github.com/nerima-games/mx-redstone/pull/16) [`d0e0027`](https://github.com/nerima-games/mx-redstone/commit/d0e002779a70f6a3160e3697a27ad56c3bca4d22) Thanks [@takeokunn](https://github.com/takeokunn)! - Align pinned `@nerima-games/*` dependency versions with the current org release set: `mc-kernel` 0.5.1 -> 0.7.0, `mc-sim` 0.1.39 -> 0.4.1, `mc-worldgen` 0.1.14 -> 0.3.1. No source change: `mc-sim` and `mc-worldgen` are declared dependencies this package does not yet import from, and the one `mc-kernel` surface this package consumes (`blockIdOf`, `capabilityOfBlockId`, `isBlockType`, the `pistonImmovable` capability flag) is unchanged in shape and behavior across the jump.

## 0.3.0

### Minor Changes

- [#14](https://github.com/nerima-games/mx-redstone/pull/14) [`719e88a`](https://github.com/nerima-games/mx-redstone/commit/719e88aca7a34f389043d653cf47344020450cc8) Thanks [@takeokunn](https://github.com/takeokunn)! - Add the redstone host boundary: componentForBlock (the component roster this package always owned), kernelPistonCapabilities, and a host Port (lookup + write) with snapshot-in / events-out helpers, so a host runs redstone without reimplementing the per-tick sync-run-drain loop.

- [#14](https://github.com/nerima-games/mx-redstone/pull/14) [`719e88a`](https://github.com/nerima-games/mx-redstone/commit/719e88aca7a34f389043d653cf47344020450cc8) Thanks [@takeokunn](https://github.com/takeokunn)! - Add the host boundary this repository's stages cross: `src/application/redstone-host-port.ts` exports `RedstoneHostRealm`/`RedstoneHostLookup`/`RedstoneHostWritePort`/`RedstoneHostBlock`, `redstoneSnapshotFromRealm`, `applyRedstoneHostEvents`, `componentForBlock`, and `kernelPistonCapabilities`. A host implements the Port against its own block-world state instead of reimplementing block classification and drain-event dispatch itself.

### Patch Changes

- [#13](https://github.com/nerima-games/mx-redstone/pull/13) [`2af2ea5`](https://github.com/nerima-games/mx-redstone/commit/2af2ea565bb15c641fbe2b80d13c84dcc68100f9) Thanks [@takeokunn](https://github.com/takeokunn)! - Complete the org toolchain devDependency pin set: knip 6.33.0 (its verify gate arrives in Wave 3; the pin belongs to the Wave 0 table) plus @effect/vitest 0.30.0 where it was missing.

## 0.2.8

### Patch Changes

- [#11](https://github.com/nerima-games/mx-redstone/pull/11) [`088378b`](https://github.com/nerima-games/mx-redstone/commit/088378be7aa72ce66d408135dd58ea6d66c74009) Thanks [@takeokunn](https://github.com/takeokunn)! - Toolchain frozen to org pin set (TypeScript 7.0.2, vitest 4.1.11, effect 3.22.1, node 24, pnpm 11.24.0); build switched to tsc emit; release workflow added

## 0.2.1

### Patch Changes

- Remove lint regressions introduced by the torch burnout implementation without changing its behavior or API.

## 0.2.0

### Minor Changes

- Model vanilla redstone torch burnout and cooldown in the deterministic timed circuit API.

- [#1](https://github.com/nerima-games/mx-redstone/pull/1) [`c04345f`](https://github.com/nerima-games/mx-redstone/commit/c04345fd45e3aeccd8b4f6d13e07617995519df0) Thanks [@takeokunn](https://github.com/takeokunn)! - Declare `@nerima-games/mc-kernel`, `@nerima-games/mc-sim` and `@nerima-games/mc-worldgen` as
  `dependencies`, matching the parents this repository's `docs/architecture.md` has always
  declared (Tier3, `redstone -> sim`, `redstone -> worldgen`, plus the universally-importable
  `mc-kernel`). Until now `package.json#dependencies` listed only `effect`, a drift between the
  declared and the packaged dependency graph tracked by `DEPENDENCY_POLICY.md` §4. All three
  packages are now published, so the declaration is also installable.

  This is a packaging correction, not a behavioural change: no source in `src/` imports any of
  these packages yet (`domain/frame-contract.ts` and `domain/position-key.ts` remain provisional
  local stand-ins for `mc-kernel` until this repository actually repoints its imports).

### Patch Changes

- [`a494cfb`](https://github.com/nerima-games/mx-redstone/commit/a494cfb8cf0bd87b68f9f8fc4f3dcda609c1066a) Thanks [@takeokunn](https://github.com/takeokunn)! - Correct the documented wire signal boundary and pin cyclic propagation and piston isolation with regression tests.

- [`4681323`](https://github.com/nerima-games/mx-redstone/commit/46813233c37d2b2136a378b3f149217c7c74c2de) Thanks [@takeokunn](https://github.com/takeokunn)! - Add directional piston extension plans, sticky retraction, atomic application, and powered runtime transitions.
