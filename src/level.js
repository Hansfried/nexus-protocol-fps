// =============================================================
// level.js — Builds the sci-fi arena geometry and provides:
//   • collidables  : AABB boxes used by player collision
//   • meshes       : Three.js meshes used for bullet raycasting
//                    and enemy line-of-sight checks
//   • getSpawnData : enemy start positions + patrol waypoints
// =============================================================

class Level {
  constructor(scene) {
    this.scene       = scene;
    this.collidables = []; // { min: Vector3, max: Vector3 }
    this.meshes      = []; // Three.js Mesh objects (walls, boxes)

    this._build();
  }

  // ----------------------------------------------------------
  // Internal helpers
  // ----------------------------------------------------------

  _mat(color) {
    return new THREE.MeshLambertMaterial({ color });
  }

  // Create a solid box, register it for collision and raycasting.
  _box(w, h, d, x, y, z, color = 0x0d1a2e) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this._mat(color));
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    mesh.castShadow    = true;
    this.scene.add(mesh);
    this.meshes.push(mesh);

    // Axis-aligned bounding box for AABB collision
    this.collidables.push({
      min: new THREE.Vector3(x - w / 2, y - h / 2, z - d / 2),
      max: new THREE.Vector3(x + w / 2, y + h / 2, z + d / 2),
    });

    return mesh;
  }

  // Decorative strip — visible but NOT added to collidables or meshes.
  _trim(w, h, d, x, y, z, color = 0x00ffff) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65 })
    );
    mesh.position.set(x, y, z);
    this.scene.add(mesh);
  }

  // ----------------------------------------------------------
  // Build the level
  // ----------------------------------------------------------
  _build() {
    // ---- Floor ----
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      this._mat(0x080812)
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0;
    floor.receiveShadow = true;
    this.scene.add(floor);

    // ---- Ceiling ----
    const ceil = new THREE.Mesh(
      new THREE.PlaneGeometry(50, 50),
      this._mat(0x06080f)
    );
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 5;
    this.scene.add(ceil);

    // ---- Outer walls (thick so player can't tunnel through) ----
    this._box(50, 5,  1,   0, 2.5, -25); // North
    this._box(50, 5,  1,   0, 2.5,  25); // South
    this._box( 1, 5, 50, -25, 2.5,   0); // West
    this._box( 1, 5, 50,  25, 2.5,   0); // East

    // ---- Glowing trim strips along floor/ceiling edges ----
    const T = 0.06;
    this._trim(50, T, T,    0, 0.3, -24.4); // North floor
    this._trim(50, T, T,    0, 4.7, -24.4); // North ceiling
    this._trim(50, T, T,    0, 0.3,  24.4); // South floor
    this._trim(50, T, T,    0, 4.7,  24.4); // South ceiling
    this._trim( T, T, 50, -24.4, 0.3, 0);   // West floor
    this._trim( T, T, 50, -24.4, 4.7, 0);   // West ceiling
    this._trim( T, T, 50,  24.4, 0.3, 0);   // East floor
    this._trim( T, T, 50,  24.4, 4.7, 0);   // East ceiling

    // ---- Interior cover — gives players and enemies spots to fight around ----
    this._box(3,   1.5, 1,   -8, 0.75,  -8, 0x111e2e); // NW cover
    this._box(1,   1.5, 3,    8, 0.75,  -8, 0x111e2e); // NE cover
    this._box(3,   1.5, 1,   -8, 0.75,   8, 0x111e2e); // SW cover
    this._box(1,   1.5, 3,    8, 0.75,   8, 0x111e2e); // SE cover
    this._box(4,   2.0, 1,    0,  1.0, -14, 0x111e2e); // Far-north barrier
    this._box(4,   2.0, 1,    0,  1.0,  14, 0x111e2e); // Far-south barrier

    // Central pillar
    this._box(1.5, 5.0, 1.5,  0, 2.5,   0, 0x0a1525);

    // Side alcove dividers
    this._box(1, 2.5, 5, -15, 1.25,  0, 0x111e2e);
    this._box(1, 2.5, 5,  15, 1.25,  0, 0x111e2e);

    // ---- Lighting ----
    // Low ambient to keep the sci-fi dark feel
    this.scene.add(new THREE.AmbientLight(0x112244, 0.5));

    // Ceiling light panels with point lights
    const lightRows = [0, -12, 12, -21, 21];
    for (const lz of lightRows) {
      // Glowing panel texture on ceiling
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(0.9, 3.5),
        new THREE.MeshBasicMaterial({ color: 0x99ccff })
      );
      panel.rotation.x = Math.PI / 2;
      panel.position.set(0, 4.97, lz);
      this.scene.add(panel);

      // Actual light source below panel
      const pl = new THREE.PointLight(0x4488ff, 1.4, 24, 1.4);
      pl.position.set(0, 4.6, lz);
      this.scene.add(pl);
    }

    // Orange accent lights — create a warm danger glow at the corners
    for (const [cx, cz] of [[-20, -20], [20, -20], [-20, 20], [20, 20]]) {
      const al = new THREE.PointLight(0xff3300, 0.6, 14, 2);
      al.position.set(cx, 0.5, cz);
      this.scene.add(al);
    }
  }

  // ----------------------------------------------------------
  // Enemy spawn + patrol data
  // Each entry: { pos: Vector3, waypoints: [Vector3, Vector3] }
  // ----------------------------------------------------------
  getSpawnData() {
    return [
      {
        pos:       new THREE.Vector3(-10, 0, -10),
        waypoints: [new THREE.Vector3(-14, 0, -10), new THREE.Vector3(-6, 0, -10)],
      },
      {
        pos:       new THREE.Vector3(10, 0, -10),
        waypoints: [new THREE.Vector3(6, 0, -10), new THREE.Vector3(14, 0, -10)],
      },
      {
        pos:       new THREE.Vector3(-10, 0, 10),
        waypoints: [new THREE.Vector3(-14, 0, 10), new THREE.Vector3(-6, 0, 10)],
      },
      {
        pos:       new THREE.Vector3(10, 0, 10),
        waypoints: [new THREE.Vector3(6, 0, 10), new THREE.Vector3(14, 0, 10)],
      },
      {
        pos:       new THREE.Vector3(0, 0, -19),
        waypoints: [new THREE.Vector3(-6, 0, -19), new THREE.Vector3(6, 0, -19)],
      },
      {
        pos:       new THREE.Vector3(0, 0, 19),
        waypoints: [new THREE.Vector3(-6, 0, 19), new THREE.Vector3(6, 0, 19)],
      },
    ];
  }
}
