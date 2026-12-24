import './free'
import { makeSure } from './sure'
import { tape } from './tape'

// The very first thing in the engine's file, before three.js and before any game.
if (typeof window !== 'undefined') { makeSure(); if (window.parent !== window) tape.install() }
