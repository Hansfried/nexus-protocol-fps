// =============================================================
// ui.js — HUD and screen manager
//
// Holds DOM element references and exposes simple methods that
// main.js calls every frame (update) or on state changes.
// Keeping DOM manipulation here prevents it from leaking into
// the game logic files.
// =============================================================

class UIManager {
  constructor() {
    this.hud         = document.getElementById('hud');
    this.healthBar   = document.getElementById('health-bar');
    this.healthVal   = document.getElementById('health-value');
    this.ammoDisplay = document.getElementById('ammo-display');
    this.reloadText  = document.getElementById('reload-text');
    this.enemyCount  = document.getElementById('enemy-count');
    this.pauseText   = document.getElementById('pause-text');
    this.gameOverEl  = document.getElementById('game-over-screen');
    this.victoryEl   = document.getElementById('victory-screen');
  }

  // Call once when the game starts (start screen dismissed)
  showHUD() {
    this.hud.classList.remove('hidden');
  }

  // Show the game-over overlay (called once on player death)
  showGameOver() {
    this.gameOverEl.classList.remove('hidden');
  }

  // Show the victory overlay (called once when all enemies are dead)
  showVictory() {
    this.victoryEl.classList.remove('hidden');
  }

  // Show/hide the "click to resume" text based on pointer-lock state
  setPaused(paused) {
    if (paused) {
      this.pauseText.classList.remove('hidden');
    } else {
      this.pauseText.classList.add('hidden');
    }
  }

  // ----------------------------------------------------------
  // update — call every frame during PLAYING state
  // ----------------------------------------------------------
  update(player, weapon, enemies) {
    // ---- Health bar ----
    const hpPct = Math.max(0, player.hp / player.maxHp) * 100;
    this.healthBar.style.width = hpPct + '%';
    this.healthVal.textContent = Math.ceil(player.hp);

    if (hpPct < 30) {
      this.healthBar.classList.add('danger');
    } else {
      this.healthBar.classList.remove('danger');
    }

    // ---- Ammo display ----
    this.ammoDisplay.textContent = weapon.currentAmmo + ' / ' + weapon.reserveAmmo;

    // ---- Reload indicator ----
    if (weapon.isReloading) {
      this.reloadText.classList.add('visible');
    } else {
      this.reloadText.classList.remove('visible');
    }

    // ---- Objective counter ----
    const aliveCount = enemies.filter(e => e.alive).length;
    this.enemyCount.textContent = aliveCount;
  }
}
