// =============================================================
// main.js — Game orchestration
//
// Responsibilities:
//   • Set up Three.js (scene, renderer, camera)
//   • Capture keyboard + mouse input
//   • Manage the Pointer Lock API (mouse capture for mouse-look)
//   • Run the main game loop (requestAnimationFrame)
//   • Drive the state machine: MENU → PLAYING → GAMEOVER | VICTORY
//   • Coordinate subsystems: player, weapon, enemies, UI
// =============================================================

// Wrap everything in an IIFE to avoid polluting the global scope
(function () {

  // ===========================================================
  // Three.js setup
  // ===========================================================
  const canvas = document.getElementById('gameCanvas');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type    = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x010108);

  const scene = new THREE.Scene();
  // Exponential fog makes the level feel large and atmospheric
  scene.fog = new THREE.FogExp2(0x010108, 0.022);

  const camera = new THREE.PerspectiveCamera(
    75,                                    // field of view (degrees)
    window.innerWidth / window.innerHeight, // aspect ratio
    0.1,                                   // near clip
    200                                    // far clip
  );

  // Keep renderer and camera in sync with window size
  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
  });

  // ===========================================================
  // Game states
  // ===========================================================
  const STATE = { MENU: 'MENU', PLAYING: 'PLAYING', GAMEOVER: 'GAMEOVER', VICTORY: 'VICTORY' };
  let gameState = STATE.MENU;

  // ===========================================================
  // Input state
  // Raw key/mouse state that subsystems read each frame.
  // mouseX/mouseY accumulate between frames and are reset by
  // PlayerController after it has applied them.
  // ===========================================================
  const input = {
    forward:   false,
    back:      false,
    left:      false,
    right:     false,
    sprint:    false,
    jump:      false,
    reload:    false,
    mouseDown: false,
    mouseX:    0,
    mouseY:    0,
  };

  document.addEventListener('keydown', e => {
    switch (e.code) {
      case 'KeyW': case 'ArrowUp':         input.forward = true;  break;
      case 'KeyS': case 'ArrowDown':       input.back    = true;  break;
      case 'KeyA': case 'ArrowLeft':       input.left    = true;  break;
      case 'KeyD': case 'ArrowRight':      input.right   = true;  break;
      case 'ShiftLeft': case 'ShiftRight': input.sprint  = true;  break;
      case 'Space':                        input.jump    = true;  e.preventDefault(); break;
      case 'KeyR':                         input.reload  = true;  break;
    }
  });

  document.addEventListener('keyup', e => {
    switch (e.code) {
      case 'KeyW': case 'ArrowUp':         input.forward = false; break;
      case 'KeyS': case 'ArrowDown':       input.back    = false; break;
      case 'KeyA': case 'ArrowLeft':       input.left    = false; break;
      case 'KeyD': case 'ArrowRight':      input.right   = false; break;
      case 'ShiftLeft': case 'ShiftRight': input.sprint  = false; break;
      case 'Space':                        input.jump    = false; break;
      case 'KeyR':                         input.reload  = false; break;
    }
  });

  // Mouse buttons
  document.addEventListener('mousedown', e => {
    if (e.button === 0) input.mouseDown = true;
  });
  document.addEventListener('mouseup', e => {
    if (e.button === 0) input.mouseDown = false;
  });

  // Mouse movement — only accumulate when pointer is locked
  document.addEventListener('mousemove', e => {
    if (!isPointerLocked()) return;
    input.mouseX += e.movementX;
    input.mouseY += e.movementY;
  });

  // ===========================================================
  // Pointer Lock — captures the mouse for mouse-look
  // ===========================================================
  function isPointerLocked() {
    return document.pointerLockElement === canvas;
  }

  function requestLock() {
    canvas.requestPointerLock();
  }

  // Listen for lock/unlock events to update the pause overlay
  document.addEventListener('pointerlockchange', () => {
    if (gameState === STATE.PLAYING) {
      ui.setPaused(!isPointerLocked());
    }
  });

  // Click on canvas during gameplay to re-acquire lock (after ESC)
  canvas.addEventListener('click', () => {
    if (gameState === STATE.PLAYING && !isPointerLocked()) {
      requestLock();
    }
  });

  // ===========================================================
  // Build world
  // ===========================================================
  const level   = new Level(scene);
  const player  = new PlayerController(scene, camera);
  const weapon  = new Weapon(scene, camera);
  const ui      = new UIManager();

  // Spawn all enemies from level-defined positions and waypoints
  const enemies = level.getSpawnData().map(d => new Enemy(scene, d.pos, d.waypoints));

  // ===========================================================
  // Start button
  // ===========================================================
  document.getElementById('start-btn').addEventListener('click', () => {
    document.getElementById('start-screen').style.display = 'none';
    ui.showHUD();
    gameState = STATE.PLAYING;
    requestLock();
  });

  // ===========================================================
  // Main game loop
  // ===========================================================
  const clock = new THREE.Clock();

  function loop() {
    requestAnimationFrame(loop);

    // Cap delta to 50 ms to prevent physics tunnelling if the tab
    // is in the background or the frame rate dips suddenly.
    let delta = Math.min(clock.getDelta(), 0.05);

    if (gameState === STATE.PLAYING && isPointerLocked()) {
      // --- Update all subsystems ---
      player.update(delta, input, level.collidables);
      weapon.update(delta, input, enemies, level.meshes);

      for (const enemy of enemies) {
        enemy.update(delta, player, level.meshes);
      }

      ui.update(player, weapon, enemies);

      // --- Check win / lose conditions ---
      if (player.isDead() && gameState === STATE.PLAYING) {
        gameState = STATE.GAMEOVER;
        ui.showGameOver();
        document.exitPointerLock();
      }

      const aliveCount = enemies.filter(e => e.alive).length;
      if (aliveCount === 0 && gameState === STATE.PLAYING) {
        gameState = STATE.VICTORY;
        ui.showVictory();
        document.exitPointerLock();
      }
    }

    // Always render (keeps the scene visible when paused / on menus)
    renderer.render(scene, camera);
  }

  loop();

})(); // end IIFE
