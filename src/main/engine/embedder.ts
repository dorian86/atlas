// Embeddings sémantiques locaux (multilingues, sans API payante).
// Modèle : multilingual-e5-small quantifié (≈ 120 Mo, téléchargé une fois).

export const EMB_MODEL = 'Xenova/multilingual-e5-small';
export const EMB_DIM = 384;

type Extractor = (texts: string[], opts: { pooling: 'mean'; normalize: boolean }) => Promise<{ data: Float32Array; dims: number[] }>;

let extractorPromise: Promise<Extractor> | null = null;

export function loadEmbedder(modelsDir: string, threads = 2): Promise<Extractor> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
      const tf: any = await import('@huggingface/transformers');
      tf.env.cacheDir = modelsDir;
      tf.env.allowLocalModels = true;
      const p = await tf.pipeline('feature-extraction', EMB_MODEL, {
        dtype: 'q8',
        device: 'cpu',
        // allow_spinning=0 : les threads de calcul dorment au lieu de tourner à vide entre deux lots
        session_options: { intraOpNumThreads: threads, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: '0' }, inter_op: { allow_spinning: '0' } } } },
      });
      return p as Extractor;
    })().catch((e) => {
      extractorPromise = null;
      throw e;
    });
  }
  return extractorPromise;
}

/** Libère réellement le modèle (session ONNX native comprise). */
export function unloadEmbedder() {
  const p = extractorPromise;
  extractorPromise = null;
  p?.then((ex: any) => ex?.dispose?.()).catch(() => undefined);
}

export async function embed(modelsDir: string, texts: string[], kind: 'query' | 'passage', threads = 2): Promise<Float32Array[]> {
  const ex = await loadEmbedder(modelsDir, threads);
  const out = await ex(
    texts.map((t) => `${kind}: ${t}`),
    { pooling: 'mean', normalize: true },
  );
  const res: Float32Array[] = [];
  for (let i = 0; i < texts.length; i++) res.push(out.data.slice(i * EMB_DIM, (i + 1) * EMB_DIM));
  return res;
}

/** Quantification int8 symétrique par vecteur. */
export function quantize(v: Float32Array): { scale: number; q: Int8Array } {
  let m = 0;
  for (let i = 0; i < v.length; i++) m = Math.max(m, Math.abs(v[i]));
  const s = m > 0 ? 127 / m : 1;
  const q = new Int8Array(v.length);
  for (let i = 0; i < v.length; i++) q[i] = Math.round(v[i] * s);
  return { scale: m / 127, q };
}
