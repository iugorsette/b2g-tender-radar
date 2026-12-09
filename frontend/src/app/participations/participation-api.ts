import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { TenderSource, TenderStatus } from '../shared/radar-api';

export const stages = {
  TRIAGE: 'Triagem', PREPARING: 'Preparando proposta', SUBMITTED: 'Proposta enviada',
  FOLLOWING: 'Acompanhando disputa e resultado', CLOSED: 'Encerrado',
};
export const outcomes = {
  WON: 'Ganho', LOST: 'Perdido', DISQUALIFIED: 'Desclassificado', INELIGIBLE: 'Inabilitado',
  CANCELLED: 'Cancelado', WITHDRAWN: 'Desistência',
};
export const eventTypes = {
  SESSION: 'Sessão', REQUEST: 'Convocação', DILIGENCE: 'Diligência',
  QUALIFICATION: 'Habilitação', APPEAL: 'Recurso', OTHER: 'Outro',
};
export const taskStatuses = { OPEN: 'Pendente', DONE: 'Concluída', DISMISSED: 'Dispensada' };

export type Stage = keyof typeof stages;
export interface Item {
  id: string;
  pncpNumber: number | null;
  label: string;
  submitted: boolean;
  outcome: keyof typeof outcomes | null;
}
export interface Task {
  id: string;
  title: string;
  status: keyof typeof taskStatuses;
  dueAt: string | null;
  itemId: string | null;
  note: string | null;
  link: string | null;
}
export interface FollowUp {
  id: string;
  type: keyof typeof eventTypes;
  resolved: boolean;
  title: string;
  dueAt: string | null;
  note: string | null;
  link: string | null;
}
export interface Work {
  stage: Stage;
  decision: 'PARTICIPATE' | 'SKIP' | null;
  decisionReason: string | null;
  notes: string | null;
  sentAt: string | null;
  protocol: string | null;
  sessionAt: string | null;
  sessionDone: boolean;
  closeReason: string | null;
  items: Item[];
  tasks: Task[];
  events: FollowUp[];
}
export interface OfficialItem { number: number; description: string }
export interface Official {
  opensAt: string | null;
  closesAt: string | null;
  status: string | null;
  interrupted: boolean;
  portalUrl: string | null;
  items: OfficialItem[];
}
export interface Entry {
  tenderId: string;
  title: string;
  publisher: string | null;
  uf: string;
  source: TenderSource;
  sourceUrl: string | null;
  sourceStatus: string | null;
  tenderStatus: TenderStatus;
  tenderUpdatedAt: string;
  tenderRevision: number;
  officialRevision: number;
  reviewedTenderRevision: number;
  reviewedOfficialRevision: number;
  version: number;
  work: Work;
  official: Official | null;
  checkedAt: string | null;
  failed: boolean;
  updatedAt: string;
}
export interface Details {
  entry: Entry;
  history: { version: number; at: string; message: string }[];
}

@Injectable({ providedIn: 'root' })
export class ParticipationApi {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/v1/participations';

  list() { return this.http.get<Entry[]>(this.url); }
  details(id: string) { return this.http.get<Details>(`${this.url}/${id}`); }
  follow(id: string) { return this.http.post<Details>(`${this.url}/${id}`, null); }
  save(entry: Entry, work: Work) {
    return this.http.put<Details>(`${this.url}/${entry.tenderId}`, { version: entry.version, work });
  }
  review({ tenderId, version, tenderRevision, officialRevision }: Entry) {
    return this.http.post<Details>(`${this.url}/${tenderId}/review`, { version, tenderRevision, officialRevision });
  }
}
