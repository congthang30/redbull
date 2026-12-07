import '../style.css';
import { ArRedbullTracker, CylinderDebugTelemetry } from './ArRedbullTracker';

const canvas = document.getElementById('ar-canvas') as HTMLCanvasElement;
const startScreen = document.getElementById('start-screen') as HTMLElement;
const startBtn = document.getElementById('start-btn') as HTMLButtonElement;
const errorMsg = document.getElementById('error-msg') as HTMLElement;

const debugHud = document.getElementById('debug-hud') as HTMLElement;
const stateBadge = document.getElementById('state-badge') as HTMLElement;
const stateText = document.getElementById('state-text') as HTMLElement;
const telemetryBox = document.getElementById('telemetry-box') as HTMLElement;
const restartBtn = document.getElementById('restart-btn') as HTMLButtonElement;

let tracker: ArRedbullTracker | null = null;

function renderTelemetry(t: CylinderDebugTelemetry): void {
  stateBadge.dataset.state = t.state;
  stateText.textContent = t.state;

  telemetryBox.textContent =
    `[NATIVE 8TH WALL DATA]\n` +
    `Target : ${t.nativeTargetName} (${t.nativeTargetType})\n` +
    `Pos    : x=${t.position.x} y=${t.position.y} z=${t.position.z}\n` +
    `Rot(°) : x=${t.rotationDeg.x}° y=${t.rotationDeg.y}° z=${t.rotationDeg.z}°\n` +
    `Scale  : ${t.nativeScale} | PoseAge: ${t.poseAgeMs}ms | Interval: ${t.poseIntervalMs}ms\n` +
    `Lost   : ${t.lostCount} | Reacquired: ${t.reacquireCount}\n` +
    `[ESTIMATED DIAGNOSTICS]\n` +
    `FPS    : ${t.estimatedFps} (${t.estimatedFrameMs}ms/frame)`;
}

async function startPrototype(): Promise<void> {
  errorMsg.classList.add('hidden');
  startBtn.disabled = true;
  startBtn.textContent = 'INITIALIZING...';

  tracker?.stop();
  tracker = new ArRedbullTracker(renderTelemetry, (msg) => {
    startBtn.disabled = false;
    startBtn.textContent = 'START CYLINDER AR';
    errorMsg.textContent = msg;
    errorMsg.classList.remove('hidden');
    debugHud.classList.add('hidden');
    startScreen.classList.remove('hidden');
  });

  try {
    await tracker.start(canvas);
    startScreen.classList.add('hidden');
    debugHud.classList.remove('hidden');
  } catch (err) {
    startBtn.disabled = false;
    startBtn.textContent = 'START CYLINDER AR';
    errorMsg.textContent = err instanceof Error ? err.message : 'Failed to start AR';
    errorMsg.classList.remove('hidden');
  }
}

startBtn.addEventListener('click', () => {
  void startPrototype();
});

restartBtn.addEventListener('click', () => {
  tracker?.stop();
  void startPrototype();
});

window.addEventListener('beforeunload', () => {
  tracker?.stop();
  tracker = null;
});
