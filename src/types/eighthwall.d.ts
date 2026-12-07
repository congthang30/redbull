import type * as THREE from 'three';

export interface XR8ImageTargetEventDetail {
  name: string;
  type: 'PLANAR' | 'CYLINDER' | 'CONICAL';
  position: { x: number; y: number; z: number };
  rotation: { x: number; y: number; z: number; w: number };
  scale: number;
  scaledWidth?: number;
  scaledHeight?: number;
}

export interface XR8PipelineModule {
  name: string;
  onStart?: (args: {
    canvas: HTMLCanvasElement;
    canvasWidth: number;
    canvasHeight: number;
    GLctx: WebGLRenderingContext | WebGL2RenderingContext;
  }) => void;
  onUpdate?: (args: { processCpuResult?: unknown; processGpuResult?: unknown }) => void;
  onCanvasSizeChange?: (args: {
    canvasWidth: number;
    canvasHeight: number;
    videoWidth: number;
    videoHeight: number;
  }) => void;
  onCameraStatusChange?: (args: { status: string; stream?: MediaStream; config?: unknown }) => void;
  onException?: (error: Error) => void;
  listeners?: Array<{
    event: string;
    process: (event: { detail: XR8ImageTargetEventDetail | Record<string, unknown> }) => void;
  }>;
}

export interface XR8Global {
  run: (config: {
    canvas: HTMLCanvasElement;
    cameraConfig?: { direction?: string };
    allowedDevices?: string;
    glContextConfig?: WebGLContextAttributes;
    webgl2?: boolean;
    ownRunLoop?: boolean;
  }) => void;
  loadChunk: (chunk: { name: string; url?: string | null }) => Promise<void>;
  stop: () => void;
  addCameraPipelineModules: (modules: XR8PipelineModule[]) => void;
  removeCameraPipelineModule?: (name: string) => void;
  clearCameraPipelineModules: () => void;
  XrConfig: {
    camera: () => { BACK: string; FRONT: string };
    device: () => { ANY: string; MOBILE: string; MOBILE_AND_HEADSETS: string };
  };
  XrController: {
    configure: (config: {
      imageTargetData?: unknown[];
      disableWorldTracking?: boolean;
      scale?: 'responsive' | 'absolute';
    }) => void;
    pipelineModule: () => XR8PipelineModule;
    updateCameraProjectionMatrix?: (opts: {
      origin: THREE.Vector3;
      facing: THREE.Quaternion;
    }) => void;
  };
  GlTextureRenderer: {
    pipelineModule: () => XR8PipelineModule;
  };
  FullWindowCanvas: {
    pipelineModule: () => XR8PipelineModule;
  };
  Threejs: {
    pipelineModule: () => XR8PipelineModule;
    xrScene: () => {
      scene: THREE.Scene;
      camera: THREE.PerspectiveCamera;
      renderer: THREE.WebGLRenderer;
    };
  };
}

declare global {
  interface Window {
    XR8?: XR8Global;
    THREE?: typeof THREE;
  }
}

export {};
