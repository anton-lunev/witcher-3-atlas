// Only the structural cave set, without the game's distance blockers or collision proxies.
export const caveShell =
  /^cave_(?:ceiling_[acd]|niche_a|wall_(?!.*_distance$)\w+|terrain_\w+|ground_(?:small_)?(?:mud_pebbles|mount_gravel|grass_rocks)(?:_snow)?)$/;
