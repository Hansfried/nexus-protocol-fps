// =============================================================
// player.js — First-person player controller
//
// Architecture: The player is modelled as two objects:
//   • body  — an Object3D that holds the camera and handles yaw
//             (horizontal rotation). All movement is applied here.
//   • camera — the Three.js PerspectiveCamera, handles pitch
//              (vertical look). Added as a child of body.
//
// This split lets us rotate left/right (yaw) the whole player
// while only tilting the camera up/down (pitch), which is how
// real first-person games work.
// =============================================================

class PlayerController {
  constructor(scene, camera) {
    this.scene  = scene;
    this.camera = camera;

    // ---- Player body ----
    this.body = new THREE.Object3D();
    this.body.position.set(0, 1.7, 5); // spawn point (eye height 1.7)
    scene.add(this.body);

    // Attach camera to body (camera local position = 0,0,0)
    camera.position.set(0, 0, 0);
    this.body.add(camera);

    // ---- Look angles ----
    this.yaw   = 0; // body Y rotation (horizontal)
    this.pitch = 0; // camera X rotation (vertical)
    this.SENSITIVITY = 0.0018;

    // ---- Movement constants ----
    this.WALK_SPEED  = 5.0;
    this.SPRINT_SPEED = 9.0;
    this.JUMP_FORCE  = 6.0;
    this.GRAVITY     = 20.0;
    this.FLOOR_Y     = 1.7; // minimum body Y (keeps player above floor)
    this.RADIUS      = 0.45; // collision circle radius

    // ---- Movement state ----
    this.velocityY = 0;
    this.grounded  = true;

    // ---- Head bob ----
    this.bobTimer  = 0;
    this.bobSmooth = 0;

    // ---- Health ----
    this.hp    = 100;
    this.maxHp = 100;
    this.dead  = false;

    // Reusable Euler to avoid per-frame allocations
    this._euler = new THREE.Euler(0, 0, 0, 'YXZ');
    // Reusable movement direction vector
    this._dir = new THREE.Vector3();
  }

  // Called every frame by main.js
  // delta      : time since last frame (seconds)
  // input      : keyboard/mouse state object from main.js
  // collidables: array of {min,max} AABBs from Level
  update(delta, input, collidables) {
    if (this.dead) return;

    // ---- 1. Mouse look ----
    this.yaw   -= input.mouseX * this.SENSITIVITY;
    this.pitch -= input.mouseY * this.SENSITIVITY;

    // Clamp pitch so player can't look fully up/down (avoids gimbal issues)
    this.pitch = Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.46, this.pitch));

    this.body.rotation.y   = this.yaw;
    this.camera.rotation.x = this.pitch;

    // Consume mouse deltas — they accumulate via mousemove events
    input.mouseX = 0;
    input.mouseY = 0;

    // ---- 2. Horizontal movement ----
    const speed = input.sprint ? this.SPRINT_SPEED : this.WALK_SPEED;

    this._dir.set(0, 0, 0);
    if (input.forward) this._dir.z -= 1;
    if (input.back)    this._dir.z += 1;
    if (input.left)    this._dir.x -= 1;
    if (input.right)   this._dir.x += 1;

    const isMoving = this._dir.lengthSq() > 0;

    if (isMoving) {
      this._dir.normalize();
      // Rotate movement direction by current yaw so forward = where camera faces
      this._euler.set(0, this.yaw, 0);
      this._dir.applyEuler(this._euler);
    }

    const dx = this._dir.x * speed * delta;
    const dz = this._dir.z * speed * delta;

    // Slide collision: try X and Z axes independently.
    // If moving in X causes overlap → stay in X, try Z only.
    // This gives a "sliding along wall" feel.
    const nx = this.body.position.x + dx;
    const nz = this.body.position.z + dz;

    if (!this._overlaps(nx, this.body.position.y, this.body.position.z, collidables)) {
      this.body.position.x = nx;
    }
    if (!this._overlaps(this.body.position.x, this.body.position.y, nz, collidables)) {
      this.body.position.z = nz;
    }

    // ---- 3. Jump & gravity ----
    if (input.jump && this.grounded) {
      this.velocityY = this.JUMP_FORCE;
      this.grounded  = false;
    }

    this.velocityY        -= this.GRAVITY * delta;
    this.body.position.y  += this.velocityY * delta;

    // Floor
    if (this.body.position.y <= this.FLOOR_Y) {
      this.body.position.y = this.FLOOR_Y;
      this.velocityY       = 0;
      this.grounded        = true;
    }
    // Ceiling bump
    if (this.body.position.y > 4.6) {
      this.body.position.y = 4.6;
      this.velocityY = Math.min(0, this.velocityY);
    }

    // ---- 4. Head bob ----
    // Smooth the bob amount so it fades in/out when movement starts/stops
    const targetBob = (isMoving && this.grounded) ? 0.042 : 0;
    this.bobSmooth += (targetBob - this.bobSmooth) * Math.min(1, 10 * delta);

    if (this.bobSmooth > 0.001) {
      this.bobTimer += delta * (input.sprint ? 14 : 10);
    }

    // Apply to camera local Y (the gun mesh bobs with it automatically)
    this.camera.position.y = Math.sin(this.bobTimer) * this.bobSmooth;
  }

  // ----------------------------------------------------------
  // AABB circle-in-XZ overlap test.
  // Models the player as an upright cylinder (circle in XZ).
  // Returns true if position (x, y, z) overlaps any box.
  // ----------------------------------------------------------
  _overlaps(x, y, z, boxes) {
    const bottom = y - this.FLOOR_Y; // approximate player feet Y
    const top    = bottom + 1.8;     // player height

    for (const b of boxes) {
      // Quick Y rejection
      if (bottom >= b.max.y || top <= b.min.y) continue;

      // Closest point on AABB to player center in XZ
      const nx  = Math.max(b.min.x, Math.min(x, b.max.x));
      const nz  = Math.max(b.min.z, Math.min(z, b.max.z));
      const dx  = x - nx;
      const dz  = z - nz;

      if (dx * dx + dz * dz < this.RADIUS * this.RADIUS) return true;
    }
    return false;
  }

  // Called by enemies when they hit the player
  takeDamage(amount) {
    if (this.dead) return;
    this.hp = Math.max(0, this.hp - amount);
    if (this.hp <= 0) this.dead = true;

    // Red vignette flash
    const flash = document.getElementById('hit-flash');
    if (flash) {
      flash.classList.add('flash');
      setTimeout(() => flash.classList.remove('flash'), 130);
    }
  }

  isDead()      { return this.dead; }
  getPosition() { return this.body.position; }
}
