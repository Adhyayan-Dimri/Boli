import rawKb from "../../data/knowledge_base.json";
import { tokenizeText } from "./dialect";

export interface KnowledgeDocument {
  id: string;
  category: string;
  title_hi: string;
  title_en: string;
  summary_hi: string;
  details_hi: string;
  keywords: string[];
  region: string;
  source: string;
}

export interface RetrievalHit {
  document: KnowledgeDocument;
  score: number;
}

const documents: KnowledgeDocument[] = rawKb as KnowledgeDocument[];
const docTokens: Map<string, number>[] = [];
const docLengths: number[] = [];
const df = new Map<string, number>();

for (const doc of documents) {
  const combined = [
    doc.title_hi,
    doc.title_hi,
    doc.title_en,
    doc.title_en,
    doc.keywords.join(" "),
    doc.keywords.join(" "),
    doc.summary_hi,
    doc.details_hi,
    doc.region,
  ].join(" ");

  const tokens = tokenizeText(combined);
  const counts = new Map<string, number>();
  for (const tok of tokens) {
    counts.set(tok, (counts.get(tok) ?? 0) + 1);
  }
  docTokens.push(counts);
  docLengths.push(tokens.length);

  for (const term of counts.keys()) {
    df.set(term, (df.get(term) ?? 0) + 1);
  }
}

const nDocs = documents.length;
const avgLen = nDocs > 0 ? docLengths.reduce((a, b) => a + b, 0) / nDocs : 1.0;
const idf = new Map<string, number>();
for (const [term, freq] of df.entries()) {
  idf.set(term, Math.log(1.0 + (nDocs - freq + 0.5) / (freq + 0.5)));
}

export function getAllKnowledgeDocs(): KnowledgeDocument[] {
  return documents;
}

export function searchKnowledgeBase(query: string, topK = 2): RetrievalHit[] {
  if (!documents.length || !query.trim()) return [];
  const qTokens = tokenizeText(query);
  if (!qTokens.length) return [];

  const k1 = 1.5;
  const b = 0.75;
  const hits: RetrievalHit[] = [];

  for (let i = 0; i < documents.length; i++) {
    const doc = documents[i];
    const counts = docTokens[i];
    const docLen = docLengths[i] || 1;
    let score = 0;

    for (const term of qTokens) {
      const tf = counts.get(term) ?? 0;
      if (tf > 0) {
        const termIdf = idf.get(term) ?? 0;
        const denom = tf + k1 * (1.0 - b + b * (docLen / avgLen));
        score += termIdf * ((tf * (k1 + 1.0)) / denom);
      } else if (term.length >= 4) {
        for (const [docTerm, dTf] of counts.entries()) {
          if (docTerm.length >= 4 && (term.includes(docTerm) || docTerm.includes(term))) {
            const termIdf = idf.get(docTerm) ?? 0.5;
            score += 0.35 * termIdf * Math.min(1.0, dTf / 2.0);
            break;
          }
        }
      }
    }

    if (score > 0) {
      hits.push({ document: doc, score: Number(score.toFixed(3)) });
    }
  }

  hits.sort((a, bHit) => bHit.score - a.score);
  return hits.slice(0, topK);
}
