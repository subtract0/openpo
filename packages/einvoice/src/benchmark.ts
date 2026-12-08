import benchmarkResult from './benchmark-result.json';

export interface BenchmarkCaseSummary {
  id: string;
  corpus: 'clean' | 'trap';
  category: string;
  labelDe: string;
  labelEn: string;
  expectedOutcome: string;
  actualOutcome: string;
  expectedCodes?: string[];
  detectedCodes: string[];
  passed: boolean;
  inputSha256: string;
  p50Ms: number;
  p95Ms: number;
}

export interface BenchmarkArtifact {
  schema: string;
  engineVersion: string;
  generatedAt: string;
  corpusSha256: string;
  resultSha256: string;
  environment: {
    nodeVersion: string;
    platform: string;
    cpuModel: string;
    iterationsPerCase: number;
  };
  summary: {
    totalCases: number;
    cleanCases: number;
    cleanPassed: number;
    falsePositives: number;
    falsePositiveRatePct: number;
    trapCases: number;
    trapsDetected: number;
    trapRecallPct: number;
    medianCaseP50Ms: number;
    medianCaseP95Ms: number;
  };
  cases: BenchmarkCaseSummary[];
}

export const OPENPO_BENCHMARK_ARTIFACT = benchmarkResult as BenchmarkArtifact;
