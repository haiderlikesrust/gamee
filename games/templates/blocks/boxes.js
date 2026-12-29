import { THREE } from '@ploot/engine'

// Many painted boxes, one draw call. Coordinates relative to the attachment bone.
// material comes from thingMaterial() and may be shared by all parts that are in the same light.
export function boxes(parts, material) {
  const cube = new THREE.BoxGeometry().toNonIndexed(), g = new THREE.BufferGeometry()
  const pos = [], colors = [], tile = [], color = new THREE.Color()
  for (const [x, y, z, w, h, d, paint] of parts) {
    const a = cube.attributes.position
    color.set(paint)
    for (let i = 0; i < a.count; i++) {
      pos.push(x + w * a.getX(i), y + h * a.getY(i), z + d * a.getZ(i))
      colors.push(color.r, color.g, color.b)
      // Plain colour, no picture and no shine of its own.
      tile.push(-1, 0, 0)
    }
  }
  cube.dispose()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  g.setAttribute('aTile', new THREE.Float32BufferAttribute(tile, 3))
  g.setAttribute('aPx', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2))
  g.computeVertexNormals()
  return new THREE.Mesh(g, material)
}

/** The material stays: whoever made it takes it away. */
export function release(m) {
  m.removeFromParent()
  m.geometry.dispose()
}
