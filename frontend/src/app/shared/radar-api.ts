import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { QueryCache } from './query-cache';

export type TenderStatus = 'PUBLISHED' | 'AMENDED' | 'SUSPENDED';
export type TenderSort = 'recent' | 'oldest';
export type MockStage = '' | 'ORIGINAL' | 'AMENDED' | 'SUSPENDED';
export type TenderSource = 'MOCK' | 'PNCP';
export const tenderPageSize = 12;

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

  tenders(q: string, uf: string, status: string, page: number, sort: TenderSort, refresh = false) {
    let params = new HttpParams().set('q', q).set('page', page).set('size', tenderPageSize).set('sort', sort);
    if (uf) params = params.set('uf', uf);
    if (status) params = params.set('status', status);
    return this.tenderCache.get(params.toString(),
      () => this.http.get<TenderPage>(`${this.base}/tenders`, { params }), refresh);
  }

  tender(id: string) {
    return this.http.get<{ tender: Tender; versions: TenderVersion[] }>(`${this.base}/tenders/${id}`);
  }

  collect(stage: MockStage) {
    const request = this.http.post<{ correlationId: string; published: number; truncated: boolean; skipped: number }>(`${this.base}/ingestion/trigger`, null, {
      params: stage ? { stage } : {},
    });
    return this.tenderCache.invalidateAfter(request);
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
