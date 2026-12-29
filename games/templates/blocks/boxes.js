import { THREE } from '@ploot/engine'

// Many painted boxes, one draw call. Coordinates relative to the attachment bone.
export function boxes(parts) {
  const cube = new THREE.BoxGeometry().toNonIndexed(), g = new THREE.BufferGeometry()
  const pos = [], colors = [], color = new THREE.Color()
  for (const [x, y, z, w, h, d, paint] of parts) {
    const a = cube.attributes.position
    color.set(paint)
    for (let i = 0; i < a.count; i++) {
      pos.push(x + w * a.getX(i), y + h * a.getY(i), z + d * a.getZ(i))
      colors.push(color.r, color.g, color.b)
    }
  }
  cube.dispose()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  g.computeVertexNormals()
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true }))
}

export function release(m) {
  m.removeFromParent()
  m.geometry.dispose()
  m.material.dispose()
}
