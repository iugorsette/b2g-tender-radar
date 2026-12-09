import { Entry, Work } from './participation-api';
import { statusLabel } from '../shared/radar-api';

export const brasiliaOffset = '-0300';
const localTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
});

export function dateInput(value: string | null): string {
  return value ? localTime.format(new Date(value)).replace(' ', 'T') : '';
}

export function dateOutput(value: string): string | null {
  return value ? new Date(value + ':00-03:00').toISOString() : null;
}

export function officialStatus(entry: Entry): string {
  return currentOfficialStatus(entry)?.status ?? entry.sourceStatus ?? statusLabel[entry.tenderStatus];
}

export function interrupted(entry: Entry): boolean {
  return currentOfficialStatus(entry)?.interrupted ?? entry.tenderStatus === 'SUSPENDED';
}

function currentOfficialStatus(entry: Entry) {
  return entry.checkedAt && Date.parse(entry.checkedAt) >= Date.parse(entry.tenderUpdatedAt) ? entry.official : null;
}

export function needsReview(entry: Entry): boolean {
  return entry.tenderRevision > entry.reviewedTenderRevision || entry.officialRevision > entry.reviewedOfficialRevision;
}

export interface Action {
  id: string;
  label: string;
  at: string | null;
  official: boolean;
}

export function actions(entry: Entry): Action[] {
  const { work } = entry;
  if (work.stage === 'CLOSED') return [];
  const result: Action[] = work.tasks.filter(task => task.status === 'OPEN')
    .map(task => ({ id: task.id, label: task.title, at: task.dueAt, official: false }));
  if (!interrupted(entry) && !work.sentAt && entry.official?.closesAt) {
    result.push({ id: 'proposal', label: 'Encerramento de propostas', at: entry.official.closesAt, official: true });
  }
  if (!interrupted(entry) && work.sessionAt && !work.sessionDone) {
    result.push({ id: 'session', label: 'Sessão cadastrada', at: work.sessionAt, official: false });
  }
  for (const event of work.events) {
    if (event.dueAt && !event.resolved) result.push({ id: event.id, label: event.title, at: event.dueAt, official: false });
  }
  return result.sort((left, right) => actionTime(left) - actionTime(right));
}

export function actionTime(action?: Action): number {
  return action?.at ? Date.parse(action.at) : Number.POSITIVE_INFINITY;
}

const resultLabels = {
  WON: ['ganho', 'ganhos'],
  LOST: ['perdido', 'perdidos'],
  DISQUALIFIED: ['desclassificado', 'desclassificados'],
  INELIGIBLE: ['inabilitado', 'inabilitados'],
  CANCELLED: ['cancelado', 'cancelados'],
  WITHDRAWN: ['desistência', 'desistências'],
} as const;

export function resultSummary(work: Work): string | null {
  if (work.stage !== 'CLOSED') return null;
  const counts = new Map<keyof typeof resultLabels, number>();
  for (const item of work.items) {
    if (item.submitted && item.outcome) counts.set(item.outcome, (counts.get(item.outcome) ?? 0) + 1);
  }
  if (!counts.size) return work.sentAt ? null : 'Sem proposta enviada';
  return [...counts].map(([outcome, count]) => `${count} ${resultLabels[outcome][count === 1 ? 0 : 1]}`).join(' · ');
}
