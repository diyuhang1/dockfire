import type { Input } from './input';
import type { GameMode } from './types';

const JOYSTICK_DEADZONE = 0.14;
const JOYSTICK_TRAVEL_RATIO = 0.3;
const TOUCH_LOOK_SCALE = 1.8;
const MIN_JUMP_HOLD_MS = 60;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required touch control #${id}`);
  return element as T;
}

export class TouchControls {
  private readonly root = byId<HTMLDivElement>('touch-controls');
  private readonly lookZone = byId<HTMLDivElement>('touch-look-zone');
  private readonly joystick = byId<HTMLDivElement>('touch-joystick');
  private readonly knob = byId<HTMLDivElement>('touch-joystick-knob');
  private readonly fireButton = byId<HTMLButtonElement>('touch-fire');
  private readonly reloadButton = byId<HTMLButtonElement>('touch-reload');
  private readonly swapButton = byId<HTMLButtonElement>('touch-swap');
  private readonly jumpButton = byId<HTMLButtonElement>('touch-jump');
  private readonly crouchButton = byId<HTMLButtonElement>('touch-crouch');
  private readonly interactButton = byId<HTMLButtonElement>('touch-interact');
  private readonly buyButton = byId<HTMLButtonElement>('touch-buy');

  private active = false;
  private mode: GameMode = 'bomb';
  private joystickPointerId: number | null = null;
  private lookPointerId: number | null = null;
  private firePointerId: number | null = null;
  private jumpPointerId: number | null = null;
  private interactPointerId: number | null = null;
  private lookLastX = 0;
  private lookLastY = 0;
  private jumpPressedAt = 0;
  private jumpReleaseTimer = 0;
  private crouchToggled = false;
  private interactLabel = 'USE';
  private interactSignature = '';
  private buyVisible = false;

  constructor(private readonly input: Input) {
    this.joystick.addEventListener('pointerdown', this.handleJoystickDown);
    this.joystick.addEventListener('pointermove', this.handleJoystickMove);
    this.joystick.addEventListener('pointerup', this.handleJoystickUp);
    this.joystick.addEventListener('pointercancel', this.handleJoystickUp);
    this.joystick.addEventListener('lostpointercapture', this.handleJoystickUp);

    this.lookZone.addEventListener('pointerdown', this.handleLookDown);
    this.lookZone.addEventListener('pointermove', this.handleLookMove);
    this.lookZone.addEventListener('pointerup', this.handleLookUp);
    this.lookZone.addEventListener('pointercancel', this.handleLookUp);
    this.lookZone.addEventListener('lostpointercapture', this.handleLookUp);

    this.fireButton.addEventListener('pointerdown', this.handleFireDown);
    this.fireButton.addEventListener('pointerup', this.handleFireUp);
    this.fireButton.addEventListener('pointercancel', this.handleFireUp);
    this.fireButton.addEventListener('lostpointercapture', this.handleFireUp);

    this.jumpButton.addEventListener('pointerdown', this.handleJumpDown);
    this.jumpButton.addEventListener('pointerup', this.handleJumpUp);
    this.jumpButton.addEventListener('pointercancel', this.handleJumpUp);
    this.jumpButton.addEventListener('lostpointercapture', this.handleJumpUp);

    this.reloadButton.addEventListener('click', this.handleReloadClick);
    this.swapButton.addEventListener('click', this.handleSwapClick);
    this.crouchButton.addEventListener('click', this.handleCrouchClick);
    this.buyButton.addEventListener('click', this.handleBuyClick);

    this.interactButton.addEventListener('pointerdown', this.handleInteractDown);
    this.interactButton.addEventListener('pointerup', this.handleInteractUp);
    this.interactButton.addEventListener('pointercancel', this.handleInteractUp);
    this.interactButton.addEventListener('lostpointercapture', this.handleInteractUp);
    this.root.addEventListener('contextmenu', this.handleBlockedEvent);
    this.root.addEventListener('selectstart', this.handleBlockedEvent);
  }

  setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    this.input.setTouchActive(active);
    this.resetState();
    this.root.classList.toggle('active', active);
  }

  setMode(mode: GameMode): void {
    this.mode = mode;
    const bombMode = mode === 'bomb';
    this.interactButton.classList.toggle('hidden', !bombMode);
    if (!bombMode) this.setInteractState('USE', false);
    this.setBuyAvailable(false);
    this.interactSignature = '';
    this.buyVisible = false;
  }

  setInteractState(label: string, available: boolean): void {
    const enabled = available && this.mode === 'bomb';
    const signature = `${label}|${enabled}`;
    if (signature !== this.interactSignature) {
      this.interactSignature = signature;
      if (this.interactLabel !== label) {
        this.interactLabel = label;
        this.interactButton.textContent = label;
      }
      this.interactButton.disabled = !enabled;
      this.interactButton.setAttribute(
        'aria-label',
        enabled ? `Hold to ${label.toLowerCase()} bomb` : 'Bomb action unavailable',
      );
    }
    if (!enabled) {
      if (this.interactPointerId !== null) {
        this.releaseCapture(this.interactButton, this.interactPointerId);
        this.interactPointerId = null;
      }
      this.interactButton.classList.remove('active');
      if (this.input.isDown('KeyE')) this.input.setVirtualKey('KeyE', false);
    }
  }

  setBuyAvailable(available: boolean): void {
    const show = available && this.mode === 'bomb';
    if (show === this.buyVisible && this.buyButton.classList.contains('hidden') === !show) return;
    this.buyVisible = show;
    this.buyButton.disabled = !show;
    this.buyButton.classList.toggle('hidden', !show);
  }

  private resetState(): void {
    this.releaseCapture(this.joystick, this.joystickPointerId);
    this.releaseCapture(this.lookZone, this.lookPointerId);
    this.releaseCapture(this.fireButton, this.firePointerId);
    this.releaseCapture(this.jumpButton, this.jumpPointerId);
    this.releaseCapture(this.interactButton, this.interactPointerId);

    this.joystickPointerId = null;
    this.lookPointerId = null;
    this.firePointerId = null;
    this.jumpPointerId = null;
    this.interactPointerId = null;

    window.clearTimeout(this.jumpReleaseTimer);
    this.jumpReleaseTimer = 0;
    this.crouchToggled = false;

    this.knob.style.transform = '';
    this.joystick.classList.remove('active');
    this.lookZone.classList.remove('active');
    this.fireButton.classList.remove('active');
    this.jumpButton.classList.remove('active');
    this.interactButton.classList.remove('active');
    this.crouchButton.classList.remove('active');
    this.crouchButton.setAttribute('aria-pressed', 'false');

    this.input.setTouchMove(0, 0);
    this.input.setTouchFire(false);
    this.input.setVirtualKey('KeyE', false);
    this.input.setVirtualKey('Space', false);
    this.input.setVirtualKey('KeyC', false);
  }

  private releaseCapture(element: Element, pointerId: number | null): void {
    if (pointerId === null) return;
    if (element.hasPointerCapture(pointerId)) element.releasePointerCapture(pointerId);
  }

  private updateJoystick(clientX: number, clientY: number): void {
    const rect = this.joystick.getBoundingClientRect();
    const radius = Math.max(1, rect.width * JOYSTICK_TRAVEL_RATIO);
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    let dx = clientX - centerX;
    let dy = clientY - centerY;
    const distance = Math.hypot(dx, dy);

    if (distance > radius) {
      dx = (dx / distance) * radius;
      dy = (dy / distance) * radius;
    }

    const nx = dx / radius;
    const ny = dy / radius;
    const magnitude = Math.min(1, Math.hypot(nx, ny));
    const scaled =
      magnitude <= JOYSTICK_DEADZONE
        ? 0
        : (magnitude - JOYSTICK_DEADZONE) / (1 - JOYSTICK_DEADZONE);
    const directionX = magnitude > 0 ? nx / magnitude : 0;
    const directionY = magnitude > 0 ? ny / magnitude : 0;

    this.input.setTouchMove(directionX * scaled, -directionY * scaled);
    this.knob.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
  }

  private handleJoystickDown = (event: PointerEvent): void => {
    if (!this.active || this.joystickPointerId !== null) return;
    event.preventDefault();
    this.joystickPointerId = event.pointerId;
    this.joystick.setPointerCapture(event.pointerId);
    this.joystick.classList.add('active');
    this.updateJoystick(event.clientX, event.clientY);
  };

  private handleJoystickMove = (event: PointerEvent): void => {
    if (!this.active || event.pointerId !== this.joystickPointerId) return;
    event.preventDefault();
    this.updateJoystick(event.clientX, event.clientY);
  };

  private handleJoystickUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.joystickPointerId) return;
    this.joystickPointerId = null;
    this.joystick.classList.remove('active');
    this.knob.style.transform = '';
    this.input.setTouchMove(0, 0);
  };

  private handleLookDown = (event: PointerEvent): void => {
    if (!this.active || this.lookPointerId !== null) return;
    event.preventDefault();
    this.lookPointerId = event.pointerId;
    this.lookLastX = event.clientX;
    this.lookLastY = event.clientY;
    this.lookZone.setPointerCapture(event.pointerId);
    this.lookZone.classList.add('active');
  };

  private handleLookMove = (event: PointerEvent): void => {
    if (!this.active || event.pointerId !== this.lookPointerId) return;
    event.preventDefault();
    const dx = event.clientX - this.lookLastX;
    const dy = event.clientY - this.lookLastY;
    this.lookLastX = event.clientX;
    this.lookLastY = event.clientY;
    this.input.addTouchLook(dx * TOUCH_LOOK_SCALE, dy * TOUCH_LOOK_SCALE);
  };

  private handleLookUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.lookPointerId) return;
    this.lookPointerId = null;
    this.lookZone.classList.remove('active');
  };

  private handleFireDown = (event: PointerEvent): void => {
    if (!this.active || this.firePointerId !== null) return;
    event.preventDefault();
    this.firePointerId = event.pointerId;
    this.fireButton.setPointerCapture(event.pointerId);
    this.fireButton.classList.add('active');
    this.input.setTouchFire(true);
  };

  private handleFireUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.firePointerId) return;
    this.firePointerId = null;
    this.fireButton.classList.remove('active');
    this.input.setTouchFire(false);
  };

  private handleJumpDown = (event: PointerEvent): void => {
    if (!this.active || this.jumpPointerId !== null) return;
    event.preventDefault();
    this.jumpPointerId = event.pointerId;
    this.jumpButton.setPointerCapture(event.pointerId);
    this.jumpButton.classList.add('active');
    window.clearTimeout(this.jumpReleaseTimer);
    this.jumpReleaseTimer = 0;
    this.jumpPressedAt = performance.now();
    this.input.setVirtualKey('Space', true);
  };

  private handleJumpUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.jumpPointerId) return;
    this.jumpPointerId = null;
    this.jumpButton.classList.remove('active');
    const delay = Math.max(0, MIN_JUMP_HOLD_MS - (performance.now() - this.jumpPressedAt));
    if (delay === 0) {
      this.input.setVirtualKey('Space', false);
      return;
    }
    this.jumpReleaseTimer = window.setTimeout(() => {
      this.jumpReleaseTimer = 0;
      this.input.setVirtualKey('Space', false);
    }, delay);
  };

  private handleReloadClick = (event: MouseEvent): void => {
    event.preventDefault();
    if (this.active) this.input.triggerAction('reload');
  };

  private handleSwapClick = (event: MouseEvent): void => {
    event.preventDefault();
    if (this.active) this.input.triggerAction('weapon-swap');
  };

  private handleCrouchClick = (event: MouseEvent): void => {
    event.preventDefault();
    if (!this.active) return;
    this.crouchToggled = !this.crouchToggled;
    this.input.setVirtualKey('KeyC', this.crouchToggled);
    this.crouchButton.classList.toggle('active', this.crouchToggled);
    this.crouchButton.setAttribute('aria-pressed', String(this.crouchToggled));
  };

  private handleInteractDown = (event: PointerEvent): void => {
    if (!this.active || this.interactButton.disabled || this.interactPointerId !== null) return;
    event.preventDefault();
    this.interactPointerId = event.pointerId;
    this.interactButton.setPointerCapture(event.pointerId);
    this.interactButton.classList.add('active');
    this.input.setVirtualKey('KeyE', true);
  };

  private handleInteractUp = (event: PointerEvent): void => {
    if (event.pointerId !== this.interactPointerId) return;
    this.interactPointerId = null;
    this.interactButton.classList.remove('active');
    this.input.setVirtualKey('KeyE', false);
  };

  private handleBuyClick = (event: MouseEvent): void => {
    event.preventDefault();
    if (this.active && !this.buyButton.disabled) this.input.triggerAction('buy-menu');
  };

  private handleBlockedEvent = (event: Event): void => {
    event.preventDefault();
  };
}
