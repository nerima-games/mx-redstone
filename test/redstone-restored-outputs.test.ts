import { describe, expect, it } from '@effect/vitest'
import {
  BlockPositionSchema,
  DimensionIdSchema,
  NonNegativeTickCount,
  type BlockPosition,
  type StageRegistration,
} from '@nerima-games/mc-kernel'
import { runStagesForTicks } from '@nerima-games/mc-sim'
import { Effect, Option, Schema } from 'effect'
import {
  RedstoneWorldRuntime,
  RedstoneWorldRuntimeLayer,
  observeSignalLevel,
  type RedstoneComponentSnapshot,
  type RedstoneWorldRuntimeService,
} from '../src/application/world-runtime'
import { makeRuntimeRedstoneStages } from '../src/stages/registration'
// eslint-disable-next-line sort-imports
import { FrameServicesLayer } from './frame-services'

const OVERWORLD = Schema.decodeUnknownSync(DimensionIdSchema)('overworld')

type Runtime = { readonly runtime: RedstoneWorldRuntimeService; readonly stages: ReadonlyArray<StageRegistration> }
type Parts = ReadonlyArray<RedstoneComponentSnapshot>
type SyncOptions = Parameters<RedstoneWorldRuntimeService['syncSnapshot']>[1]

const at = (x: number, z = 0): BlockPosition => Schema.decodeUnknownSync(BlockPositionSchema)({ x, y: 0, z })
const wire = (x: number, z = 0): RedstoneComponentSnapshot => ({ kind: 'wire', position: at(x, z) })
const lever = (active: boolean, x: number, z = 0): RedstoneComponentSnapshot => ({ active, kind: 'lever', position: at(x, z) })
const door = (x: number, z = 0): RedstoneComponentSnapshot => ({ kind: 'door', position: at(x, z) })
const torch = (position: BlockPosition, invertedBy: BlockPosition): RedstoneComponentSnapshot => ({ invertedBy, kind: 'torch', position })
const repeater = (x: number, delay = 1, sideInputs: ReadonlyArray<BlockPosition> = []): RedstoneComponentSnapshot => ({
  delayTicks: NonNegativeTickCount(delay),
  inputFrom: at(x - 1),
  kind: 'repeater',
  outputTo: at(x + 1),
  position: at(x),
  sideInputs,
})

const freshRuntime: Effect.Effect<Runtime> = Effect.gen(function* () {
  const runtime = yield* RedstoneWorldRuntime
  return { runtime, stages: yield* makeRuntimeRedstoneStages }
}).pipe(Effect.provide(RedstoneWorldRuntimeLayer), Effect.orDie)

const sync = ({ runtime }: Runtime, components: Parts, options?: SyncOptions) =>
  Effect.orDie(runtime.syncSnapshot({ components, dimension: OVERWORLD }, options))

const levelAt = ({ runtime }: Runtime, position: BlockPosition) =>
  Effect.map(Effect.orDie(observeSignalLevel(runtime, OVERWORLD, position)), Option.getOrThrow)

const levelsOf = (circuit: Runtime, components: Parts) =>
  Effect.forEach(components, ({ position }) => levelAt(circuit, position))

/** Runs whole redstone ticks and returns the door events the host would drain. */
const tick = ({ runtime, stages }: Runtime, count = 1) => Effect.gen(function* () {
  for (let done = 0; done < count; done += 1) {
    yield* runStagesForTicks(stages, NonNegativeTickCount(2))
  }
  const transitions = yield* runtime.drainPoweredComponentTransitions
  return transitions.map(({ position, powered }) => ({ powered, x: position.x, z: position.z }))
}).pipe(Effect.provide(FrameServicesLayer), Effect.orDie)

const triggersOf = ({ runtime }: Runtime) =>
  Effect.map(runtime.drainTriggerEvents, (events) => events.map(({ kind, position }) => ({ kind, x: position.x, z: position.z })))

/** What a host has after loading a world: the saved outputs, and doors as the save left them. */
const loaded = (saved: Runtime, components: Parts) => Effect.forEach(components, (component) =>
  Effect.map(levelAt(saved, component.position), (level): RedstoneComponentSnapshot => {
    if (component.kind === 'door') {
      return { ...component, powered: level > 0 }
    }
    return ['repeater', 'comparator', 'torch'].includes(component.kind)
      ? { ...component, emits: level }
      : component
  }))

/** Runs a restored copy beside the circuit it was saved from and expects the same levels and door events. */
const expectToContinue = (saved: Runtime, components: Parts, options?: SyncOptions) => Effect.gen(function* () {
  const restored = yield* freshRuntime
  yield* sync(restored, yield* loaded(saved, components), options)
  expect(yield* levelsOf(restored, components)).toStrictEqual(yield* levelsOf(saved, components))
  for (let count = 0; count < 12; count += 1) {
    expect(yield* tick(restored)).toStrictEqual(yield* tick(saved))
    expect(yield* levelsOf(restored, components)).toStrictEqual(yield* levelsOf(saved, components))
  }
})

const played = (steps: ReadonlyArray<Parts>, options?: SyncOptions) => Effect.gen(function* () {
  const circuit = yield* freshRuntime
  for (const components of steps) {
    yield* sync(circuit, components, options)
    yield* tick(circuit, 10)
  }
  return circuit
})

describe('outputs a host saved', () => {
  it.effect.each([1, 4])('keeps a door open behind a repeater with a delay of %i', (delay) => Effect.gen(function* () {
    const circuit = [lever(true, 0), wire(1), repeater(2, delay), wire(3), door(4)]
    const saved = yield* played([circuit])
    expect(yield* levelAt(saved, at(4))).toBeGreaterThan(0)
    yield* expectToContinue(saved, circuit)
  }))

  it.effect('keeps a comparator at the strength it had', () => Effect.gen(function* () {
    const comparator: RedstoneComponentSnapshot = {
      inputFrom: at(1), kind: 'comparator', mode: 'subtract', outputTo: at(3), position: at(2), sideInputs: [at(2, 1)],
    }
    const circuit = [lever(true, 0), wire(1), comparator, wire(3), door(4), wire(2, 1), wire(2, 2), wire(2, 3),
      { active: true, emits: 6, kind: 'target', position: at(2, 4) } satisfies RedstoneComponentSnapshot]
    const saved = yield* played([circuit])
    expect(yield* levelAt(saved, at(2))).toBe(11)
    yield* expectToContinue(saved, circuit)
  }))

  it.effect('keeps a locked repeater on after its input went off', () => Effect.gen(function* () {
    const locker: RedstoneComponentSnapshot = { ...repeater(2), inputFrom: at(2, 2), outputTo: at(2), position: at(2, 1) }
    const circuit = (input: boolean, lock: boolean) =>
      [lever(input, 1), repeater(2, 1, [at(2, 1)]), door(3), locker, lever(lock, 2, 2)]
    const saved = yield* played([circuit(true, false), circuit(true, true), circuit(false, true)])
    expect(yield* levelAt(saved, at(2))).toBe(15)
    yield* expectToContinue(saved, circuit(false, true))
  }))

  it.effect.each(['dispenser', 'dropper', 'note-block'] as const)('does not set off a %s they were already powering', (kind) => Effect.gen(function* () {
    const locker: RedstoneComponentSnapshot = { ...repeater(2), inputFrom: at(2, 2), outputTo: at(2), position: at(2, 1) }
    const circuit = (input: boolean, lock: boolean): Parts =>
      [lever(input, 1), repeater(2, 1, [at(2, 1)]), { kind, position: at(3) }, locker, lever(lock, 2, 2)]
    const saved = yield* played([circuit(true, false), circuit(true, true), circuit(false, true)])
    expect(yield* levelAt(saved, at(2))).toBe(15)
    expect(yield* triggersOf(saved)).toStrictEqual([{ kind, x: 3, z: 0 }])

    const restored = yield* freshRuntime
    yield* sync(restored, yield* loaded(saved, circuit(false, true)))
    yield* tick(restored, 12)
    expect(yield* triggersOf(restored)).toStrictEqual([])

    yield* sync(restored, circuit(false, false))
    yield* tick(restored, 4)
    yield* sync(restored, circuit(true, false))
    yield* tick(restored, 4)
    expect(yield* triggersOf(restored)).toStrictEqual([{ kind, x: 3, z: 0 }])
  }))

  it.effect('set off a dispenser that was off when its circuit comes on', () => Effect.gen(function* () {
    const circuit = (input: boolean): Parts => [lever(input, 0), repeater(1), { kind: 'dispenser', position: at(2) }]
    const saved = yield* played([circuit(false)])
    const restored = yield* freshRuntime
    yield* sync(restored, yield* loaded(saved, circuit(false)))
    yield* tick(restored, 4)
    expect(yield* triggersOf(restored)).toStrictEqual([])
    yield* sync(restored, circuit(true))
    yield* tick(restored, 4)
    expect(yield* triggersOf(restored)).toStrictEqual([{ kind: 'dispenser', x: 2, z: 0 }])
  }))

  it.effect('leave the host to say that a powered dispenser has not acted yet', () => Effect.gen(function* () {
    const circuit: Parts = [lever(true, 0), repeater(1), { kind: 'dispenser', position: at(2), triggered: false }]
    const saved = yield* played([circuit])
    const restored = yield* freshRuntime
    yield* sync(restored, yield* loaded(saved, circuit))
    yield* tick(restored, 4)
    expect(yield* triggersOf(restored)).toStrictEqual([{ kind: 'dispenser', x: 2, z: 0 }])
  }))

  it.effect('keeps a locked repeater off after its input came on', () => Effect.gen(function* () {
    const locker: RedstoneComponentSnapshot = { ...repeater(2), inputFrom: at(2, 2), outputTo: at(2), position: at(2, 1) }
    const circuit = (input: boolean) => [lever(input, 1), repeater(2, 1, [at(2, 1)]), door(3), locker, lever(true, 2, 2)]
    const saved = yield* played([circuit(false), circuit(true)])
    expect(yield* levelAt(saved, at(2))).toBe(0)
    yield* expectToContinue(saved, circuit(true))
  }))

  it.effect.each([true, false])('keeps a latch of two torches set or reset: %s', (set) => Effect.gen(function* () {
    const circuit = (pull: boolean) => [
      wire(0), torch(at(1), at(0)), wire(1, 1), torch(at(0, 1), at(1, 1)),
      door(0, -1), lever(pull && set, -1), lever(pull && !set, 2, 1),
    ]
    const saved = yield* played([circuit(true), circuit(false)])
    expect(yield* levelAt(saved, at(0, 1))).toBe(set ? 15 : 0)
    yield* expectToContinue(saved, circuit(false))
  }))

  it.effect('reads through a block the saved repeater powered', () => Effect.gen(function* () {
    const options = { isRedstoneConductiveAt: ({ x, z }: BlockPosition) => x === 3 && z === 0 }
    const circuit = [lever(true, 1), repeater(2), repeater(4), door(5)]
    const saved = yield* played([circuit], options)
    expect(yield* levelAt(saved, at(4))).toBe(15)
    yield* expectToContinue(saved, circuit, options)
  }))

  it.effect('keeps a running clock running', () => Effect.gen(function* () {
    const back: RedstoneComponentSnapshot = { ...repeater(1), inputFrom: at(2, 1), outputTo: at(0, 1), position: at(1, 1) }
    const circuit = [wire(0), repeater(1), wire(2), wire(2, 1), back, wire(0, 1), door(2, -1)]
    const pulse = { ...lever(true, 0, -1) }
    const saved = yield* freshRuntime
    yield* sync(saved, [...circuit, pulse])
    yield* tick(saved)
    yield* sync(saved, circuit)
    yield* tick(saved, 4)
    const levels = yield* levelsOf(saved, circuit)
    yield* tick(saved)
    expect(yield* levelsOf(saved, circuit)).not.toStrictEqual(levels)
    yield* expectToContinue(saved, circuit)
  }))

  it.effect('restores a circuit that arrives beside a running one, and leaves the running one alone', () => Effect.gen(function* () {
    const running = [
      { kind: 'button', position: at(0, 5) } satisfies RedstoneComponentSnapshot, wire(1, 5), door(2, 5),
      lever(false, 0, 7), wire(1, 7), door(2, 7),
      { ...repeater(1), inputFrom: at(0, 9), outputTo: at(2, 9), position: at(1, 9) }, lever(true, 0, 9), door(2, 9),
      torch(at(1, 11), at(0, 11)), lever(true, 0, 11), door(2, 11),
      { kind: 'observer', observedBlock: 'stone', outputTo: at(2, 13), position: at(1, 13) } satisfies RedstoneComponentSnapshot, door(2, 13),
    ]
    const arriving = [lever(true, 0), wire(1), repeater(2), door(3)]
    const elsewhere = yield* played([arriving])

    const alone = yield* freshRuntime
    const joined = yield* freshRuntime
    for (const circuit of [alone, joined]) {
      yield* sync(circuit, running)
      yield* tick(circuit, 3)
      yield* circuit.runtime.pressButton(OVERWORLD, at(0, 5))
      yield* tick(circuit, 2)
    }
    const restored = yield* loaded(elsewhere, arriving)
    yield* sync(joined, [...running, ...restored])
    expect(yield* levelsOf(joined, running)).toStrictEqual(yield* levelsOf(alone, running))
    for (let count = 0; count < 12; count += 1) {
      expect(yield* tick(joined)).toStrictEqual(yield* tick(alone))
      expect(yield* levelsOf(joined, running)).toStrictEqual(yield* levelsOf(alone, running))
    }
  }))

  it.effect('are read only when a component first appears', () => Effect.gen(function* () {
    const circuit = (active: boolean) => [lever(active, 0), repeater(1), door(2)]
    const running = yield* played([circuit(true), circuit(false)])
    yield* sync(running, circuit(false).map((component) => component.kind === 'repeater' ? { ...component, emits: 15 } : component))
    expect(yield* levelAt(running, at(1))).toBe(0)
    expect(yield* tick(running)).toStrictEqual([])
  }))

  it.effect('leave a component that arrives without one off', () => Effect.gen(function* () {
    const circuit = yield* freshRuntime
    yield* sync(circuit, [lever(true, 0), { ...repeater(1), emits: 15 }, door(2), torch(at(1, 5), at(0, 5)), door(2, 5)])
    expect(yield* levelAt(circuit, at(1, 5))).toBe(0)
    expect(yield* tick(circuit)).toStrictEqual([{ powered: true, x: 2, z: 0 }, { powered: true, x: 2, z: 5 }])
  }))

  it.effect('are not needed: a circuit without them starts with its outputs off', () => Effect.gen(function* () {
    const circuit = yield* freshRuntime
    yield* sync(circuit, [lever(true, 0), repeater(1), { ...door(2), powered: true }])
    expect(yield* tick(circuit)).toStrictEqual([{ powered: false, x: 2, z: 0 }])
    expect(yield* tick(circuit)).toStrictEqual([{ powered: true, x: 2, z: 0 }])
  }))
})
