import { loadProject, orientation, parseArgs, runCli } from './cli.mjs';

const USAGE = 'Usage: node scripts/audit_cam.mjs <project> [landscape|portrait] [--show file.js]';
const CHECKPOINTS = [0.02, 0.2, 0.4, 0.6, 0.8, 0.98];

function firstBlock(world, eye, target, clearance) {
  const d = Math.hypot(target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]);
  const samples = Math.ceil(d * 8);
  for (let i = 1; i < samples; i++) {
    const q = i / samples;
    if (d * (1 - q) < clearance) break;
    const point = eye.map((x, j) => x + (target[j] - x) * q);
    if (solid(world, point)) return d * q;
  }
  return 0;
}

function solid(world, point) {
  const block = world.get(...point.map(Math.floor));
  return block && block !== 9;
}

await runCli(async (args, signal) => {
  const parsed = parseArgs(args, 1, ['show'], USAGE, 2);
  if (!parsed) return;
  const { positional: [projectPath, format], flags } = parsed;
  const formats = format === undefined ? ['landscape', 'portrait'] : [orientation(format)];
  const project = await loadProject(projectPath, flags.show);
  const { default: show } = project.showModule;
  const { viewProj, M } = await project.load('lib/voxel.js');
  const worlds = new Map();
  let failures = 0;

  for (const orient of formats) {
    const film = project.film(orient);
    if (!film.shots.length) throw new Error('The show contains no shots');
    if (film.errors.length) {
      for (const error of film.errors) console.error(`${orient}: ${error}`);
      failures += film.errors.length;
      continue;
    }
    const aspect = film.W / film.H;
    for (const [index, shot] of film.shots.entries()) {
      signal.throwIfAborted();
      if (!shot.vox) continue;
      const details = new Set();
      for (const u of CHECKPOINTS) {
        const camera = film.voxOpts(index, shot.start + shot.dur * u);
        let scene = camera.scene;
        if (typeof scene === 'string') {
          if (!worlds.has(scene)) worlds.set(scene, show.worlds[scene]());
          scene = worlds.get(scene);
        }
        const world = scene.world;
        if (solid(world, camera.eye)) details.add(`camera inside a block at ${u}`);
        const matrix = viewProj(camera, aspect);
        const cast = Object.entries(show.voxCast ?? {});
        for (const character of (camera.characters ?? []).slice(0, 2)) {
          const [x, y, z] = character.pos;
          const point = [x, y + 1.6 * (character.size ?? 1), z];
          const projected = M.apply(matrix.vp ?? matrix, [...point, 1]);
          const ndcX = projected[0] / projected[3];
          const ndcY = projected[1] / projected[3];
          const id = cast.find(([, palette]) => palette === character.palette)?.[0] ?? character.who ?? 'person';
          if (projected[3] <= 0 || Math.abs(ndcX) > 1 || Math.abs(ndcY) > 1) {
            details.add(`${id} off screen at ${u} (${ndcX.toFixed(2)}, ${ndcY.toFixed(2)})`);
            continue;
          }
          const obstruction = firstBlock(world, camera.eye, point, 0.6);
          if (obstruction) details.add(`${id} hidden at ${u} (block ${obstruction.toFixed(1)} away)`);
        }
        const near = firstBlock(world, camera.eye, camera.target, 0);
        if (near && near < 2.2) details.add(`block ${near.toFixed(1)} in front of the lens at ${u}`);
      }
      if (details.size) {
        failures++;
        console.log(orient, shot.id, [...details].join(' | '));
      }
    }
  }

  if (failures) throw new Error(`${failures} camera or show checks failed`);
  console.log('PASS');
});
