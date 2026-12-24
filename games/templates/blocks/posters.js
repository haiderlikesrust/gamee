// The coin of this game at the camp: a board behind the old beacon and a flag on its tallest post. The beacon
// is the one thing nobody can dig away. Looks only. ctx.signs is explained in the engine guide.

export function hangPosters({ signs }, land) {
  const { start, world, sites } = land, { yaw } = start, y = start.at.y, fx = Math.sin(yaw), fz = Math.cos(yaw)
  const at = (ahead, right) => [start.at.x + fx * ahead - fz * right, y, start.at.z + fz * ahead + fx * right]
  signs.board({ at: at(12.8, 0.5), turn: yaw + Math.PI, width: 5, posts: 2 })
  const [x, v, z, tall] = sites.home.posts[2], p = world.center(x, v + tall, z)
  signs.flag({ at: [p.x, p.y - 0.5, p.z], turn: yaw + Math.PI, height: 4.5 })
}
