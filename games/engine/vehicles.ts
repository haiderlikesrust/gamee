import { vehicle as racer, type VehicleKind as RacerKind } from './models'
import { VehicleRig, VEHICLES, type VehicleColors } from './vehicles-kit'
import './vehicles-land'
import './vehicles-air'

// One door for every vehicle: vehicle('tank').

export type VehicleKind = RacerKind | 'car' | 'sports' | 'pickup' | 'van' | 'bus' | 'truck' | 'patrol' | 'motorbike' | 'tank' | 'hovertank' | 'plane' | 'jet' | 'helicopter' | 'starfighter' | 'freighter' | 'speedboat' | 'boat' | 'sailship' | 'tractor' | 'train' | 'wagon' | 'airship'

const RACERS = ['kart', 'hover', 'buggy']
export function vehicle(kind?: RacerKind, colors?: VehicleColors): ReturnType<typeof racer>
export function vehicle(kind: string, colors?: VehicleColors): VehicleRig
export function vehicle(kind: string = 'kart', colors: VehicleColors = {}) {
  const def = VEHICLES[kind]
  if (def) return new VehicleRig(kind, def, colors)
  if (!RACERS.includes(kind)) throw new Error(`Unknown vehicle "${kind}". Kinds: ${[...RACERS, ...Object.keys(VEHICLES)].join(', ')}`)
  return racer(kind as RacerKind, colors)
}
export { defineVehicle, VehicleRig, VEHICLES } from './vehicles-kit'
