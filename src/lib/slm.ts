import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true; // IMPORTANT: Must be true so models are downloaded/cached in browser
if (env.backends.onnx?.wasm) env.backends.onnx.wasm.wasmPaths = '/wasm/';

export const RECOMMENDED_MODELS = [
  { id: 'Qwen2.5-0.5B-Instruct-q4f16_1-MLC', name: 'Qwen 2.5 (0.5B)', desc: 'Extremely smart and capable for its size. Best overall.', size: '~400MB' },
  { id: 'Llama-3.2-1B-Instruct-q4f16_1-MLC', name: 'Llama 3.2 (1B)', desc: 'State of the art reasoning, but requires more RAM and takes longer to load.', size: '~800MB' },
  { id: 'Phi-3.5-mini-instruct-q4f16_1-MLC', name: 'Phi 3.5 Mini', desc: 'Powerful Microsoft model, balanced speed and quality.', size: '~2GB' },
  { id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC', name: 'Qwen 2.5 (1.5B)', desc: 'Very capable intermediate model.', size: '~1GB' },
];

export type ModelProgress =
  | { status: 'init' | 'ready' }
  | { status: 'downloading'; loaded: number; total: number };
type Listener = (data: ModelProgress) => void;
const listeners = new Set<Listener>();
const translationListeners = new Set<Listener>();
let engine: ReturnType<typeof import('@mlc-ai/web-llm').CreateMLCEngine> | null = null;
let translator: ReturnType<typeof loadTranslator> | null = null;

export function getActiveModelId() {
  const saved = typeof window !== 'undefined' && localStorage.getItem('veil_active_slm');
  return RECOMMENDED_MODELS.find(model => model.id === saved)?.id ?? RECOMMENDED_MODELS[0].id;
}

export function setActiveModelId(modelId: string) {
  if (!RECOMMENDED_MODELS.some(model => model.id === modelId)) throw new Error('Unknown model');
  localStorage.setItem('veil_active_slm', modelId);
  engine = null;
  listeners.clear();
}

export async function getSLMPipeline(progressCallback?: Listener) {
  if (progressCallback) listeners.add(progressCallback);
  try {
    if (!engine) {
      const model = getActiveModelId();
      const pending = import('@mlc-ai/web-llm').then(({ CreateMLCEngine }) => CreateMLCEngine(model, {
        initProgressCallback({ progress }) {
          if (engine !== pending) return;
          for (const cb of listeners) {
            cb(progress >= 1 ? { status: 'ready' } : { status: 'downloading', loaded: progress * 100, total: 100 });
          }
        }
      }));
      engine = pending;
      pending.catch(() => { if (engine === pending) engine = null; });
    }
    return await engine;
  } finally {
    if (progressCallback) listeners.delete(progressCallback);
  }
}

export function removeSLMProgressCallback(cb: Listener) {
  listeners.delete(cb);
}

function loadTranslator() {
  return pipeline('translation', 'Xenova/nllb-200-distilled-600M', {
    dtype: 'q8',
    progress_callback(data) {
      if (data.status === 'progress' && data.total > 0) {
        for (const cb of translationListeners) cb({ status: 'downloading', loaded: data.loaded, total: data.total });
      }
    }
  });
}

export async function getTranslatorPipeline(progressCallback?: Listener) {
  if (progressCallback) translationListeners.add(progressCallback);
  try {
    translator ??= loadTranslator().catch(err => {
      translator = null;
      throw err;
    });
    const result = await translator;
    progressCallback?.({ status: 'ready' });
    return result;
  } finally {
    if (progressCallback) translationListeners.delete(progressCallback);
  }
}
