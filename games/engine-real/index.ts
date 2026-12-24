// The engine with its realistic look. Everything of the soft engine is here too,
// so one bundle serves both kinds of games: defineGame({ look: 'real', ... }).
export * from '../engine/index'

export { defineGame, realLook, surface, type RealGame, type RealLook } from './look'
export { realLight, realSky, useRealShaders, RealRenderer, RealSky, MOODS, MOOD_NAMES, type Mood, type RealLight, type RealLightOptions, type RealPost, type BounceOptions } from './light'

export { surfaceKind, surfaceWeather, surfaceQuality, preloadSurfaces, edges, recipeOf, isRealSurface, REAL_SURFACES, type RealMaterial, type RealSurface, type SurfaceKind, type SurfaceOptions } from './surface'
export { decal, decals, preloadDecals, bulletKind, DECALS, type DecalKind, type DecalOptions } from './decal'
export { ground, type Ground, type GroundOptions } from './ground'
export { touched, touchedAt, underfoot, type Touch } from './touch'

export { soldier, prepareBodies, skinModel, RealBody, SIDES, ROLES, type SoldierOptions } from './soldier'
export type { Side, Role } from './outfit'
export { person, STYLES, type PersonOptions, type Style } from './people'
export { fighter, fighterOf, squad, prepareSquad, way, Fighter, type FighterOptions, type SquadOptions, type Stand, type Way } from './squad'
export { mindOf, alarm, danger, watched, Mind, type Order, type Shout } from './mind'

export { gun, GUN_KINDS, type GunKind } from './guns'
export { GUN_STATS, type GunStats } from './recoil'
export { viewGun, prepareGuns, type ViewGun, type ViewGunLook } from './viewgun'
export { loadout, Loadout, type LoadoutOptions } from './loadout'
export { operation, Operation, trooper, type Group, type Mission, type OperationEvents, type OperationOptions, type Stage, type StageData, type StageKind, type Zone } from './operation'
export { grenade, type GrenadeOptions } from './grenade'
export { rivals, type RivalOptions } from './rival'
export { equip, prepareCompany } from './company'

export { building, STOREY, type BuildingOptions, type BuildingStyle, type House } from './building'
export { street, warStreet, cityBlock, townLamps, bellTower, type StreetOptions, type TownPlace, type WarStreetOptions, type CityBlockOptions } from './street'
export { quarter, type Quarter, type QuarterOptions, type QuarterStreet, type QuarterRow, type QuarterHouse, type QuarterProp } from './quarter'
export { prop, realProps, PROPS, type PropKind, type PropOptions } from './cover'
export { wreck, type WreckOptions } from './wreck'

export { terrain, stream, Terrain, LandRoad, Hook, type TerrainOptions, type LandLook, type RoadOptions, type StreamOptions } from './terrain'
export { tree, plant, forest, rocks, log, TREES, TREE_SIZE, type TreeKind, type TreeOptions, type Plant, type ForestOptions } from './trees'
export { foliage, type FoliageOptions, type GrassMix } from './grass'
export { water, puddle, type WaterOptions } from './water'
export { car, prepareCars, designOf, CARS, type CarKind, type CarOptions } from './cars'
export { traffic, parked, Traffic, type TrafficOptions, type ParkedCar } from './traffic'
export { city, type City, type CityOptions, type CityStyle, type Walk } from './city'
export { pedestrians, preparePedestrians, Pedestrians, type PedestrianOptions } from './pedestrians'

export { effects, smoke, standing, PUFF, type RealFx, type SmokeLook, type SmokeOptions, type Standing } from './smoke'
export { impact, sparks, bits, type ImpactKind, type ImpactOptions, type BitKind } from './impacts'
export { blastFx, type BlastOptions, type BlastSize } from './blast'
export { muzzle, casing, tracer, nearMiss, shot, type MuzzleOptions, type ShotOptions } from './muzzle'
export { sounds, sound, soundLoop, gunSound, blastSound, footstep, SOUNDS, type Place } from './sounds'
export { air, burning, smokeColumn, embers, driftDust, rain, ash, type AirOptions, type FireOptions } from './ambience'
