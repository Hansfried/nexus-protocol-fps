// =============================================================
// weapon.js — Automatic rifle
//
// Systems:
//   • Auto-fire on held LMB with fire rate limiting
//   • Raycast-based hit detection (enemies first, then walls)
//   • Muzzle flash (point light + visible quad)
//   • Weapon recoil (position spring)
//   • Ammo counter + reload system (R key or auto on empty)
//   • Impact spark effects (pooled, fade out)
// =============================================================

class Weapon {
  constructor(scene, camera) {
    this.scene  = scene;
    this.camera = camera;

    // ---- Rifle stats ----
    this.DAMAGE        = 25;
    this.MAG_SIZE      = 30;
    this.RESERVE_AMMO  = 90;
    this.FIRE_INTERVAL = 60 / 600; // 600 rounds/min → ~0.1 s between shots
    this.RELOAD_TIME   = 1.8;      // seconds

    // ---- State ----
    this.currentAmmo  = this.MAG_SIZE;
    this.reserveAmmo  = this.RESERVE_AMMO;
    this.fireCooldown = 0;
    this.isReloading  = false;
    this.reloadTimer  = 0;

    // ---- Recoil ----
    this.recoilZ = 0; // pushes gun backward on the Z axis, springs back

    // ---- Raycaster ----
    this.raycaster = new THREE.Raycaster();
    this.raycaster.near = 0.1;
    this.raycaster.far  = 200;

    // Temp vectors reused each shot (avoid GC)
    this._camPos = new THREE.Vector3();
    this._camDir = new THREE.Vector3();

    // ---- Build 3-D gun model ----
    this._buildGun();

    // ---- Muzzle flash ----
    this._buildFlash();

    // ---- Impact sparks ----
    this._impacts = []; // { mesh, life }
  }

  // ----------------------------------------------------------
  // Gun mesh — parented to camera so it moves with the view
  // ----------------------------------------------------------
  _buildGun() {
    this.gunGroup = new THREE.Group();
    // Offset from camera center: right, down, forward
    this.gunGroup.position.set(0.22, -0.26, -0.42);
    this.camera.add(this.gunGroup);

    const dark  = new THREE.MeshLambertMaterial({ color: 0x1e2f3e });
    const mid   = new THREE.MeshLambertMaterial({ color: 0x2d4255 });
    const light = new THREE.MeshLambertMaterial({ color: 0x3d5568 });

    // Main receiver body
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.11, 0.44), dark);
    this.gunGroup.add(body);

    // Barrel extension
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.032, 0.24), mid);
    barrel.position.set(0, 0.022, -0.34);
    this.gunGroup.add(barrel);

    // Top rail (aiming aid / sight)
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.028, 0.26), light);
    rail.position.set(0, 0.072, -0.06);
    this.gunGroup.add(rail);

    // Sight dot (emissive)
    const sightDot = new THREE.Mesh(
      new THREE.BoxGeometry(0.012, 0.012, 0.012),
      new THREE.MeshBasicMaterial({ color: 0xff4400 })
    );
    sightDot.position.set(0, 0.094, -0.12);
    this.gunGroup.add(sightDot);

    // Stock
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.085, 0.14), dark);
    stock.position.set(0, -0.018, 0.22);
    this.gunGroup.add(stock);

    // Under-barrel grip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.1, 0.05), dark);
    grip.position.set(0, -0.1, -0.1);
    this.gunGroup.add(grip);
  }

  // ----------------------------------------------------------
  // Muzzle flash — PointLight + flat quad parented to camera
  // ----------------------------------------------------------
  _buildFlash() {
    // Light illuminates the scene briefly
    this.flashLight = new THREE.PointLight(0xff8800, 0, 7);
    this.flashLight.position.set(0.22, -0.26, -0.82);
    this.camera.add(this.flashLight);

    // Visible quad at the barrel tip
    this.flashMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.2),
      new THREE.MeshBasicMaterial({
        color: 0xffcc33,
        transparent: true,
        opacity: 0.9,
        depthTest: false,
        depthWrite: false,
      })
    );
    // Position relative to gunGroup's parent (camera)
    this.flashMesh.position.set(0, 0.022, -0.57); // local to gunGroup
    this.flashMesh.visible = false;
    this.gunGroup.add(this.flashMesh);
  }

  // ----------------------------------------------------------
  // update — called every frame by main.js
  // enemies    : Enemy array (to check for hits)
  // levelMeshes: Three.js meshes for wall impacts
  // ----------------------------------------------------------
  update(delta, input, enemies, levelMeshes) {
    // Tick down fire cooldown
    if (this.fireCooldown > 0) this.fireCooldown -= delta;

    // Tick down reload
    if (this.isReloading) {
      this.reloadTimer -= delta;
      if (this.reloadTimer <= 0) this._finishReload();
    }

    // Auto-fire while LMB held
    if (input.mouseDown && !this.isReloading) {
      if (this.currentAmmo > 0 && this.fireCooldown <= 0) {
        this._fire(enemies, levelMeshes);
      } else if (this.currentAmmo === 0) {
        this._startReload();
      }
    }

    // Manual reload (R key)
    if (input.reload
        && !this.isReloading
        && this.currentAmmo < this.MAG_SIZE
        && this.reserveAmmo > 0) {
      this._startReload();
    }

    // Spring recoil back toward rest position
    this.recoilZ *= 0.80;
    this.gunGroup.position.z = -0.42 + this.recoilZ;

    // Fade out and remove spent impact sparks
    for (let i = this._impacts.length - 1; i >= 0; i--) {
      const imp = this._impacts[i];
      imp.life -= delta;
      imp.mesh.material.opacity = Math.max(0, imp.life / 0.35);
      if (imp.life <= 0) {
        this.scene.remove(imp.mesh);
        this._impacts.splice(i, 1);
      }
    }
  }

  // ----------------------------------------------------------
  // Fire one round
  // ----------------------------------------------------------
  _fire(enemies, levelMeshes) {
    this.currentAmmo--;
    this.fireCooldown = this.FIRE_INTERVAL;
    this.recoilZ      = Math.min(this.recoilZ + 0.07, 0.24); // push back

    // --- Muzzle flash ---
    this.flashMesh.visible     = true;
    this.flashMesh.rotation.z  = Math.random() * Math.PI; // random spin each shot
    this.flashLight.intensity  = 4.5;
    setTimeout(() => {
      this.flashMesh.visible    = false;
      this.flashLight.intensity = 0;
    }, 55);

    // --- Build ray from camera center into the world ---
    // getWorldPosition/Direction force the matrix to update,
    // so the ray is accurate even before the next render().
    this.camera.getWorldPosition(this._camPos);
    this.camera.getWorldDirection(this._camDir);
    this.raycaster.set(this._camPos, this._camDir);

    // --- Test enemies first (priority) ---
    const hitboxes    = [];
    const meshToEnemy = new Map();
    for (const e of enemies) {
      if (!e.alive) continue;
      for (const m of e.hitboxMeshes) {
        hitboxes.push(m);
        meshToEnemy.set(m, e);
      }
    }

    const enemyHits = this.raycaster.intersectObjects(hitboxes, false);
    if (enemyHits.length > 0) {
      const enemy = meshToEnemy.get(enemyHits[0].object);
      if (enemy) {
        enemy.takeDamage(this.DAMAGE);
        this._spawnImpact(enemyHits[0].point, 0xff3300); // red spark on enemy hit
        return; // bullet consumed — don't check walls
      }
    }

    // --- Test level geometry ---
    if (levelMeshes && levelMeshes.length > 0) {
      const wallHits = this.raycaster.intersectObjects(levelMeshes, false);
      if (wallHits.length > 0) {
        this._spawnImpact(wallHits[0].point, 0xffcc00); // yellow spark on wall
      }
    }
  }

  // ----------------------------------------------------------
  // Reload helpers
  // ----------------------------------------------------------
  _startReload() {
    if (this.isReloading || this.reserveAmmo <= 0) return;
    this.isReloading = true;
    this.reloadTimer = this.RELOAD_TIME;
  }

  _finishReload() {
    const needed       = this.MAG_SIZE - this.currentAmmo;
    const take         = Math.min(needed, this.reserveAmmo);
    this.currentAmmo  += take;
    this.reserveAmmo  -= take;
    this.isReloading   = false;
  }

  // ----------------------------------------------------------
  // Impact spark — a tiny glowing sphere that fades out
  // ----------------------------------------------------------
  _spawnImpact(point, color) {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.07, 4, 4),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false })
    );
    mesh.position.copy(point);
    this.scene.add(mesh);
    this._impacts.push({ mesh, life: 0.35 });
  }
}
