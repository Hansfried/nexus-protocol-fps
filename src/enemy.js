// =============================================================
// enemy.js — Drone enemy with a 4-state AI
//
// State machine:
//   PATROL  → move between two waypoints
//           → transition to CHASE when player enters detection radius
//             AND enemy has line-of-sight to the player
//
//   CHASE   → move directly toward the player at chase speed
//           → transition to ATTACK when close enough
//           → return to PATROL if player gets very far away
//
//   ATTACK  → stop moving, face player, deal damage on a cooldown
//           → transition back to CHASE if player moves away
//
//   DEAD    → play a fall-over animation, then remove from scene
//
// Each enemy also becomes ALERT (skips to CHASE) if shot while patrolling.
// =============================================================

const ESTATE = { PATROL: 0, CHASE: 1, ATTACK: 2, DEAD: 3 };

class Enemy {
  constructor(scene, spawnPos, waypoints) {
    this.scene     = scene;
    this.alive     = true;
    this.state     = ESTATE.PATROL;

    // ---- Combat stats ----
    this.hp              = 60;
    this.maxHp           = 60;
    this.PATROL_SPEED    = 1.8;
    this.CHASE_SPEED     = 4.0;
    this.DETECT_RADIUS   = 14;
    this.ATTACK_RANGE    = 2.6;
    this.ATTACK_DAMAGE   = 12;
    this.ATTACK_COOLDOWN = 1.5; // seconds between each strike

    // ---- Patrol ----
    this.waypoints     = waypoints;
    this.wpIndex       = 0;
    this.wpPause       = 0; // pause at each waypoint before moving to next

    // ---- Timers ----
    this.attackTimer = this.ATTACK_COOLDOWN; // ready to attack right away
    this.deathTimer  = 0;

    // ---- Line-of-sight raycaster ----
    this.losRay      = new THREE.Raycaster();
    this.losRay.near = 0.5;

    // Reuse vectors to avoid per-frame allocations
    this._toTarget = new THREE.Vector3();
    this._origin   = new THREE.Vector3();

    // ---- Build the visual group ----
    this.group = new THREE.Group();
    this.group.position.copy(spawnPos);
    this.group.position.y = 0; // always on the floor
    this.scene.add(this.group);

    this.hitboxMeshes = []; // meshes that the player's raycast can hit
    this._buildMesh();
  }

  // ----------------------------------------------------------
  // Build enemy visual (simple geometric drone)
  // ----------------------------------------------------------
  _buildMesh() {
    // Body torso
    const bodyMat = new THREE.MeshLambertMaterial({ color: 0xbb1e00 });
    this.bodyMesh  = new THREE.Mesh(new THREE.BoxGeometry(0.65, 1.4, 0.45), bodyMat);
    this.bodyMesh.position.y = 0.7;
    this.bodyMesh.castShadow = true;
    this.group.add(this.bodyMesh);
    this.hitboxMeshes.push(this.bodyMesh);

    // Head
    const headMat = new THREE.MeshLambertMaterial({ color: 0x991400 });
    this.headMesh  = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), headMat);
    this.headMesh.position.y = 1.6;
    this.group.add(this.headMesh);
    this.hitboxMeshes.push(this.headMesh);

    // Sensor eye (cyan glow)
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x00ffff });
    const eye    = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), eyeMat);
    eye.position.set(0, 1.6, 0.22);
    this.group.add(eye);

    // Eye point light (illuminates nearby surfaces)
    this.eyeLight = new THREE.PointLight(0x00ffff, 0.9, 3.5);
    this.eyeLight.position.copy(eye.position);
    this.group.add(this.eyeLight);

    // Shoulder "wings" (decorative)
    const wingMat = new THREE.MeshLambertMaterial({ color: 0x881000 });
    for (const sx of [-0.5, 0.5]) {
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.4), wingMat);
      wing.position.set(sx * 0.55, 1.1, 0);
      this.group.add(wing);
    }

    // ---- Health bar (Canvas-based Sprite — always faces camera) ----
    this._hpCanvas  = document.createElement('canvas');
    this._hpCanvas.width  = 128;
    this._hpCanvas.height = 20;
    this._hpTexture = new THREE.CanvasTexture(this._hpCanvas);

    const spriteMat = new THREE.SpriteMaterial({
      map:      this._hpTexture,
      depthTest: false,
    });
    this.hpSprite = new THREE.Sprite(spriteMat);
    this.hpSprite.scale.set(1.5, 0.19, 1);
    this.hpSprite.position.y = 2.35;
    this.group.add(this.hpSprite);
    this._redrawHpBar();
  }

  // Redraws the canvas texture used for the health bar sprite
  _redrawHpBar() {
    const ctx = this._hpCanvas.getContext('2d');
    const W = this._hpCanvas.width, H = this._hpCanvas.height;

    ctx.clearRect(0, 0, W, H);

    // Dark background
    ctx.fillStyle = '#220000';
    ctx.fillRect(0, 0, W, H);

    // Coloured fill — green → orange → red as HP drops
    const pct  = Math.max(0, this.hp / this.maxHp);
    const fill = pct > 0.55 ? '#00ee44' : pct > 0.28 ? '#ffaa00' : '#ff2200';
    ctx.fillStyle = fill;
    ctx.fillRect(0, 0, Math.round(W * pct), H);

    this._hpTexture.needsUpdate = true;
  }

  // ----------------------------------------------------------
  // update — called every frame by main.js
  // ----------------------------------------------------------
  update(delta, player, levelMeshes) {
    if (!this.alive) return;

    // ---- Death animation ----
    if (this.state === ESTATE.DEAD) {
      this.deathTimer -= delta;
      const t = 1 - Math.max(0, this.deathTimer / 0.65);
      this.group.rotation.z = t * (Math.PI / 2);   // fall sideways
      this.group.position.y = -t * 0.4;             // sink slightly
      if (this.deathTimer <= 0) {
        this.scene.remove(this.group);
        this.alive = false;
      }
      return;
    }

    const playerPos = player.getPosition();
    const dist      = this.group.position.distanceTo(playerPos);

    // ---- State machine ----
    switch (this.state) {

      case ESTATE.PATROL:
        this._patrol(delta);
        // Detect player if within radius AND line-of-sight is clear
        if (dist < this.DETECT_RADIUS && this._hasLoS(playerPos, levelMeshes)) {
          this.state = ESTATE.CHASE;
        }
        break;

      case ESTATE.CHASE:
        this._moveToward(playerPos, this.CHASE_SPEED, delta);
        if (dist < this.ATTACK_RANGE) {
          this.state       = ESTATE.ATTACK;
          this.attackTimer = 0; // attack immediately
        } else if (dist > this.DETECT_RADIUS * 1.7) {
          this.state = ESTATE.PATROL;
        }
        break;

      case ESTATE.ATTACK:
        this._faceTarget(playerPos);
        this.attackTimer -= delta;
        if (this.attackTimer <= 0) {
          player.takeDamage(this.ATTACK_DAMAGE);
          this.attackTimer = this.ATTACK_COOLDOWN;
        }
        if (dist > this.ATTACK_RANGE * 1.4) {
          this.state = ESTATE.CHASE;
        }
        break;
    }
  }

  // ----------------------------------------------------------
  // Patrol: move toward current waypoint, cycle on arrival
  // ----------------------------------------------------------
  _patrol(delta) {
    if (this.wpPause > 0) {
      this.wpPause -= delta;
      return;
    }
    const arrived = this._moveToward(this.waypoints[this.wpIndex], this.PATROL_SPEED, delta);
    if (arrived) {
      this.wpPause = 0.9;
      this.wpIndex = (this.wpIndex + 1) % this.waypoints.length;
    }
  }

  // ----------------------------------------------------------
  // Move toward a target position; return true when arrived
  // ----------------------------------------------------------
  _moveToward(target, speed, delta) {
    const dx   = target.x - this.group.position.x;
    const dz   = target.z - this.group.position.z;
    const dist = Math.sqrt(dx * dx + dz * dz);
    if (dist < 0.18) return true;

    const step = Math.min(speed * delta, dist);
    this.group.position.x += (dx / dist) * step;
    this.group.position.z += (dz / dist) * step;
    this.group.position.y = 0; // enemies always stay on the floor

    // Face the direction of movement
    this.group.rotation.y = Math.atan2(dx, dz);
    return false;
  }

  _faceTarget(target) {
    const dx = target.x - this.group.position.x;
    const dz = target.z - this.group.position.z;
    this.group.rotation.y = Math.atan2(dx, dz);
  }

  // ----------------------------------------------------------
  // Line-of-sight check using a raycast from the enemy eye
  // toward the player. Returns false if a wall blocks the path.
  // ----------------------------------------------------------
  _hasLoS(playerPos, levelMeshes) {
    // Ray originates at the enemy's eye height
    this._origin.copy(this.group.position);
    this._origin.y = 1.5;

    this._toTarget.copy(playerPos).sub(this._origin);
    const distToPlayer = this._toTarget.length();
    this._toTarget.divideScalar(distToPlayer); // normalize in-place

    this.losRay.set(this._origin, this._toTarget);
    this.losRay.far = distToPlayer + 1;

    const hits = this.losRay.intersectObjects(levelMeshes, false);
    // A hit that's closer than the player means a wall is blocking
    for (const h of hits) {
      if (h.distance < distToPlayer - 0.3) return false;
    }
    return true;
  }

  // ----------------------------------------------------------
  // takeDamage — called by Weapon when a bullet connects
  // ----------------------------------------------------------
  takeDamage(amount) {
    if (!this.alive || this.state === ESTATE.DEAD) return;
    this.hp -= amount;
    this._redrawHpBar();

    // Alert the enemy — interrupt patrolling and give chase
    if (this.state === ESTATE.PATROL) {
      this.state = ESTATE.CHASE;
    }

    if (this.hp <= 0) this._die();
  }

  _die() {
    this.state       = ESTATE.DEAD;
    this.deathTimer  = 0.65;
    this.eyeLight.intensity = 0;
    this.hpSprite.visible   = false;
    // Darken the body to signal death
    this.bodyMesh.material.color.set(0x3a0a00);
    this.headMesh.material.color.set(0x2a0800);
  }
}
