export type InputAction =
  | 'reload'
  | 'weapon-rifle'
  | 'weapon-pistol'
  | 'weapon-swap'
  | 'mute'
  | 'buy-menu'
  | 'buy-3'
  | 'buy-4'
  | 'buy-5'
  | 'cancel';

const LOOK_EVENT_LIMIT = 320;

const HANDLED_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyC',
  'KeyE',
  'KeyB',
  'KeyR',
  'KeyM',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'Digit1',
  'Digit2',
  'Digit3',
  'Digit4',
  'Digit5',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
]);

export class Input {
  private readonly keys = new Set<string>();
  private lookDX = 0;
  private lookDY = 0;
  private firePressed = false;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchActive = false;

  readonly isTouchDevice = detectTouchDevice();

  mouseDown = false;
  pointerLocked = false;

  onPointerLockChange?: (locked: boolean) => void;
  onPointerLockError?: () => void;
  onAction?: (action: InputAction) => void;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('mousemove', this.handleMouseMove);
    document.addEventListener('mousedown', this.handleMouseDown);
    document.addEventListener('mouseup', this.handleMouseUp);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('pointerlockerror', this.handlePointerLockError);
    canvas.addEventListener('contextmenu', this.handleContextMenu);
  }

  requestPointerLock(): void {
    try {
      const result = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        result.catch(() => this.onPointerLockError?.());
      }
    } catch {
      this.onPointerLockError?.();
    }
  }

  exitPointerLock(): void {
    if (document.pointerLockElement === this.canvas) {
      document.exitPointerLock();
    }
  }

  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  get lookEnabled(): boolean {
    return this.pointerLocked || this.touchActive;
  }

  getMoveAxis(): { x: number; y: number } {
    return { x: this.touchMoveX, y: this.touchMoveY };
  }

  consumeLook(): { dx: number; dy: number } {
    const result = { dx: this.lookDX, dy: this.lookDY };
    this.lookDX = 0;
    this.lookDY = 0;
    return result;
  }

  consumeFirePressed(): boolean {
    const pressed = this.firePressed;
    this.firePressed = false;
    return pressed;
  }

  resetTransient(): void {
    this.mouseDown = false;
    this.firePressed = false;
    this.lookDX = 0;
    this.lookDY = 0;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.keys.clear();
  }

  setTouchActive(active: boolean): void {
    if (this.touchActive === active) return;
    this.touchActive = active;
    this.resetTransient();
  }

  setTouchMove(x: number, y: number): void {
    if (!this.touchActive) {
      this.touchMoveX = 0;
      this.touchMoveY = 0;
      return;
    }
    this.touchMoveX = Math.max(-1, Math.min(1, x));
    this.touchMoveY = Math.max(-1, Math.min(1, y));
  }

  addTouchLook(dx: number, dy: number): void {
    if (!this.touchActive) return;
    this.lookDX += Math.max(-LOOK_EVENT_LIMIT, Math.min(LOOK_EVENT_LIMIT, dx));
    this.lookDY += Math.max(-LOOK_EVENT_LIMIT, Math.min(LOOK_EVENT_LIMIT, dy));
  }

  setTouchFire(held: boolean): void {
    if (!this.touchActive) {
      this.mouseDown = false;
      return;
    }
    this.mouseDown = held;
    if (held) this.firePressed = true;
  }

  setVirtualKey(code: string, down: boolean): void {
    if (down) this.keys.add(code);
    else this.keys.delete(code);
  }

  triggerAction(action: InputAction): void {
    if (!this.touchActive) return;
    this.onAction?.(action);
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (HANDLED_KEYS.has(event.code)) event.preventDefault();
    this.keys.add(event.code);
    if (event.repeat) return;

    if (event.code === 'KeyR') this.onAction?.('reload');
    else if (event.code === 'Digit1') this.onAction?.('weapon-rifle');
    else if (event.code === 'Digit2') this.onAction?.('weapon-pistol');
    else if (event.code === 'Digit3') this.onAction?.('buy-3');
    else if (event.code === 'Digit4') this.onAction?.('buy-4');
    else if (event.code === 'Digit5') this.onAction?.('buy-5');
    else if (event.code === 'KeyB') this.onAction?.('buy-menu');
    else if (event.code === 'Escape') this.onAction?.('cancel');
    else if (event.code === 'KeyM') this.onAction?.('mute');
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private handleBlur = (): void => {
    this.resetTransient();
  };

  private handleMouseMove = (event: MouseEvent): void => {
    if (!this.pointerLocked) return;
    this.lookDX += Math.max(-LOOK_EVENT_LIMIT, Math.min(LOOK_EVENT_LIMIT, event.movementX));
    this.lookDY += Math.max(-LOOK_EVENT_LIMIT, Math.min(LOOK_EVENT_LIMIT, event.movementY));
  };

  private handleMouseDown = (event: MouseEvent): void => {
    if (event.button !== 0 || !this.pointerLocked) return;
    event.preventDefault();
    this.mouseDown = true;
    this.firePressed = true;
  };

  private handleMouseUp = (event: MouseEvent): void => {
    if (event.button !== 0) return;
    this.mouseDown = false;
  };

  private handlePointerLockChange = (): void => {
    const locked = document.pointerLockElement === this.canvas;
    this.pointerLocked = locked;
    this.resetTransient();
    this.onPointerLockChange?.(locked);
  };

  private handlePointerLockError = (): void => {
    this.onPointerLockError?.();
  };

  private handleContextMenu = (event: Event): void => {
    event.preventDefault();
  };
}

function detectTouchDevice(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(hover: none)').matches
  );
}
