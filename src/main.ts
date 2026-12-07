import './style.css';
import { RedBullExperience } from './redbull/RedBullExperience';
import { ExperiencePhase, TrackingState } from './redbull/RedBullConfig';

const arCanvas = document.getElementById('ar-canvas') as HTMLCanvasElement;
const startScreen = document.getElementById('start-screen') as HTMLElement;
const startBtn = document.getElementById('start-btn') as HTMLButtonElement;
const errorMsg = document.getElementById('error-msg') as HTMLElement;

const arHud = document.getElementById('ar-hud') as HTMLElement;
const statusPill = document.getElementById('status-pill') as HTMLElement;
const statusText = document.getElementById('status-text') as HTMLElement;
const scanGuide = document.getElementById('scan-guide') as HTMLElement;
const guideText = document.getElementById('guide-text') as HTMLElement;
const energyIndicator = document.getElementById('energy-indicator') as HTMLElement;
const energyPercent = document.getElementById('energy-percent') as HTMLElement;

const zoomBtn = document.getElementById('zoom-btn') as HTMLButtonElement;
const soundBtn = document.getElementById('sound-btn') as HTMLButtonElement;
const restartBtn = document.getElementById('restart-btn') as HTMLButtonElement;

let experience: RedBullExperience | null = null;

function updateTrackingUI(state: TrackingState): void {
  statusPill.dataset.state = state;
  statusText.textContent = state.replace('_', ' ');

  if (state === 'SEARCHING') {
    scanGuide.classList.remove('hidden');
    guideText.textContent = 'Point your camera at the Red Bull can';
  } else if (state === 'TRACKING_LOST') {
    scanGuide.classList.remove('hidden');
    guideText.textContent = 'Align the Red Bull can inside the frame';
  } else if (
    state === 'DETECTED' ||
    state === 'TRACKING' ||
    state === 'TEMPORARILY_LOST' ||
    state === 'RECOVERING'
  ) {
    scanGuide.classList.add('hidden');
  }
}

function updatePhaseUI(phase: ExperiencePhase, scanPct: number): void {
  if (phase === 'PHASE_01_DETECTION') {
    energyIndicator.classList.remove('hidden');
    energyPercent.textContent = `${scanPct}%`;
  } else {
    energyIndicator.classList.add('hidden');
  }
}

async function startExperience(): Promise<void> {
  errorMsg.classList.add('hidden');
  startBtn.disabled = true;
  startBtn.textContent = 'INITIALIZING...';

  if (experience) {
    experience.dispose();
    experience = null;
  }

  experience = new RedBullExperience(arCanvas, {
    onTrackingStateChange: updateTrackingUI,
    onPhaseChange: updatePhaseUI,
    onQualityChange: () => {
      // Adaptive quality handled silently to keep AR HUD minimal
    },
    onZoomAvailability: (supported) => {
      if (supported) {
        zoomBtn.classList.remove('hidden');
        zoomBtn.textContent = '1x';
      } else {
        zoomBtn.classList.add('hidden');
      }
    },
    onError: (msg) => {
      startBtn.disabled = false;
      startBtn.textContent = 'START AR';
      errorMsg.textContent = msg;
      errorMsg.classList.remove('hidden');
      arHud.classList.add('hidden');
      startScreen.classList.remove('hidden');
    },
  });

  await experience.start();

  if (errorMsg.classList.contains('hidden')) {
    startScreen.classList.add('hidden');
    arHud.classList.remove('hidden');
  }
}

startBtn.addEventListener('click', () => {
  void startExperience();
});

zoomBtn.addEventListener('click', () => {
  if (!experience) return;
  void experience.toggleZoom().then((z) => {
    zoomBtn.textContent = z > 1.2 ? `${z.toFixed(0)}x` : '1x';
  });
});

soundBtn.addEventListener('click', () => {
  if (!experience) return;
  const muted = experience.toggleMute();
  soundBtn.textContent = muted ? '🔇' : '🔊';
});

restartBtn.addEventListener('click', () => {
  experience?.restartAnimation();
});

window.addEventListener('beforeunload', () => {
  experience?.dispose();
  experience = null;
});
