export type InputAction = 'reload' | 'weapon-rifle' | 'weapon-pistol' | 'mute';

const HANDLED_KEYS = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyC',
  'KeyR',
  'KeyM',
  'Space',
  'ShiftLeft',
  'ShiftRight',
  'ControlLeft',
  'ControlRight',
  'Digit1',
  'Digit2',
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
    this.keys.clear();
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (HANDLED_KEYS.has(event.code)) event.preventDefault();
    this.keys.add(event.code);
    if (event.repeat) return;

    if (event.code === 'KeyR') this.onAction?.('reload');
    else if (event.code === 'Digit1') this.onAction?.('weapon-rifle');
    else if (event.code === 'Digit2') this.onAction?.('weapon-pistol');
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
    this.lookDX += Math.max(-320, Math.min(320, event.movementX));
    this.lookDY += Math.max(-320, Math.min(320, event.movementY));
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
