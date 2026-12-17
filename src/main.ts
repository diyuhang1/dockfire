import './style.css';
import { Game } from './game/game';

const canvas = document.getElementById('game-canvas');

if (!(canvas instanceof HTMLCanvasElement)) {
  throw new Error('Missing #game-canvas element');
}

try {
  new Game(canvas);
} catch (error) {
  console.error(error);
  const banner = document.getElementById('error-banner');
  if (banner) {
    banner.textContent = 'QuickStrike could not start WebGL. Check your browser GPU support and reload.';
    banner.classList.remove('hidden');
  }
  document.getElementById('overlay')?.classList.add('hidden');
}
