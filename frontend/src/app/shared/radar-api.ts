import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { QueryCache } from './query-cache';

export type TenderStatus = 'PUBLISHED' | 'AMENDED' | 'SUSPENDED';
export type TenderSort = 'recent' | 'oldest';
export type MockStage = '' | 'ORIGINAL' | 'AMENDED' | 'SUSPENDED';
export type TenderSource = 'MOCK' | 'PNCP';
export interface MockCollectionResult {
  correlationId: string;
  published: number;
  truncated: boolean;
  skipped: number;
}

export interface PncpProgress {
  correlationId: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'PARTIAL' | 'FAILED';
  stepsDone: number;
  totalSteps: number;
  pages: number;
  published: number;
  skipped: number;
  pendingPeriods: number;
  oldestPending: string | null;
  currentDay: string | null;
  currentModality: number | null;
  currentPage: number | null;
  error: string | null;
}

export function pncpIsActive(progress: PncpProgress): boolean {
  return progress.status === 'QUEUED' || progress.status === 'RUNNING';
}

export const statusLabel: Record<TenderStatus, string> = {
  PUBLISHED: 'Publicado', AMENDED: 'Retificado', SUSPENDED: 'Suspenso',
};

export const states = [
  'AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA',
  'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO',
];

export interface Snapshot {
  ibgeCode: string;
  processNumber: string;
  modality: string;
  title: string;
  description: string;
  uf: string;
  estimatedValue: number | null;
  sourceUrl: string | null;
  source: TenderSource;
  sourceId: string | null;
  publisher: string | null;
  sourceStatus: string | null;
}

export interface Tender {
  id: string;
  canonicalKey: string;
  status: TenderStatus;
  revision: number;
  updatedAt: string;
  snapshot: Snapshot;
}

export interface TenderVersion {
  revision: number;
  status: TenderStatus;
  contentHash: string;
  createdAt: string;
  snapshot: Snapshot;
}

export interface TenderPage {
  items: Tender[];
  page: number;
  totalPages: number;
  totalItems: number;
  source: TenderSource;
}

export interface TenderSearch {
  query: string;
  ufs: string[];
  municipalities: string[];
  minValue: string;
  maxValue: string;
  status: TenderStatus | '';
  sort: TenderSort;
  page: number;
  size: number;
}

export interface ProfileSettings {
  name: string;
  active: boolean;
  keywords: string[];
  ufs: string[];
  minValue: number | null;
  maxValue: number | null;
}

export interface Profile {
  id: string;
  settings: ProfileSettings;
}

export interface TenderAlert {
  id: string;
  profileId: string;
  profileName: string;
  tenderId: string;
  tenderTitle: string;
  status: TenderStatus;
  revision: number;
  createdAt: string;
  source: TenderSource;
}

export function errorMessage(error: unknown, fallback: string): string {
  return error instanceof HttpErrorResponse && typeof error.error?.detail === 'string'
    ? error.error.detail : fallback;
}

@Injectable({ providedIn: 'root' })
export class RadarApi {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/v1';
  private readonly tenderCache = new QueryCache<TenderPage>();
  private readonly profileCache = new QueryCache<Profile[]>();

  tenders(search: TenderSearch, refresh = false) {
    let params = new HttpParams().set('q', search.query).set('page', search.page)
      .set('size', search.size).set('sort', search.sort);
    if (search.ufs.length) params = params.set('uf', search.ufs.join(','));
    if (search.municipalities.length) params = params.set('municipality', search.municipalities.join(','));
    if (search.minValue) params = params.set('minValue', search.minValue);
    if (search.maxValue) params = params.set('maxValue', search.maxValue);
    if (search.status) params = params.set('status', search.status);
    return this.tenderCache.get(params.toString(),
      () => this.http.get<TenderPage>(`${this.base}/tenders`, { params }), refresh);
  }

  tender(id: string) {
    return this.http.get<{ tender: Tender; versions: TenderVersion[] }>(`${this.base}/tenders/${id}`);
  }

  collect(stage: MockStage) {
    const request = this.http.post<MockCollectionResult | PncpProgress>(`${this.base}/ingestion/trigger`, null, {
      params: stage ? { stage } : {},
    });
    return this.tenderCache.invalidateAfter(request);
  }

  pncpProgress() {
    return this.http.get<PncpProgress | null>(`${this.base}/ingestion/status`);
  }

  profiles() {
    return this.profileCache.get('profiles', () => this.http.get<Profile[]>(`${this.base}/profiles`));
  }

  saveProfile(settings: ProfileSettings, id: string | null) {
    const request = id ? this.http.put<Profile>(`${this.base}/profiles/${id}`, settings)
      : this.http.post<Profile>(`${this.base}/profiles`, settings);
    return this.profileCache.invalidateAfter(request);
  }

  deleteProfile(id: string) {
    return this.profileCache.invalidateAfter(this.http.delete<void>(`${this.base}/profiles/${id}`));
  }

  alerts() {
    return this.http.get<TenderAlert[]>(`${this.base}/alerts`);
  }

  alertStream() {
    return new EventSource(`${this.base}/alerts/stream`);
  }
}
