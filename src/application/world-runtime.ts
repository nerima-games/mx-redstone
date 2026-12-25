import {
  type BlockAddress,
  BlockAxis,
  type BlockPosition,
  BlockPositionSchema,
  type BlockStateFacing,
  BlockStateFacingSchema,
  DimensionIdSchema,
  NonNegativeTickCount,
} from '@nerima-games/mc-kernel'
import {
  type CircuitBoard,
  type Component,
  type ComponentKind,
  type PowerLevel,
  type PowerMap,
  type PowerProvenanceCandidate,
  type PowerReadContext,
  type PowerTickBlockLevels,
  type PowerTickContext,
  type PowerTickWithProvenance,
  emptyPowerMap,
  isLit,
  isPowered,
  signalLevelAt,
} from '../domain/power-graph.js'
import {
  type ComparatorMode,
  type ContainerSlot,
  ContainerSlotSchema,
  containerSignalStrength,
} from '../domain/comparator.js'
import { Context, Effect, Layer, Option, Ref, Schema } from 'effect'
import {
  type PistonFacing,
  PistonFacingSchema,
  type PistonKind,
  PistonKindSchema,
  type PistonState,
  PistonStateSchema,
  type PistonTransitionRequest,
} from '../domain/piston.js'
import type { PlateOccupants, PressurePlateKind } from '../domain/pressure-plate.js'
import {
  RESTORED_OUTPUT_KINDS,
  type TimedCircuitState,
  emptyTimedCircuitState,
  restoreTimedOutputs,
} from '../domain/power-timing.js'
import type { BlockRef } from '../domain/block-ref.js'
import type { PositionKey } from '../domain/position-key.js'
import type { TargetHit } from '../domain/target-block.js'

type DimensionId = BlockAddress['dimension']
const NO_LOOKUPS = 0
const NO_ITEMS = 0
const BLOCK_POWER_READERS: ReadonlySet<ComponentKind> = new Set([
  'comparator',
  'dispenser',
  'door',
  'dropper',
  'hopper',
  'lamp',
  'note-block',
  'piston',
  'powered-rail',
  'repeater',
  'torch',
  'trapdoor',
])

export type RedstonePosition = BlockPosition

export type RedstoneComponentSnapshot = {
  readonly position: RedstonePosition
  readonly kind: ComponentKind
  readonly active?: boolean
  readonly facing?: BlockStateFacing
  readonly locked?: boolean
  readonly enabled?: boolean
  readonly triggered?: boolean
  readonly observedBlock?: BlockRef
  /**
   * A source: how strong it is while `active`; omitted means full power.
   * A repeater, comparator or torch: the output it had when the world was saved, 0 for off. It is
   * read only in the first snapshot that contains the component; omitted means it starts off.
   */
  readonly emits?: PowerLevel
  readonly delayTicks?: NonNegativeTickCount
  readonly pulseTicks?: NonNegativeTickCount
  readonly invertedBy?: RedstonePosition
  readonly inputFrom?: RedstonePosition
  readonly sideInputs?: ReadonlyArray<RedstonePosition>
  readonly mode?: ComparatorMode
  readonly containerSlots?: ReadonlyArray<ContainerSlot>
  readonly containerSignal?: PowerLevel
  readonly outputTo?: RedstonePosition
  readonly strongPowerTo?: RedstonePosition
  readonly pistonFacing?: PistonFacing
  readonly pistonKind?: PistonKind
  readonly pistonState?: PistonState
  readonly powered?: boolean
  /** Pressure plates: the kind, when the host reports occupants rather than declaring `active`. */
  readonly plate?: PressurePlateKind
  /** Pressure plates with a kind: who is standing on the plate. Omitted means nobody. */
  readonly occupants?: PlateOccupants
  /** Doors: the cell of the other half. A door opens when either half is powered. */
  readonly otherHalf?: RedstonePosition
}

/** A complete replacement snapshot for one dimension. */
export type RedstoneWorldSnapshot = {
  readonly dimension: DimensionId
  readonly components: ReadonlyArray<RedstoneComponentSnapshot>
}

export type RedstoneWorldSnapshotDuplicatePositionError = {
  readonly _tag: 'DuplicateRedstoneWorldSnapshotPosition'
  readonly dimension: DimensionId
  readonly position: RedstonePosition
}

export type LampTransition = {
  readonly dimension: DimensionId
  readonly position: RedstonePosition
  readonly lit: boolean
}

export type PoweredPistonTransition = PistonTransitionRequest & {
  readonly dimension: DimensionId
}

export type TriggeredComponentKind = 'dispenser' | 'dropper' | 'note-block'

export type RedstoneTriggerEvent = {
  readonly dimension: DimensionId
  readonly position: RedstonePosition
  readonly kind: TriggeredComponentKind
  readonly facing?: BlockStateFacing
}

export type HopperTransferEvent = {
  readonly dimension: DimensionId
  readonly position: RedstonePosition
  readonly elapsedRedstoneTicks: NonNegativeTickCount
  readonly powered: boolean
}

export type PoweredComponentKind = 'powered-rail' | 'door' | 'trapdoor'

export type PoweredComponentTransition = {
  readonly dimension: DimensionId
  readonly position: RedstonePosition
  readonly kind: PoweredComponentKind
  readonly powered: boolean
}

type DimensionSnapshot = ReadonlyMap<PositionKey, RedstoneComponentSnapshot>
type RedstoneSnapshotSyncOptions = {
  readonly isRedstoneConductiveAt?: (position: RedstonePosition) => boolean
}

export type RedstoneTickObservation = {
  readonly tick: NonNegativeTickCount
  readonly dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>
  readonly power: PowerMap
  readonly blockPower: ReadonlyMap<PositionKey, PowerTickBlockLevels>
  readonly provenance: ReadonlyMap<PositionKey, ReadonlyArray<PowerProvenanceCandidate>>
  readonly conductivityAnswers: ReadonlyMap<PositionKey, boolean>
  readonly timedCircuit: TimedCircuitState
}

type ObservationRecorder = {
  enabled: boolean
  ticks: Array<RedstoneTickObservation>
}

type ObservedLamp = LampTransition

export type RedstoneWorldState = {
  readonly dimensions: Ref.Ref<ReadonlyMap<DimensionId, DimensionSnapshot>>
  readonly conductivityLookups: Ref.Ref<ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean>>
  readonly board: Ref.Ref<CircuitBoard>
  readonly power: Ref.Ref<PowerMap>
  readonly blockPower: Ref.Ref<ReadonlyMap<PositionKey, PowerTickBlockLevels>>
  readonly timedCircuit: Ref.Ref<TimedCircuitState>
  readonly pendingButtonPresses: Ref.Ref<ReadonlySet<PositionKey>>
  readonly pendingTargetHits: Ref.Ref<ReadonlyMap<PositionKey, TargetHit>>
  readonly observedLamps: Ref.Ref<ReadonlyMap<PositionKey, ObservedLamp>>
  readonly scheduledLampOffTicks: Ref.Ref<ReadonlyMap<PositionKey, NonNegativeTickCount>>
  readonly pendingLampTransitions: Ref.Ref<ReadonlyArray<LampTransition>>
  readonly observedPistonStates: Ref.Ref<ReadonlyMap<PositionKey, PistonState>>
  readonly pendingPistonTransitions: Ref.Ref<ReadonlyArray<PoweredPistonTransition>>
  readonly observedTriggerPower: Ref.Ref<ReadonlyMap<PositionKey, boolean>>
  readonly scheduledTriggerTicks: Ref.Ref<ReadonlyMap<PositionKey, NonNegativeTickCount>>
  readonly pendingTriggerEvents: Ref.Ref<ReadonlyArray<RedstoneTriggerEvent>>
  readonly pendingHopperTransferEvents: Ref.Ref<ReadonlyArray<HopperTransferEvent>>
  readonly observedPoweredComponents: Ref.Ref<ReadonlyMap<PositionKey, boolean>>
  readonly pendingPoweredComponentTransitions: Ref.Ref<ReadonlyArray<PoweredComponentTransition>>
  readonly firstGameTickSeen: Ref.Ref<boolean>
  readonly tickCount: Ref.Ref<NonNegativeTickCount>
}

export type RedstoneEventBatch = {
  readonly hopper: ReadonlyArray<HopperTransferEvent>
  readonly lamp: ReadonlyArray<LampTransition>
  readonly piston: ReadonlyArray<PoweredPistonTransition>
  readonly powered: ReadonlyArray<PoweredComponentTransition>
  readonly trigger: ReadonlyArray<RedstoneTriggerEvent>
}

const ZERO_TICK_COUNT = 0
const ONE_TICK = 1
const nonNegativeTickCountSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(ZERO_TICK_COUNT))
  .pipe(Schema.fromBrand('NonNegativeTickCount', NonNegativeTickCount))
const occupantCountSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(ZERO_TICK_COUNT))
const powerLevelSchema = Schema.Int.check(Schema.isBetween({ maximum: 15, minimum: 0 }))
const arraySchema = Schema.Array
const blockAxis = BlockAxis
const literalsSchema = Schema.Literals
const literalSchema = Schema.Literal
const structSchema = Schema.Struct

export const RedstoneComponentSnapshotSchema: Schema.Codec<RedstoneComponentSnapshot, unknown> = structSchema({
  active: Schema.optionalKey(Schema.Boolean),
  containerSignal: Schema.optionalKey(powerLevelSchema),
  containerSlots: Schema.optionalKey(arraySchema(ContainerSlotSchema)),
  delayTicks: Schema.optionalKey(nonNegativeTickCountSchema),
  emits: Schema.optionalKey(powerLevelSchema),
  enabled: Schema.optionalKey(Schema.Boolean),
  facing: Schema.optionalKey(BlockStateFacingSchema),
  inputFrom: Schema.optionalKey(BlockPositionSchema),
  invertedBy: Schema.optionalKey(BlockPositionSchema),
  kind: literalsSchema([
    'wire', 'torch', 'lever', 'button', 'repeater', 'lamp', 'comparator',
    'observer', 'pressure-plate', 'target', 'piston', 'hopper', 'dispenser',
    'dropper', 'note-block', 'powered-rail', 'door', 'trapdoor',
  ]),
  locked: Schema.optionalKey(Schema.Boolean),
  mode: Schema.optionalKey(literalsSchema(['compare', 'subtract'])),
  observedBlock: Schema.optionalKey(Schema.String),
  occupants: Schema.optionalKey(structSchema({
    living: occupantCountSchema,
    other: occupantCountSchema,
  })),
  otherHalf: Schema.optionalKey(BlockPositionSchema),
  outputTo: Schema.optionalKey(BlockPositionSchema),
  pistonFacing: Schema.optionalKey(PistonFacingSchema),
  pistonKind: Schema.optionalKey(PistonKindSchema),
  pistonState: Schema.optionalKey(PistonStateSchema),
  plate: Schema.optionalKey(literalsSchema(['heavy-weighted', 'light-weighted', 'stone', 'wooden'])),
  position: BlockPositionSchema,
  powered: Schema.optionalKey(Schema.Boolean),
  pulseTicks: Schema.optionalKey(nonNegativeTickCountSchema),
  sideInputs: Schema.optionalKey(arraySchema(BlockPositionSchema)),
  strongPowerTo: Schema.optionalKey(BlockPositionSchema),
  triggered: Schema.optionalKey(Schema.Boolean),
})

export const RedstoneWorldSnapshotSchema: Schema.Codec<RedstoneWorldSnapshot, unknown> = structSchema({
  components: arraySchema(RedstoneComponentSnapshotSchema),
  dimension: DimensionIdSchema,
})
const ORIGIN_COORDINATE = 0
const NEXT_COORDINATE = 1
const PREVIOUS_COORDINATE = -1
const ZERO_AXIS = blockAxis(ORIGIN_COORDINATE)
const POSITIVE_ONE_AXIS = blockAxis(NEXT_COORDINATE)
const NEGATIVE_ONE_AXIS = blockAxis(PREVIOUS_COORDINATE)

/** Strict decoding shape for every drained runtime event category. */
export const RedstoneEventBatchSchema: Schema.Codec<RedstoneEventBatch, unknown> = structSchema({
  hopper: arraySchema(structSchema({
    dimension: DimensionIdSchema,
    elapsedRedstoneTicks: nonNegativeTickCountSchema,
    position: BlockPositionSchema,
    powered: Schema.Boolean,
  })),
  lamp: arraySchema(structSchema({
    dimension: DimensionIdSchema,
    lit: Schema.Boolean,
    position: BlockPositionSchema,
  })),
  piston: arraySchema(structSchema({
    dimension: DimensionIdSchema,
    facing: literalsSchema(['down', 'east', 'north', 'south', 'up', 'west']),
    kind: literalsSchema(['normal', 'sticky']),
    piston: BlockPositionSchema,
    powered: Schema.Boolean,
    state: literalsSchema(['extended', 'retracted']),
  })),
  powered: arraySchema(structSchema({
    dimension: DimensionIdSchema,
    kind: literalsSchema(['powered-rail', 'door', 'trapdoor']),
    position: BlockPositionSchema,
    powered: Schema.Boolean,
  })),
  trigger: arraySchema(structSchema({
    dimension: DimensionIdSchema,
    facing: Schema.optionalKey(BlockStateFacingSchema),
    kind: literalsSchema(['dispenser', 'dropper', 'note-block']),
    position: BlockPositionSchema,
  })),
})

export type RedstoneWorldRuntimeService = {
  /** Replaces only the named dimension; snapshots of other dimensions remain installed. */
  readonly syncSnapshot: (snapshot: RedstoneWorldSnapshot, options?: RedstoneSnapshotSyncOptions) => Effect.Effect<
    void,
    Schema.SchemaError | RedstoneWorldSnapshotDuplicatePositionError
  >
  /** Starts or restarts this button's configured pulse on the next redstone tick. */
  readonly pressButton: (dimension: DimensionId, position: RedstonePosition) => Effect.Effect<void>
  /**
   * Reports a projectile hit on a target on the next redstone tick. The first hit of a tick
   * wins, and a hit while the target is still held powered changes nothing, as in vanilla.
   */
  readonly hitTarget: (dimension: DimensionId, position: RedstonePosition, hit: TargetHit) => Effect.Effect<void>
  /** Restores a previously drained event batch after its host commit fails. */
  readonly restoreEvents: (events: RedstoneEventBatch) => Effect.Effect<void>
  /** Atomically returns and clears transitions produced by `redstone:effects`. */
  readonly drainLampTransitions: Effect.Effect<ReadonlyArray<LampTransition>>
  /** Atomically returns and clears power-driven requests for host planning/application. */
  readonly drainPistonTransitions: Effect.Effect<ReadonlyArray<PoweredPistonTransition>>
  /** Returns rising-edge actions for dispensers, droppers, and note blocks. */
  readonly drainTriggerEvents: Effect.Effect<ReadonlyArray<RedstoneTriggerEvent>>
  /** Returns per-hopper ticks and power state for HopperService planning. */
  readonly drainHopperTransferEvents: Effect.Effect<ReadonlyArray<HopperTransferEvent>>
  /** Returns power-state changes for rails, doors, and trapdoors. */
  readonly drainPoweredComponentTransitions: Effect.Effect<ReadonlyArray<PoweredComponentTransition>>
}

/**
 * `Context.Service` is a factory, so it is invoked without `new`.
 * The intermediate binding with an explicit `Context.ServiceClass` annotation
 * is required by `isolatedDeclarations`: an `extends` clause must be a bare
 * reference, not an invoked expression.
 */
const makeContextService = Context.Service

const RedstoneWorldRuntimeBase: Context.ServiceClass<
  RedstoneWorldRuntime,
  '@nerima-games/mx-redstone/RedstoneWorldRuntime',
  RedstoneWorldRuntimeService
> = makeContextService<RedstoneWorldRuntime, RedstoneWorldRuntimeService>()('@nerima-games/mx-redstone/RedstoneWorldRuntime')

export class RedstoneWorldRuntime extends RedstoneWorldRuntimeBase {}

const copyPosition = ({ x, y, z }: RedstonePosition): RedstonePosition => ({ x, y, z })

// Relational comparison stays locale-independent and returns zero for equal IDs.
const compareDimensionIds = (left: DimensionId, right: DimensionId): number =>
  Number(left > right) - Number(left < right)

const comparePositionCoordinates = (left: RedstonePosition, right: RedstonePosition): number =>
  left.x - right.x || left.y - right.y || left.z - right.z

/** Stable and collision-safe across dimensions. */
export const redstoneNodeId = (dimension: DimensionId, position: RedstonePosition): PositionKey =>
  JSON.stringify([dimension, position.x, position.y, position.z])

/** Includes `key` only when `value` is present, so omitted optional fields stay omitted
 * rather than becoming an explicit `key: undefined` in the constructed object. */
const withOptional = <Key extends string, Value>(
  key: Key,
  value: Value | undefined,
): Partial<Record<Key, Value>> => {
  if (typeof value === 'undefined') {
    return {}
  }
  const result: Partial<Record<Key, Value>> = {}
  Object.defineProperty(result, key, { enumerable: true, value })
  return result
}

/** Includes `key: project(value)` only when `value` is present — the mapped counterpart of
 * `withOptional`, for optional fields that need a transform (e.g. position -> node id). */
const withOptionalMapped = <Key extends string, Value, Projected>(
  key: Key,
  value: Value | undefined,
  project: (value: Value) => Projected,
): Partial<Record<Key, Projected>> => {
  if (typeof value === 'undefined') {
    return {}
  }
  const result: Partial<Record<Key, Projected>> = {}
  Object.defineProperty(result, key, { enumerable: true, value: project(value) })
  return result
}

const copyComponentSnapshot = (component: RedstoneComponentSnapshot): RedstoneComponentSnapshot => ({
  ...withOptional('active', component.active),
  ...withOptional('containerSignal', component.containerSignal),
  ...withOptionalMapped('containerSlots', component.containerSlots, (slots) => slots.map((slot) => ({ ...slot }))),
  ...withOptional('delayTicks', component.delayTicks),
  ...withOptional('enabled', component.enabled),
  ...withOptional('emits', component.emits),
  ...withOptional('facing', component.facing),
  ...withOptionalMapped('inputFrom', component.inputFrom, copyPosition),
  kind: component.kind,
  ...withOptionalMapped('invertedBy', component.invertedBy, copyPosition),
  ...withOptional('locked', component.locked),
  ...withOptional('mode', component.mode),
  ...withOptional('observedBlock', component.observedBlock),
  ...withOptionalMapped('occupants', component.occupants, (occupants) => ({ ...occupants })),
  ...withOptionalMapped('otherHalf', component.otherHalf, copyPosition),
  ...withOptionalMapped('outputTo', component.outputTo, copyPosition),
  ...withOptionalMapped('strongPowerTo', component.strongPowerTo, copyPosition),
  ...withOptional('pistonFacing', component.pistonFacing),
  ...withOptional('pistonKind', component.pistonKind),
  ...withOptional('pistonState', component.pistonState),
  ...withOptional('plate', component.plate),
  position: copyPosition(component.position),
  ...withOptional('powered', component.powered),
  ...withOptional('pulseTicks', component.pulseTicks),
  ...withOptionalMapped('sideInputs', component.sideInputs, (positions) => positions.map(copyPosition)),
  ...withOptional('triggered', component.triggered),
})

const copyDimensions = (
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>,
): ReadonlyMap<DimensionId, DimensionSnapshot> => new Map(
  [...dimensions].map(([dimension, snapshots]) => [
    dimension,
    new Map([...snapshots].map(([key, component]) => [key, copyComponentSnapshot(component)])),
  ]),
)

const copyTimedCircuit = (timedCircuit: TimedCircuitState): TimedCircuitState => ({
  buttons: new Map([...timedCircuit.buttons].map(([key, timer]) => [key, { ...timer }])),
  ...withOptionalMapped('observerSeen', timedCircuit.observerSeen, (seen) => new Map(seen)),
  ...withOptionalMapped('observers', timedCircuit.observers, (observers) => new Map(
    [...observers].map(([key, timer]) => [key, { ...timer }]),
  )),
  ...withOptionalMapped('plates', timedCircuit.plates, (plates) => new Map(
    [...plates].map(([key, timer]) => [key, { ...timer }]),
  )),
  power: new Map(timedCircuit.power),
  repeaters: new Map([...timedCircuit.repeaters].map(([key, timer]) => [key, { ...timer }])),
  ...withOptionalMapped('targets', timedCircuit.targets, (targets) => new Map(
    [...targets].map(([key, timer]) => [key, { ...timer }]),
  )),
  ...withOptionalMapped('torches', timedCircuit.torches, (torches) => new Map(
    [...torches].map(([key, timer]) => [key, { ...timer, recentOffTicks: [...timer.recentOffTicks] }]),
  )),
})

const copyProvenance = (
  provenance: ReadonlyMap<PositionKey, ReadonlyArray<PowerProvenanceCandidate>>,
): ReadonlyMap<PositionKey, ReadonlyArray<PowerProvenanceCandidate>> => new Map(
  [...provenance].map(([key, candidates]) => [key, candidates.map((candidate) => ({ ...candidate }))]),
)

const copyBlockPower = (
  blockPower: ReadonlyMap<PositionKey, PowerTickBlockLevels>,
): ReadonlyMap<PositionKey, PowerTickBlockLevels> => new Map(
  [...blockPower].map(([key, levels]) => [key, { ...levels }]),
)

const copyTickObservation = (tick: RedstoneTickObservation): RedstoneTickObservation => ({
  blockPower: copyBlockPower(tick.blockPower),
  conductivityAnswers: new Map(tick.conductivityAnswers),
  dimensions: copyDimensions(tick.dimensions),
  power: new Map(tick.power),
  provenance: copyProvenance(tick.provenance),
  tick: tick.tick,
  timedCircuit: copyTimedCircuit(tick.timedCircuit),
})

const observationRecorders = new WeakMap<RedstoneWorldState, ObservationRecorder>()
export const REDSTONE_OBSERVATION_HISTORY_LIMIT = 120

/** An explicit `containerSignal` wins; otherwise it is derived from `containerSlots` when any
 * are present. Split out because it is the one optional field with a fallback source. */
const withOptionalContainerSignal = (
  component: RedstoneComponentSnapshot,
): Partial<Record<'containerSignal', PowerLevel>> => {
  if (typeof component.containerSignal !== 'undefined') {
    return { containerSignal: component.containerSignal }
  }
  return withOptionalMapped('containerSignal', component.containerSlots, containerSignalStrength)
}

const positionAtOffset = (
  position: RedstonePosition,
  offset: RedstonePosition,
): Option.Option<RedstonePosition> => {
  const x = position.x + offset.x
  const y = position.y + offset.y
  const z = position.z + offset.z
  if (![x, y, z].every(Number.isSafeInteger)) {
    return Option.none()
  }
  return Option.some({ x: blockAxis(x), y: blockAxis(y), z: blockAxis(z) })
}

const torchStrongPowerTarget = (position: RedstonePosition): RedstonePosition | undefined =>
  Option.getOrUndefined(positionAtOffset(position, { x: ZERO_AXIS, y: POSITIVE_ONE_AXIS, z: ZERO_AXIS }))

const strongPowerTargetFor = (component: RedstoneComponentSnapshot): RedstonePosition | undefined => {
  if (component.kind === 'torch') {
    return torchStrongPowerTarget(component.position)
  }
  return component.strongPowerTo
}

const componentAt = (
  dimension: DimensionId,
  component: RedstoneComponentSnapshot,
): Component => {
  const positionToNodeId = (position: RedstonePosition): PositionKey => redstoneNodeId(dimension, position)
  const strongPowerTo = strongPowerTargetFor(component)
  return {
    kind: component.kind,
    ...withOptional('active', component.active),
    ...withOptional('enabled', component.enabled),
    ...withOptional('emits', component.emits),
    ...withOptional('delayTicks', component.delayTicks),
    ...withOptional('facing', component.facing),
    ...withOptional('locked', component.locked),
    ...withOptional('triggered', component.triggered),
    ...withOptional('observedBlock', component.observedBlock),
    ...withOptionalMapped('occupants', component.occupants, (occupants) => ({ ...occupants })),
    ...withOptional('plate', component.plate),
    ...withOptional('pulseTicks', component.pulseTicks),
    ...withOptionalMapped('invertedBy', component.invertedBy, positionToNodeId),
    ...withOptionalMapped('inputFrom', component.inputFrom, positionToNodeId),
    ...withOptionalMapped('sideInputs', component.sideInputs, (positions) => positions.map(positionToNodeId)),
    ...withOptional('mode', component.mode),
    ...withOptionalContainerSignal(component),
    ...withOptionalMapped('outputTo', component.outputTo, positionToNodeId),
    ...withOptionalMapped('strongPowerTo', strongPowerTo, positionToNodeId),
  }
}

const FACE_OFFSETS: ReadonlyArray<RedstonePosition> = [
  { x: POSITIVE_ONE_AXIS, y: ZERO_AXIS, z: ZERO_AXIS },
  { x: NEGATIVE_ONE_AXIS, y: ZERO_AXIS, z: ZERO_AXIS },
  { x: ZERO_AXIS, y: POSITIVE_ONE_AXIS, z: ZERO_AXIS },
  { x: ZERO_AXIS, y: NEGATIVE_ONE_AXIS, z: ZERO_AXIS },
  { x: ZERO_AXIS, y: ZERO_AXIS, z: POSITIVE_ONE_AXIS },
  { x: ZERO_AXIS, y: ZERO_AXIS, z: NEGATIVE_ONE_AXIS },
]

/** One component, tagged with the dimension and node id it was read from — the flattened
 * unit every `collect*` pass and `circuitBoardFromSnapshots` iterate over. */
type SnapshotEntry = {
  readonly component: RedstoneComponentSnapshot
  readonly dimension: DimensionId
  readonly nodeId: PositionKey
}

type NonEmptyReadonlyArray<Item> = readonly [Item, ...ReadonlyArray<Item>]

const isNonEmptyReadonlyArray = <Item>(
  values: ReadonlyArray<Item>,
): values is NonEmptyReadonlyArray<Item> =>
  values.length > NO_ITEMS

/** Snapshot installation replaces this map, so its identity bounds the cached entries. */
const flattenedSnapshotEntries = new WeakMap<
  ReadonlyMap<DimensionId, DimensionSnapshot>,
  ReadonlyArray<SnapshotEntry>
>()

const flattenSnapshotEntries = (
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>,
): ReadonlyArray<SnapshotEntry> => {
  const cached = flattenedSnapshotEntries.get(dimensions)
  if (cached) {
    return cached
  }
  const entries: Array<SnapshotEntry> = []
  for (const [dimension, snapshot] of dimensions) {
    for (const [nodeId, component] of snapshot) {
      entries.push({ component, dimension, nodeId })
    }
  }
  flattenedSnapshotEntries.set(dimensions, entries)
  return entries
}

const hopperEntriesBySnapshot = new WeakMap<
  ReadonlyMap<DimensionId, DimensionSnapshot>,
  ReadonlyArray<SnapshotEntry>
>()

const hopperEntriesFromSnapshots = (
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>,
): ReadonlyArray<SnapshotEntry> => {
  const cached = hopperEntriesBySnapshot.get(dimensions)
  if (cached) {
    return cached
  }
  const entries = flattenSnapshotEntries(dimensions).filter(({ component }) => component.kind === 'hopper')
  hopperEntriesBySnapshot.set(dimensions, entries)
  return entries
}

/** `board`/`power` travel together everywhere a `collect*` pass needs to ask the power
 * graph a question, so they are threaded as one reader instead of two positional params. */
type CircuitReadout = {
  readonly board: CircuitBoard
  readonly power: PowerMap
  readonly powerReadContext: PowerReadContext
}

type CircuitBoardAccumulator = {
  readonly adjacency: Map<PositionKey, ReadonlyArray<PositionKey>>
  readonly componentKeysByKind: Map<ComponentKind, Array<PositionKey>>
  readonly components: Map<PositionKey, Component>
}

type NeighbourLookup = {
  readonly allNodeIds: ReadonlySet<PositionKey>
  readonly dimension: DimensionId
}

const neighbourAtOffset = (
  lookup: NeighbourLookup,
  position: RedstonePosition,
  offset: RedstonePosition,
): Option.Option<PositionKey> => {
  const x = position.x + offset.x
  const y = position.y + offset.y
  const z = position.z + offset.z
  if (![x, y, z].every(Number.isSafeInteger)) {
    return Option.none()
  }
  const nodeId = redstoneNodeId(lookup.dimension, {
    x: blockAxis(x),
    y: blockAxis(y),
    z: blockAxis(z),
  })
  if (!lookup.allNodeIds.has(nodeId)) {
    return Option.none()
  }
  return Option.some(nodeId)
}

const neighboursOf = (
  dimension: DimensionId,
  component: RedstoneComponentSnapshot,
  allNodeIds: ReadonlySet<PositionKey>,
): ReadonlyArray<PositionKey> =>
  FACE_OFFSETS.flatMap((offset) =>
    Option.match(neighbourAtOffset({ allNodeIds, dimension }, component.position, offset), {
      onNone: () => [],
      onSome: (nodeId) => [nodeId],
    }),
  )

/**
 * A node id already encodes its dimension (`redstoneNodeId` stringifies `[dimension, x, y, z]`),
 * so membership in the global set of all node ids is equivalent to membership in just this
 * component's own dimension snapshot — no need to carry the per-dimension snapshot around too.
 */
const indexComponent = (
  accumulator: CircuitBoardAccumulator,
  entry: SnapshotEntry,
  allNodeIds: ReadonlySet<PositionKey>,
): void => {
  const { component, dimension, nodeId } = entry
  accumulator.components.set(nodeId, componentAt(dimension, component))
  const indexedKeys = accumulator.componentKeysByKind.get(component.kind) ?? []
  indexedKeys.push(nodeId)
  accumulator.componentKeysByKind.set(component.kind, indexedKeys)
  accumulator.adjacency.set(nodeId, neighboursOf(dimension, component, allNodeIds))
}

export const circuitBoardFromSnapshots = (
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>,
): CircuitBoard => {
  const entries = flattenSnapshotEntries(dimensions)
  const allNodeIds = new Set(entries.map((entry) => entry.nodeId))
  const accumulator: CircuitBoardAccumulator = {
    adjacency: new Map(),
    componentKeysByKind: new Map(),
    components: new Map(),
  }
  for (const entry of entries) {
    indexComponent(accumulator, entry, allNodeIds)
  }
  return accumulator
}

export type RedstonePowerTickContextBundle =
  | {
      readonly captureProvenance: true
      readonly conductivityAnswers: ReadonlyMap<PositionKey, boolean>
      readonly context: PowerTickContext
    }
  | {
      readonly captureProvenance: false
      readonly context: PowerTickContext
    }

export type RedstoneObservationTickContext = Extract<
  RedstonePowerTickContextBundle,
  { readonly captureProvenance: true }
>

type RedstonePowerTickContextFactory = (
  previousBlockPower: ReadonlyMap<PositionKey, PowerTickBlockLevels>,
) => RedstonePowerTickContextBundle

const redstonePowerTickContextFactories = new WeakMap<RedstoneWorldState, RedstonePowerTickContextFactory>()
const EMPTY_DIMENSIONS: ReadonlyMap<DimensionId, DimensionSnapshot> = new Map()
const EMPTY_CONDUCTIVITY_LOOKUPS: ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean> = new Map()
const EMPTY_BLOCK_POWER_MAP: ReadonlyMap<PositionKey, PowerTickBlockLevels> = new Map()

type SnapshotPosition = {
  readonly dimension: DimensionId
  readonly kind?: ComponentKind
  readonly position: RedstonePosition
  faceBlockNeighbours: ReadonlyArray<PositionKey> | null
  faceComponentNeighbours: ReadonlyArray<PositionKey> | null
  faceWireNeighbours: ReadonlyArray<PositionKey> | null
  faceLampNeighbours: ReadonlyArray<PositionKey> | null
  faceNeighbours: ReadonlyArray<PositionKey> | null
  faceSupportBlockNeighbour: PositionKey | null
}

const NO_FACE_NEIGHBOURS: ReadonlyArray<PositionKey> = []
const SUPPORT_BLOCK_OFFSET: RedstonePosition = {
  x: ZERO_AXIS,
  y: NEGATIVE_ONE_AXIS,
  z: ZERO_AXIS,
}

const snapshotPositionFor = (
  dimension: DimensionId,
  position: RedstonePosition,
  kind?: ComponentKind,
): SnapshotPosition => {
  if (typeof kind === 'undefined') {
    return {
      dimension,
      faceBlockNeighbours: null,
      faceComponentNeighbours: null,
      faceLampNeighbours: null,
      faceNeighbours: null,
      faceSupportBlockNeighbour: null,
      faceWireNeighbours: null,
      position,
    }
  }
  return {
    dimension,
    faceBlockNeighbours: null,
    faceComponentNeighbours: null,
    faceLampNeighbours: null,
    faceNeighbours: null,
    faceSupportBlockNeighbour: null,
    faceWireNeighbours: null,
    kind,
    position,
  }
}

const positionsFromSnapshots = (
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>,
): Map<PositionKey, SnapshotPosition> => {
  const positions = new Map<PositionKey, SnapshotPosition>()
  for (const entry of flattenSnapshotEntries(dimensions)) {
    positions.set(entry.nodeId, snapshotPositionFor(
      entry.dimension,
      entry.component.position,
      entry.component.kind,
    ))
  }
  return positions
}

const appendFaceNeighbour = (params: {
  readonly location: SnapshotPosition
  readonly offset: RedstonePosition
  readonly positions: Map<PositionKey, SnapshotPosition>
  readonly neighbours: Array<PositionKey>
}): void => {
  const { location, offset, positions, neighbours } = params
  const position = positionAtOffset(location.position, offset)
  if (Option.isSome(position)) {
    const neighbourPosition = position.value
    const neighbour = redstoneNodeId(location.dimension, neighbourPosition)
    if (!positions.has(neighbour)) {
      positions.set(neighbour, snapshotPositionFor(location.dimension, neighbourPosition))
    }
    neighbours.push(neighbour)
  }
}

const faceNeighboursFor = (
  positions: Map<PositionKey, SnapshotPosition>,
  key: PositionKey,
): ReadonlyArray<PositionKey> => {
  const location = positions.get(key)
  if (!location) {
    return NO_FACE_NEIGHBOURS
  }
  if (location.faceNeighbours !== null) {
    return location.faceNeighbours
  }
  const neighbours: Array<PositionKey> = []
  for (const offset of FACE_OFFSETS) {
    appendFaceNeighbour({ location, neighbours, offset, positions })
  }
  location.faceNeighbours = neighbours
  return neighbours
}

const faceBlockNeighboursFor = (
  positions: Map<PositionKey, SnapshotPosition>,
  componentPositions: ReadonlySet<PositionKey>,
  key: PositionKey,
): ReadonlyArray<PositionKey> => {
  const location = positions.get(key)
  if (!location) {
    return NO_FACE_NEIGHBOURS
  }
  if (location.faceBlockNeighbours !== null) {
    return location.faceBlockNeighbours
  }
  const neighbours = faceNeighboursFor(positions, key)
    .filter((neighbour) => !componentPositions.has(neighbour))
  location.faceBlockNeighbours = neighbours
  return neighbours
}

const supportBlockNeighbourForLocation = (input: {
  readonly componentPositions: ReadonlySet<PositionKey>
  readonly location: SnapshotPosition
  readonly positions: Map<PositionKey, SnapshotPosition>
}): PositionKey | null => {
  const { componentPositions, location, positions } = input
  const supportPosition = positionAtOffset(location.position, SUPPORT_BLOCK_OFFSET)
  if (Option.isNone(supportPosition)) {
    return null
  }
  const neighbourPosition = supportPosition.value
  const neighbour = redstoneNodeId(location.dimension, neighbourPosition)
  if (componentPositions.has(neighbour)) {
    return null
  }
  positions.set(neighbour, snapshotPositionFor(location.dimension, neighbourPosition))
  return neighbour
}

const cacheSupportBlockNeighbours = (
  positions: Map<PositionKey, SnapshotPosition>,
  componentPositions: ReadonlySet<PositionKey>,
): void => {
  for (const [key, location] of positions) {
    if (componentPositions.has(key)) {
      const support = supportBlockNeighbourForLocation({ componentPositions, location, positions })
      if (support !== null) {
        location.faceSupportBlockNeighbour = support
      }
    }
  }
}

const faceSupportBlockNeighbourFor = (
  positions: Map<PositionKey, SnapshotPosition>,
  key: PositionKey,
): PositionKey | null => {
  const location = positions.get(key)
  if (!location) {
    return null
  }
  return location.faceSupportBlockNeighbour
}

const faceComponentNeighboursFor = (
  positions: Map<PositionKey, SnapshotPosition>,
  componentPositions: ReadonlySet<PositionKey>,
  key: PositionKey,
): ReadonlyArray<PositionKey> => {
  const location = positions.get(key)
  if (!location) {
    return NO_FACE_NEIGHBOURS
  }
  if (location.faceComponentNeighbours !== null) {
    return location.faceComponentNeighbours
  }
  const neighbours = faceNeighboursFor(positions, key)
    .filter((neighbour) => componentPositions.has(neighbour))
  location.faceComponentNeighbours = neighbours
  return neighbours
}

const cachedFaceReceiverNeighbours = (location: SnapshotPosition, kind: 'wire' | 'lamp'): ReadonlyArray<PositionKey> | null => {
  if (kind === 'wire') {
    return location.faceWireNeighbours
  }
  return location.faceLampNeighbours
}

const cacheFaceReceiverNeighbours = (
  location: SnapshotPosition,
  kind: 'wire' | 'lamp',
  neighbours: ReadonlyArray<PositionKey>,
): void => {
  if (kind === 'wire') {
    location.faceWireNeighbours = neighbours
  } else {
    location.faceLampNeighbours = neighbours
  }
}

const faceReceiverNeighboursFor = (input: {
  readonly positions: Map<PositionKey, SnapshotPosition>
  readonly componentPositions: ReadonlySet<PositionKey>
  readonly key: PositionKey
  readonly kind: 'wire' | 'lamp'
}): ReadonlyArray<PositionKey> => {
  const { componentPositions, key, kind, positions } = input
  const location = positions.get(key)
  if (!location) {
    return NO_FACE_NEIGHBOURS
  }
  const cached = cachedFaceReceiverNeighbours(location, kind)
  if (cached !== null) {
    return cached
  }
  const neighbours = faceComponentNeighboursFor(positions, componentPositions, key)
    .filter((neighbour) => positions.get(neighbour)?.kind === kind)
  cacheFaceReceiverNeighbours(location, kind, neighbours)
  return neighbours
}

type TickPowerContextInput = {
  readonly componentPositions: ReadonlySet<PositionKey>
  readonly hasLampReceivers: boolean
  readonly positions: Map<PositionKey, SnapshotPosition>
  readonly lookups: ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean>
  readonly retainBlockPower: boolean
  previousBlockPower: ReadonlyMap<PositionKey, PowerTickBlockLevels>
  conductivityAnswers: Map<PositionKey, boolean> | null
}

const redstoneConductiveAt = (input: TickPowerContextInput, key: PositionKey): boolean => {
  const location = input.positions.get(key)
  if (!location) {
    return false
  }
  const lookup = input.lookups.get(location.dimension)
  if (!lookup) {
    return false
  }
  const conductive = lookup(location.position)
  input.conductivityAnswers?.set(key, conductive)
  return conductive
}

const powerContextFor = (input: TickPowerContextInput): PowerTickContext => ({
  faceBlockNeighboursOf: (key) => faceBlockNeighboursFor(input.positions, input.componentPositions, key),
  faceComponentNeighboursOf: (key) => faceComponentNeighboursFor(input.positions, input.componentPositions, key),
  faceLampNeighboursOf: (key) => faceReceiverNeighboursFor({
    componentPositions: input.componentPositions,
    key,
    kind: 'lamp',
    positions: input.positions,
  }),
  faceNeighboursOf: (key) => faceNeighboursFor(input.positions, key),
  faceSupportBlockNeighbourOf: (key) => faceSupportBlockNeighbourFor(input.positions, key),
  faceWireNeighboursOf: (key) => faceReceiverNeighboursFor({
    componentPositions: input.componentPositions,
    key,
    kind: 'wire',
    positions: input.positions,
  }),
  hasLampReceivers: input.hasLampReceivers,
  isRedstoneConductiveAt: (key) => redstoneConductiveAt(input, key),
  get previousBlockPower() { return input.previousBlockPower },
  retainBlockPower: input.retainBlockPower,
})

const snapshotRetainsBlockPower = (dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>): boolean =>
  flattenSnapshotEntries(dimensions).some(({ component }) => BLOCK_POWER_READERS.has(component.kind))

const hasLampReceiver = (positions: ReadonlyMap<PositionKey, SnapshotPosition>): boolean =>
  [...positions.values()].some(({ kind }) => kind === 'lamp')

const makeNonConductiveContextFactory = (state: RedstoneWorldState): RedstonePowerTickContextFactory => {
  let previousBlockPower: ReadonlyMap<PositionKey, PowerTickBlockLevels> = EMPTY_BLOCK_POWER_MAP
  const context: PowerTickContext = { get previousBlockPower() { return previousBlockPower } }
  const bundle: RedstonePowerTickContextBundle = { captureProvenance: false, context }
  return (nextBlockPower) => {
    previousBlockPower = nextBlockPower
    if (observationRecorders.get(state)?.enabled === true) {
      return { captureProvenance: true, conductivityAnswers: new Map<PositionKey, boolean>(), context }
    }
    return bundle
  }
}

const makeConductiveContextFactory = (
  state: RedstoneWorldState,
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>,
  lookups: ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean>,
): RedstonePowerTickContextFactory => {
  const positions = positionsFromSnapshots(dimensions)
  const componentPositions = new Set(positions.keys())
  cacheSupportBlockNeighbours(positions, componentPositions)
  const input: TickPowerContextInput = {
    componentPositions,
    conductivityAnswers: null,
    hasLampReceivers: hasLampReceiver(positions),
    lookups,
    positions,
    previousBlockPower: EMPTY_BLOCK_POWER_MAP,
    retainBlockPower: snapshotRetainsBlockPower(dimensions),
  }
  const context = powerContextFor(input)
  const normalBundle: RedstonePowerTickContextBundle = { captureProvenance: false, context }
  return (previousBlockPower) => {
    input.previousBlockPower = previousBlockPower
    if (observationRecorders.get(state)?.enabled === true) {
      const conductivityAnswers = new Map<PositionKey, boolean>()
      input.conductivityAnswers = conductivityAnswers
      return { captureProvenance: true, conductivityAnswers, context }
    }
    input.conductivityAnswers = null
    return normalBundle
  }
}

/** Prepares stable snapshot geometry once, then supplies each tick's prior block power. */
const makeRedstonePowerTickContextFactory = (
  state: RedstoneWorldState,
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>,
  lookups: ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean>,
): RedstonePowerTickContextFactory => {
  if (lookups.size === NO_LOOKUPS) {
    return makeNonConductiveContextFactory(state)
  }
  return makeConductiveContextFactory(state, dimensions, lookups)
}

export const redstonePowerTickContextFactoryFor = (
  state: RedstoneWorldState,
): Effect.Effect<RedstonePowerTickContextFactory> => {
  const contextFactory = redstonePowerTickContextFactories.get(state)
  if (contextFactory) {
    return Effect.succeed(contextFactory)
  }
  return Effect.die(new Error('Redstone power context factory is missing for this world state'))
}

export const redstonePowerTickContextFor = (
  state: RedstoneWorldState,
  previousBlockPower: ReadonlyMap<PositionKey, PowerTickBlockLevels>,
): Effect.Effect<RedstonePowerTickContextBundle> =>
  Effect.flatMap(redstonePowerTickContextFactoryFor(state), (contextFactory) =>
    Effect.sync(() => contextFactory(previousBlockPower)),
  )

const circuitReadoutFor = (state: RedstoneWorldState): Effect.Effect<CircuitReadout> => Effect.gen(
  function* circuitReadoutForGenerator() {
    const [board, power, blockPower] = yield* Effect.all([
      Ref.get(state.board),
      Ref.get(state.power),
      Ref.get(state.blockPower),
    ], { concurrency: 1 })
    const { context } = yield* redstonePowerTickContextFor(state, blockPower)
    const powerReadContext: PowerReadContext = {
      blockPower,
      faceNeighboursOf: context.faceNeighboursOf ?? (() => []),
    }
    return { board, power, powerReadContext }
  },
)

const INITIAL_TICK_COUNT = Schema.decodeUnknownSync(nonNegativeTickCountSchema)(ZERO_TICK_COUNT)

export const makeRedstoneWorldState: Effect.Effect<RedstoneWorldState> = Effect.gen(
  function* makeRedstoneWorldStateGenerator() {
    const [
      dimensions,
      conductivityLookups,
      board,
      power,
      blockPower,
      timedCircuit,
      pendingButtonPresses,
      pendingTargetHits,
      observedLamps,
      scheduledLampOffTicks,
      pendingLampTransitions,
      observedPistonStates,
      pendingPistonTransitions,
      observedTriggerPower,
      scheduledTriggerTicks,
      pendingTriggerEvents,
      pendingHopperTransferEvents,
      observedPoweredComponents,
      pendingPoweredComponentTransitions,
      firstGameTickSeen,
      tickCount,
    ] = yield* Effect.all([
      Ref.make(EMPTY_DIMENSIONS),
      Ref.make(EMPTY_CONDUCTIVITY_LOOKUPS),
      Ref.make<CircuitBoard>({ adjacency: new Map(), components: new Map() }),
      Ref.make<PowerMap>(emptyPowerMap),
      Ref.make<ReadonlyMap<PositionKey, PowerTickBlockLevels>>(new Map()),
      Ref.make<TimedCircuitState>(emptyTimedCircuitState),
      Ref.make<ReadonlySet<PositionKey>>(new Set()),
      Ref.make<ReadonlyMap<PositionKey, TargetHit>>(new Map()),
      Ref.make<ReadonlyMap<PositionKey, ObservedLamp>>(new Map()),
      Ref.make<ReadonlyMap<PositionKey, NonNegativeTickCount>>(new Map()),
      Ref.make<ReadonlyArray<LampTransition>>([]),
      Ref.make<ReadonlyMap<PositionKey, PistonState>>(new Map()),
      Ref.make<ReadonlyArray<PoweredPistonTransition>>([]),
      Ref.make<ReadonlyMap<PositionKey, boolean>>(new Map()),
      Ref.make<ReadonlyMap<PositionKey, NonNegativeTickCount>>(new Map()),
      Ref.make<ReadonlyArray<RedstoneTriggerEvent>>([]),
      Ref.make<ReadonlyArray<HopperTransferEvent>>([]),
      Ref.make<ReadonlyMap<PositionKey, boolean>>(new Map()),
      Ref.make<ReadonlyArray<PoweredComponentTransition>>([]),
      Ref.make(false),
      Ref.make(INITIAL_TICK_COUNT),
    ])
    const state: RedstoneWorldState = {
      blockPower,
      board,
      conductivityLookups,
      dimensions,
      firstGameTickSeen,
      observedLamps,
      observedPistonStates,
      observedPoweredComponents,
      observedTriggerPower,
      pendingButtonPresses,
      pendingHopperTransferEvents,
      pendingLampTransitions,
      pendingPistonTransitions,
      pendingPoweredComponentTransitions,
      pendingTargetHits,
      pendingTriggerEvents,
      power,
      scheduledLampOffTicks,
      scheduledTriggerTicks,
      tickCount,
      timedCircuit,
    }
    redstonePowerTickContextFactories.set(
      state,
      makeRedstonePowerTickContextFactory(state, EMPTY_DIMENSIONS, EMPTY_CONDUCTIVITY_LOOKUPS),
    )
    return state
  },
)

const snapshotMap = (snapshot: RedstoneWorldSnapshot): DimensionSnapshot => {
  const components = new Map<PositionKey, RedstoneComponentSnapshot>()
  const orderedComponents = [...snapshot.components]
    .sort((left, right) => comparePositionCoordinates(left.position, right.position))
  for (const component of orderedComponents) {
    const copied = copyComponentSnapshot(component)
    components.set(redstoneNodeId(snapshot.dimension, copied.position), copied)
  }
  return components
}

const findDuplicateSnapshotPosition = (
  snapshot: RedstoneWorldSnapshot,
): Option.Option<RedstonePosition> => {
  const positions = new Set<PositionKey>()
  for (const component of snapshot.components) {
    const nodeId = redstoneNodeId(snapshot.dimension, component.position)
    if (positions.has(nodeId)) {
      return Option.some(component.position)
    }
    positions.add(nodeId)
  }
  return Option.none()
}

type NextSnapshotState = Readonly<{
  dimensions: ReadonlyMap<DimensionId, DimensionSnapshot>
  conductivityLookups: ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean>
}>

const orderedSnapshotDimensions = (
  current: ReadonlyMap<DimensionId, DimensionSnapshot>,
  snapshot: RedstoneWorldSnapshot,
): ReadonlyMap<DimensionId, DimensionSnapshot> => {
  const next = new Map(current)
  next.set(snapshot.dimension, snapshotMap(snapshot))
  return new Map([...next].sort(([left], [right]) => compareDimensionIds(left, right)))
}

const snapshotConductivityLookups = (
  current: ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean>,
  dimension: DimensionId,
  options?: RedstoneSnapshotSyncOptions,
): ReadonlyMap<DimensionId, (position: RedstonePosition) => boolean> => {
  const next = new Map(current)
  if (typeof options?.isRedstoneConductiveAt === 'function') {
    next.set(dimension, options.isRedstoneConductiveAt)
  } else {
    next.delete(dimension)
  }
  return next
}

const nextSnapshotStateFor = (
  state: RedstoneWorldState,
  snapshot: RedstoneWorldSnapshot,
  options?: RedstoneSnapshotSyncOptions,
): Effect.Effect<NextSnapshotState> => Effect.gen(function* nextSnapshotStateGenerator() {
  const [dimensions, conductivityLookups] = yield* Effect.all([
    Ref.get(state.dimensions),
    Ref.get(state.conductivityLookups),
  ], { concurrency: 1 })
  return {
    conductivityLookups: snapshotConductivityLookups(conductivityLookups, snapshot.dimension, options),
    dimensions: orderedSnapshotDimensions(dimensions, snapshot),
  }
})

const TRIGGERED_KINDS = new Set<ComponentKind>(['dispenser', 'dropper', 'note-block'])

const hasSavedOutput = (component: RedstoneComponentSnapshot): boolean =>
  RESTORED_OUTPUT_KINDS.has(component.kind) && typeof component.emits !== 'undefined'

/**
 * The power each arrived dispenser, dropper and note block already had in the restored tick, so that
 * being powered still is not a rising edge. A host that passes `triggered` has said so itself.
 */
const restoredTriggerPower = (
  circuit: CircuitReadout,
  arrived: ReadonlyArray<SnapshotEntry>,
): ReadonlyArray<readonly [PositionKey, boolean]> =>
  arrived
    .filter(({ component }) => TRIGGERED_KINDS.has(component.kind) && typeof component.triggered === 'undefined')
    .map(({ nodeId }) => [
      nodeId,
      isPowered(circuit.board, circuit.power, { context: circuit.powerReadContext, key: nodeId }),
    ])

/** Continues the circuits that arrived with saved outputs. Later snapshots do not read `emits` again. */
const restoreArrivedOutputs = (
  state: RedstoneWorldState,
  previous: ReadonlyMap<DimensionId, DimensionSnapshot>,
  next: ReadonlyMap<DimensionId, DimensionSnapshot>,
): Effect.Effect<void> =>
  Effect.gen(function* restoreArrivedOutputsGenerator() {
    const entries = flattenSnapshotEntries(next)
      .filter(({ dimension, nodeId }) => previous.get(dimension)?.has(nodeId) !== true)
    if (!entries.some(({ component }) => hasSavedOutput(component))) {
      return
    }
    const { context } = yield* redstonePowerTickContextFor(state, EMPTY_BLOCK_POWER_MAP)
    const restored = restoreTimedOutputs({
      arrived: new Set(entries.map(({ nodeId }) => nodeId)),
      board: yield* Ref.get(state.board),
      context,
      previous: yield* Ref.get(state.timedCircuit),
    })
    yield* Ref.set(state.timedCircuit, restored.timedCircuit)
    yield* Ref.set(state.power, restored.timedCircuit.power)
    yield* Ref.set(state.blockPower, restored.blockPower)
    const triggerPower = restoredTriggerPower(yield* circuitReadoutFor(state), entries)
    yield* Ref.update(state.observedTriggerPower, (observed) => new Map([...observed, ...triggerPower]))
  })

const installSnapshotState = (state: RedstoneWorldState, next: NextSnapshotState): Effect.Effect<void> =>
  Effect.gen(function* installSnapshotStateGenerator() {
    const previous = yield* Ref.getAndSet(state.dimensions, next.dimensions)
    yield* Ref.set(state.conductivityLookups, next.conductivityLookups)
    yield* Ref.set(state.board, circuitBoardFromSnapshots(next.dimensions))
    redstonePowerTickContextFactories.set(
      state,
      makeRedstonePowerTickContextFactory(state, next.dimensions, next.conductivityLookups),
    )
    yield* restoreArrivedOutputs(state, previous, next.dimensions)
  })

export const syncRedstoneSnapshot = (
  state: RedstoneWorldState,
  snapshot: RedstoneWorldSnapshot,
  options?: RedstoneSnapshotSyncOptions,
): Effect.Effect<void, Schema.SchemaError | RedstoneWorldSnapshotDuplicatePositionError> =>
  Effect.gen(function* syncRedstoneSnapshotGenerator() {
    const decoded = yield* Schema.decodeUnknownEffect(RedstoneWorldSnapshotSchema, { onExcessProperty: 'error' })(snapshot)
    const duplicatePosition = findDuplicateSnapshotPosition(decoded)
    if (Option.isSome(duplicatePosition)) {
      yield* Effect.fail({
        _tag: 'DuplicateRedstoneWorldSnapshotPosition',
        dimension: decoded.dimension,
        position: copyPosition(duplicatePosition.value),
      } satisfies RedstoneWorldSnapshotDuplicatePositionError)
    }
    const next = yield* nextSnapshotStateFor(state, decoded, options)
    yield* installSnapshotState(state, next)
  })

type LampTransitionResult = {
  readonly changed: ReadonlyArray<LampTransition>
  readonly current: ReadonlyMap<PositionKey, ObservedLamp>
  readonly offTicks: ReadonlyMap<PositionKey, NonNegativeTickCount>
}

/** Vanilla schedules a lit lamp's switch-off 4 game ticks, i.e. 2 redstone ticks, after it
 * loses power; switching on is immediate. */
const LAMP_TURN_OFF_DELAY_TICKS = 2

type LampSwitch = {
  readonly lit: boolean
  readonly offTick: Option.Option<NonNegativeTickCount>
}

/**
 * One lamp's switch for this redstone tick, modelled on vanilla's scheduled tick: a lit lamp
 * that is unpowered schedules a single switch-off, and when it comes due the lamp consults its
 * power at that moment. Regaining power inside the window therefore does not cancel the
 * schedule, it only makes the due tick a no-op.
 */
const nextLampSwitch = (input: {
  readonly now: NonNegativeTickCount
  readonly offTick: Option.Option<NonNegativeTickCount>
  readonly powered: boolean
  readonly reportedLit: boolean
}): LampSwitch => {
  const { now, offTick, powered, reportedLit } = input
  if (!reportedLit) {
    return { lit: powered, offTick: Option.none() }
  }
  if (Option.isSome(offTick)) {
    if (now < offTick.value) {
      return { lit: true, offTick }
    }
    return { lit: powered, offTick: Option.none() }
  }
  if (powered) {
    return { lit: true, offTick: Option.none() }
  }
  return { lit: true, offTick: Option.some(Schema.decodeUnknownSync(nonNegativeTickCountSchema)(now + LAMP_TURN_OFF_DELAY_TICKS)) }
}

type LampReadout = {
  readonly circuit: CircuitReadout
  readonly now: NonNegativeTickCount
  readonly offTicks: ReadonlyMap<PositionKey, NonNegativeTickCount>
  readonly previous: ReadonlyMap<PositionKey, ObservedLamp>
}

const lampEntry = (
  entry: SnapshotEntry,
  readout: LampReadout,
): {
  readonly changed: boolean
  readonly lamp: LampTransition
  readonly offTick: Option.Option<NonNegativeTickCount>
} => {
  const { component, dimension, nodeId } = entry
  const { circuit, now, offTicks, previous } = readout
  const reportedLit = previous.get(nodeId)?.lit ?? false
  const next = nextLampSwitch({
    now,
    offTick: Option.fromNullishOr(offTicks.get(nodeId)),
    powered: isLit(circuit.board, circuit.power, { context: circuit.powerReadContext, key: nodeId }),
    reportedLit,
  })
  const lamp: LampTransition = {
    dimension,
    lit: next.lit,
    position: copyPosition(component.position),
  }
  return { changed: reportedLit !== lamp.lit, lamp, offTick: next.offTick }
}

const lampOffTickEntries = (
  entry: SnapshotEntry,
  offTick: Option.Option<NonNegativeTickCount>,
): ReadonlyArray<readonly [PositionKey, NonNegativeTickCount]> =>
  Option.match(offTick, {
    onNone: () => [],
    onSome: (tick) => [[entry.nodeId, tick]],
  })

const collectLitLamps = (
  entries: ReadonlyArray<SnapshotEntry>,
  readout: LampReadout,
): LampTransitionResult => {
  const results = entries
    .filter(({ component }) => component.kind === 'lamp')
    .map((entry) => ({ entry, ...lampEntry(entry, readout) }))
  return {
    changed: results.filter(({ changed }) => changed).map(({ lamp }) => lamp),
    current: new Map(results.map(({ entry, lamp }): readonly [PositionKey, ObservedLamp] => [entry.nodeId, lamp])),
    offTicks: new Map(results.flatMap(({ entry, offTick }) => lampOffTickEntries(entry, offTick))),
  }
}

/** Lamps present in `previous` but no longer in `current` were removed from the world while
 * still lit, which is itself a lit -> unlit transition the host must be told about. The block
 * is gone, so no switch-off delay applies. */
const collectRemovedLampTransitions = (
  current: ReadonlyMap<PositionKey, ObservedLamp>,
  previous: ReadonlyMap<PositionKey, ObservedLamp>,
): ReadonlyArray<LampTransition> => {
  const removed: Array<LampTransition> = []
  for (const [nodeId, lamp] of previous) {
    if (!current.has(nodeId) && lamp.lit) {
      removed.push({ ...lamp, lit: false })
    }
  }
  return removed
}

/** Computes changed lamps and records them for the host-facing drain. */
export const collectLampTransitions = (state: RedstoneWorldState): Effect.Effect<void> =>
  Effect.gen(function* collectLampTransitionsGenerator() {
    const [circuit, dimensions, previous, offTicks, now] = yield* Effect.all([
      circuitReadoutFor(state),
      Ref.get(state.dimensions),
      Ref.get(state.observedLamps),
      Ref.get(state.scheduledLampOffTicks),
      Ref.get(state.tickCount),
    ])
    const entries = flattenSnapshotEntries(dimensions)
    const { changed, current, offTicks: nextOffTicks } = collectLitLamps(entries, { circuit, now, offTicks, previous })
    const allChanged = [...changed, ...collectRemovedLampTransitions(current, previous)]
    yield* Ref.set(state.observedLamps, current)
    yield* Ref.set(state.scheduledLampOffTicks, nextOffTicks)
    if (allChanged.length > NO_ITEMS) {
      yield* Ref.update(state.pendingLampTransitions, (pending) => [...pending, ...allChanged])
    }
  })

const pistonStateFor = (powered: boolean): PistonState => {
  if (powered) {
    return 'extended'
  }
  return 'retracted'
}

type PistonTransitionResult = {
  readonly changed: ReadonlyArray<readonly [PositionKey, PoweredPistonTransition]>
  readonly current: ReadonlyMap<PositionKey, PistonState>
}

/** 0 or 1 tagged transitions — an array rather than `T | undefined` so "no transition" is a
 * concrete, structural value instead of a sentinel a caller must remember to check for. */
const pistonTransitionEntry = (
  entry: SnapshotEntry,
  circuit: CircuitReadout,
  previous: ReadonlyMap<PositionKey, PistonState>,
): { readonly desired: PistonState; readonly transitions: ReadonlyArray<readonly [PositionKey, PoweredPistonTransition]> } => {
  const { component, dimension, nodeId } = entry
  const powered = isPowered(circuit.board, circuit.power, { context: circuit.powerReadContext, key: nodeId })
  const desired = pistonStateFor(powered)
  const observed = previous.get(nodeId) ?? component.pistonState ?? 'retracted'
  const physicalState = component.pistonState ?? observed
  if (observed === desired || physicalState === desired) {
    return { desired, transitions: [] }
  }
  return {
    desired,
    transitions: [[nodeId, {
      dimension,
      facing: component.pistonFacing ?? component.facing ?? 'north',
      kind: component.pistonKind ?? 'normal',
      piston: copyPosition(component.position),
      powered,
      state: physicalState,
    }]],
  }
}

const computePistonTransitions = (
  circuit: CircuitReadout,
  entries: ReadonlyArray<SnapshotEntry>,
  previous: ReadonlyMap<PositionKey, PistonState>,
): PistonTransitionResult => {
  const current = new Map<PositionKey, PistonState>()
  const changed: Array<readonly [PositionKey, PoweredPistonTransition]> = []
  for (const entry of entries) {
    if (entry.component.kind === 'piston') {
      const { desired, transitions } = pistonTransitionEntry(entry, circuit, previous)
      current.set(entry.nodeId, desired)
      changed.push(...transitions)
    }
  }
  return { changed, current }
}

/** Emits one request when a piston's desired powered state changes. */
export const collectPistonTransitions = (state: RedstoneWorldState): Effect.Effect<void> =>
  Effect.gen(function* collectPistonTransitionsGenerator() {
    const [circuit, dimensions, previous] = yield* Effect.all([
      circuitReadoutFor(state),
      Ref.get(state.dimensions),
      Ref.get(state.observedPistonStates),
    ])
    const entries = flattenSnapshotEntries(dimensions)
    const { changed, current } = computePistonTransitions(circuit, entries, previous)
    yield* Ref.set(state.observedPistonStates, current)
    if (changed.length > NO_ITEMS) {
      yield* Ref.update(state.pendingPistonTransitions, (pending) => [
        ...pending,
        ...changed.map(([, transition]) => transition),
      ])
    }
  })

const POWERED_KINDS = new Set<ComponentKind>(['powered-rail', 'door', 'trapdoor'])

const isTriggeredComponentKind = (kind: ComponentKind): kind is TriggeredComponentKind =>
  TRIGGERED_KINDS.has(kind)

const isPoweredComponentKind = (kind: ComponentKind): kind is PoweredComponentKind =>
  POWERED_KINDS.has(kind)

type TriggerEventResult = {
  readonly current: ReadonlyMap<PositionKey, boolean>
  readonly dueTicks: ReadonlyMap<PositionKey, NonNegativeTickCount>
  readonly triggered: ReadonlyArray<RedstoneTriggerEvent>
}

type TriggerReadout = {
  readonly circuit: CircuitReadout
  readonly dueTicks: ReadonlyMap<PositionKey, NonNegativeTickCount>
  readonly now: NonNegativeTickCount
  readonly previous: ReadonlyMap<PositionKey, boolean>
}

/** Vanilla schedules a dispenser's or dropper's action four game ticks, i.e. two redstone
 * ticks, after its rising edge. A note block plays in the tick power arrives. */
const DELAYED_TRIGGER_KINDS = new Set<ComponentKind>(['dispenser', 'dropper'])
const TRIGGER_DELAY_TICKS = 2

const triggerEventFacing = (
  component: Pick<RedstoneComponentSnapshot, 'kind' | 'facing'>,
): Partial<Record<'facing', BlockStateFacing>> => {
  if (component.kind === 'note-block') {
    return {}
  }
  return withOptional('facing', component.facing)
}

const triggerEventsWhen = (enabled: boolean, entry: SnapshotEntry): ReadonlyArray<RedstoneTriggerEvent> => {
  const { component, dimension } = entry
  if (!enabled || !isTriggeredComponentKind(component.kind)) {
    return []
  }
  return [{
    dimension,
    kind: component.kind,
    position: copyPosition(component.position),
    ...triggerEventFacing(component),
  }]
}

/**
 * The scheduled-tick step for one dispenser or dropper. A rising edge schedules one action two
 * ticks ahead, and the action fires when due whatever the power is by then. Edges are at least
 * two ticks apart, so an edge never finds an action still pending: it either follows the firing
 * one or comes later. The action reads the snapshot of the tick it fires in, so a removed block
 * drops its schedule and a turned block acts along its current facing.
 */
const delayedTriggerStep = (input: {
  readonly due: Option.Option<NonNegativeTickCount>
  readonly now: NonNegativeTickCount
  readonly rising: boolean
}): { readonly dueTick: Option.Option<NonNegativeTickCount>; readonly fires: boolean } => {
  const { due, now, rising } = input
  const fires = Option.isSome(due) && now >= due.value
  if (rising) {
    return {
      dueTick: Option.some(Schema.decodeUnknownSync(nonNegativeTickCountSchema)(now + TRIGGER_DELAY_TICKS)),
      fires,
    }
  }
  return { dueTick: Option.filter(due, (tick) => now < tick), fires }
}

const triggerEventEntry = (
  entry: SnapshotEntry,
  readout: TriggerReadout,
): {
  readonly dueTick: Option.Option<NonNegativeTickCount>
  readonly events: ReadonlyArray<RedstoneTriggerEvent>
  readonly powered: boolean
} => {
  const { component, nodeId } = entry
  const { circuit, dueTicks, now, previous } = readout
  const powered = isPowered(circuit.board, circuit.power, { context: circuit.powerReadContext, key: nodeId })
  const wasTriggered = previous.get(nodeId) ?? component.triggered ?? false
  const rising = !wasTriggered && powered
  if (!DELAYED_TRIGGER_KINDS.has(component.kind)) {
    return { dueTick: Option.none(), events: triggerEventsWhen(rising, entry), powered }
  }
  const step = delayedTriggerStep({ due: Option.fromNullishOr(dueTicks.get(nodeId)), now, rising })
  return { dueTick: step.dueTick, events: triggerEventsWhen(step.fires, entry), powered }
}

const computeTriggerEvents = (
  entries: ReadonlyArray<SnapshotEntry>,
  readout: TriggerReadout,
): TriggerEventResult => {
  const current = new Map<PositionKey, boolean>()
  const dueTicks = new Map<PositionKey, NonNegativeTickCount>()
  const triggered: Array<RedstoneTriggerEvent> = []
  for (const entry of entries.filter(({ component }) => TRIGGERED_KINDS.has(component.kind))) {
    const { dueTick, events, powered } = triggerEventEntry(entry, readout)
    current.set(entry.nodeId, powered)
    if (Option.isSome(dueTick)) {
      dueTicks.set(entry.nodeId, dueTick.value)
    }
    triggered.push(...events)
  }
  return { current, dueTicks, triggered }
}

/** Emits deterministic actions for one-shot powered components. */
export const collectTriggerEvents = (state: RedstoneWorldState): Effect.Effect<void> =>
  Effect.gen(function* collectTriggerEventsGenerator() {
    const [circuit, dimensions, previous, dueTicks, now] = yield* Effect.all([
      circuitReadoutFor(state),
      Ref.get(state.dimensions),
      Ref.get(state.observedTriggerPower),
      Ref.get(state.scheduledTriggerTicks),
      Ref.get(state.tickCount),
    ])
    const entries = flattenSnapshotEntries(dimensions)
    const result = computeTriggerEvents(entries, { circuit, dueTicks, now, previous })
    yield* Ref.set(state.observedTriggerPower, result.current)
    yield* Ref.set(state.scheduledTriggerTicks, result.dueTicks)
    if (result.triggered.length > NO_ITEMS) {
      yield* Ref.update(state.pendingTriggerEvents, (pending) => [...pending, ...result.triggered])
    }
  })

const hopperPowered = (component: RedstoneComponentSnapshot, circuit: CircuitReadout, nodeId: PositionKey): boolean =>
  component.enabled === false || isPowered(circuit.board, circuit.power, { context: circuit.powerReadContext, key: nodeId })

const computeHopperTransfers = (
  circuit: CircuitReadout,
  entries: NonEmptyReadonlyArray<SnapshotEntry>,
  elapsedRedstoneTicks: NonNegativeTickCount,
): NonEmptyReadonlyArray<readonly [PositionKey, HopperTransferEvent]> => {
  const eventFor = ({ component, dimension, nodeId }: SnapshotEntry) => [nodeId, {
    dimension,
    elapsedRedstoneTicks,
    position: copyPosition(component.position),
    powered: hopperPowered(component, circuit, nodeId),
  }] as const
  const [first, ...rest] = entries
  return [eventFor(first), ...rest.map(eventFor)]
}

export const captureObservedTick = (
  state: RedstoneWorldState,
  context: RedstoneObservationTickContext,
  result: PowerTickWithProvenance,
): Effect.Effect<void> => Effect.gen(function* captureObservedTickGenerator() {
  const recorder = observationRecorders.get(state)
  if (recorder?.enabled !== true) {
    return
  }
  const [dimensions, timedCircuit, tickCount] = yield* Effect.all([
    Ref.get(state.dimensions),
    Ref.get(state.timedCircuit),
    Ref.get(state.tickCount),
  ], { concurrency: 1 })
  const tick = Schema.decodeUnknownSync(nonNegativeTickCountSchema)(tickCount + ONE_TICK)
  recorder.ticks.push({
    blockPower: copyBlockPower(result.blockPower),
    conductivityAnswers: new Map(context.conductivityAnswers),
    dimensions: copyDimensions(dimensions),
    power: new Map(result.power),
    provenance: copyProvenance(result.provenance),
    tick,
    timedCircuit: copyTimedCircuit(timedCircuit),
  })
  if (recorder.ticks.length > REDSTONE_OBSERVATION_HISTORY_LIMIT) {
    recorder.ticks.shift()
  }
})

/** Emits each hopper's power state and the elapsed redstone ticks for host planning. */
export const collectHopperTransferEvents = (
  state: RedstoneWorldState,
  ticks: NonNegativeTickCount,
): Effect.Effect<void> =>
  Effect.gen(function* collectHopperTransferEventsGenerator() {
    const dimensions = yield* Ref.get(state.dimensions)
    const entries = hopperEntriesFromSnapshots(dimensions)
    if (!isNonEmptyReadonlyArray(entries)) {
      return
    }
    const circuit = yield* circuitReadoutFor(state)
    const transfers = computeHopperTransfers(circuit, entries, ticks)
    yield* Ref.update(state.pendingHopperTransferEvents, (pending) => [
      ...pending,
      ...transfers.map(([, event]) => event),
    ])
  })

type PoweredComponentResult = {
  readonly changed: ReadonlyArray<readonly [PositionKey, PoweredComponentTransition]>
  readonly current: ReadonlyMap<PositionKey, boolean>
}

/** A door is powered when either of its two halves is, so a half also answers for its other half. */
const isPoweredEntry = (entry: SnapshotEntry, circuit: CircuitReadout): boolean => {
  const { component, dimension, nodeId } = entry
  const own = isPowered(circuit.board, circuit.power, { context: circuit.powerReadContext, key: nodeId })
  if (own || !component.otherHalf) {
    return own
  }
  return isPowered(circuit.board, circuit.power, {
    context: circuit.powerReadContext,
    key: redstoneNodeId(dimension, component.otherHalf),
  })
}

const poweredComponentEntry = (
  entry: SnapshotEntry,
  circuit: CircuitReadout,
  previous: ReadonlyMap<PositionKey, boolean>,
): { readonly powered: boolean; readonly transitions: ReadonlyArray<readonly [PositionKey, PoweredComponentTransition]> } => {
  const { component, dimension, nodeId } = entry
  const powered = isPoweredEntry(entry, circuit)
  const observed = previous.get(nodeId) ?? component.powered ?? false
  if (observed === powered || !isPoweredComponentKind(component.kind)) {
    return { powered, transitions: [] }
  }
  return {
    powered,
    transitions: [[nodeId, {
      dimension,
      kind: component.kind,
      position: copyPosition(component.position),
      powered,
    }]],
  }
}

const computePoweredComponentTransitions = (
  circuit: CircuitReadout,
  entries: ReadonlyArray<SnapshotEntry>,
  previous: ReadonlyMap<PositionKey, boolean>,
): PoweredComponentResult => {
  const current = new Map<PositionKey, boolean>()
  const changed: Array<readonly [PositionKey, PoweredComponentTransition]> = []
  for (const entry of entries) {
    if (POWERED_KINDS.has(entry.component.kind)) {
      const { powered, transitions } = poweredComponentEntry(entry, circuit, previous)
      current.set(entry.nodeId, powered)
      changed.push(...transitions)
    }
  }
  return { changed, current }
}

/** Emits deterministic state transitions for continuously powered components. */
export const collectPoweredComponentTransitions = (state: RedstoneWorldState): Effect.Effect<void> =>
  Effect.gen(function* collectPoweredComponentTransitionsGenerator() {
    const [circuit, dimensions, previous] = yield* Effect.all([
      circuitReadoutFor(state),
      Ref.get(state.dimensions),
      Ref.get(state.observedPoweredComponents),
    ])
    const entries = flattenSnapshotEntries(dimensions)
    const { changed, current } = computePoweredComponentTransitions(circuit, entries, previous)
    yield* Ref.set(state.observedPoweredComponents, current)
    if (changed.length > NO_ITEMS) {
      yield* Ref.update(state.pendingPoweredComponentTransitions, (pending) => [
        ...pending,
        ...changed.map(([, transition]) => transition),
      ])
    }
  })

const runtimeStates = new WeakMap<RedstoneWorldRuntimeService, RedstoneWorldState>()

export type RedstoneWorldRuntimeStateError = {
  readonly _tag: 'UnregisteredRedstoneWorldRuntime'
  readonly message: 'RedstoneWorldRuntime was not created by makeRedstoneWorldRuntime'
}

export const RedstoneWorldRuntimeStateErrorSchema: Schema.Codec<RedstoneWorldRuntimeStateError, unknown> =
  structSchema({
    _tag: literalSchema('UnregisteredRedstoneWorldRuntime'),
    message: literalSchema('RedstoneWorldRuntime was not created by makeRedstoneWorldRuntime'),
  })

export const redstoneWorldStateFor = (
  runtime: RedstoneWorldRuntimeService,
): Effect.Effect<RedstoneWorldState, RedstoneWorldRuntimeStateError> => {
  const state = runtimeStates.get(runtime)
  if (typeof state === 'undefined') {
    return Effect.fail({
      _tag: 'UnregisteredRedstoneWorldRuntime',
      message: 'RedstoneWorldRuntime was not created by makeRedstoneWorldRuntime',
    })
  }
  return Effect.succeed(state)
}

/** Reads the current actuator condition after the latest power tick; missing or other components return None. */
export const observeActuatorPower = (
  runtime: RedstoneWorldRuntimeService,
  dimension: DimensionId,
  position: RedstonePosition,
): Effect.Effect<Option.Option<boolean>, RedstoneWorldRuntimeStateError> => Effect.gen(function* observeActuatorPowerGenerator() {
  const state = yield* redstoneWorldStateFor(runtime)
  const dimensions = yield* Ref.get(state.dimensions)
  const nodeId = redstoneNodeId(dimension, position)
  const component = dimensions.get(dimension)?.get(nodeId)
  if (component?.kind !== 'hopper' && component?.kind !== 'dispenser') {
    return Option.none()
  }
  const circuit = yield* circuitReadoutFor(state)
  if (component.kind === 'hopper') {
    return Option.some(hopperPowered(component, circuit, nodeId))
  }
  return Option.some(isPowered(circuit.board, circuit.power, { context: circuit.powerReadContext, key: nodeId }))
})

/** A door reports the stronger of its two halves, matching `isPoweredEntry`. */
const entrySignalLevel = (entry: SnapshotEntry, circuit: CircuitReadout): PowerLevel => {
  const { component, dimension, nodeId } = entry
  const levelAt = (key: PositionKey): PowerLevel =>
    signalLevelAt(circuit.board, circuit.power, { context: circuit.powerReadContext, key })
  if (!component.otherHalf) {
    return levelAt(nodeId)
  }
  return Math.max(levelAt(nodeId), levelAt(redstoneNodeId(dimension, component.otherHalf)))
}

/**
 * Reads the signal level (0-15) of the component at a position as of the last
 * power tick, or `None` when the synced snapshot has no component there.
 *
 * Wire and sources report their own level, so a comparator, repeater, torch or
 * observer reports its output. Every other component reports the level driving
 * it, and either half of a door reports the stronger of the two.
 */
export const observeSignalLevel = (
  runtime: RedstoneWorldRuntimeService,
  dimension: DimensionId,
  position: RedstonePosition,
): Effect.Effect<Option.Option<PowerLevel>, RedstoneWorldRuntimeStateError> => Effect.gen(function* observeSignalLevelGenerator() {
  const state = yield* redstoneWorldStateFor(runtime)
  const dimensions = yield* Ref.get(state.dimensions)
  const nodeId = redstoneNodeId(dimension, position)
  const component = dimensions.get(dimension)?.get(nodeId)
  if (!component) {
    return Option.none()
  }
  const circuit = yield* circuitReadoutFor(state)
  return Option.some(entrySignalLevel({ component, dimension, nodeId }, circuit))
})

const enableObservationRecorder = (
  state: RedstoneWorldState,
  recorder: ObservationRecorder | undefined,
): Effect.Effect<void> => Effect.sync(() => {
  if (recorder) {
    recorder.enabled = true
    return
  }
  observationRecorders.set(state, { enabled: true, ticks: [] })
})

/** Enables or disables per-tick captures for internal observation consumers. */
export const setRedstoneObservationEnabled = (
  runtime: RedstoneWorldRuntimeService,
  enabled: boolean,
): Effect.Effect<void, RedstoneWorldRuntimeStateError> => Effect.gen(function* setRedstoneObservationEnabledGenerator() {
  const state = yield* redstoneWorldStateFor(runtime)
  const recorder = observationRecorders.get(state)
  if (enabled) {
    if (recorder?.enabled) {
      return
    }
    yield* enableObservationRecorder(state, recorder)
    return
  }
  if (recorder) {
    recorder.enabled = false
  }
})

/** Returns isolated copies of recorded ticks; reading history never changes the runtime. */
export const redstoneTickObservationsFor = (
  runtime: RedstoneWorldRuntimeService,
): Effect.Effect<ReadonlyArray<RedstoneTickObservation>, RedstoneWorldRuntimeStateError> =>
  Effect.map(redstoneWorldStateFor(runtime), (state) =>
    (observationRecorders.get(state)?.ticks ?? []).map(copyTickObservation),
  )

export const makeRedstoneWorldRuntime: Effect.Effect<RedstoneWorldRuntimeService> = Effect.gen(
  function* makeRedstoneWorldRuntimeGenerator() {
    const state = yield* makeRedstoneWorldState
    const runtime: RedstoneWorldRuntimeService = {
      drainHopperTransferEvents: Ref.getAndSet(state.pendingHopperTransferEvents, []),
      drainLampTransitions: Ref.getAndSet(state.pendingLampTransitions, []),
      drainPistonTransitions: Ref.getAndSet(state.pendingPistonTransitions, []),
      drainPoweredComponentTransitions: Ref.getAndSet(state.pendingPoweredComponentTransitions, []),
      drainTriggerEvents: Ref.getAndSet(state.pendingTriggerEvents, []),
      hitTarget: (dimension, position, hit) =>
        Ref.update(state.pendingTargetHits, (pending) => {
          const key = redstoneNodeId(dimension, position)
          if (pending.has(key)) {
            return pending
          }
          return new Map(pending).set(key, { ...hit })
        }),
      pressButton: (dimension, position) =>
        Ref.update(state.pendingButtonPresses, (pending) => {
          const next = new Set(pending)
          next.add(redstoneNodeId(dimension, position))
          return next
        }),
      restoreEvents: (events) =>
        Effect.uninterruptible(
          Effect.all([
            Ref.update(state.pendingHopperTransferEvents, (pending) => [...events.hopper, ...pending]),
            Ref.update(state.pendingLampTransitions, (pending) => [...events.lamp, ...pending]),
            Ref.update(state.pendingPistonTransitions, (pending) => [...events.piston, ...pending]),
            Ref.update(state.pendingPoweredComponentTransitions, (pending) => [...events.powered, ...pending]),
            Ref.update(state.pendingTriggerEvents, (pending) => [...events.trigger, ...pending]),
          ], { concurrency: 1, discard: true }),
        ),
      syncSnapshot: (snapshot, options) => syncRedstoneSnapshot(state, snapshot, options),
    }
    runtimeStates.set(runtime, state)
    return runtime
  },
)

export const RedstoneWorldRuntimeLayer: Layer.Layer<RedstoneWorldRuntime> = Layer.effect(
  RedstoneWorldRuntime,
  makeRedstoneWorldRuntime,
)
