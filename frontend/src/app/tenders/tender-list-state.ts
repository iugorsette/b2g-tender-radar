import { states, statusLabel, tenderPageSize, TenderSort, TenderStatus } from '../shared/radar-api';

export interface TenderListState {
  query: string;
  uf: string;
  status: TenderStatus | '';
  sort: TenderSort;
  page: number;
}

const storageKey = 'radar.tenders.list.v1';
const maxPageIndex = Math.floor(2_147_483_647 / tenderPageSize);

export const initialTenderListState: TenderListState = {
  query: '', uf: '', status: '', sort: 'recent', page: 0,
};

export function readTenderListState(params: Pick<URLSearchParams, 'get'>): TenderListState {
  const rawPage = params.get('page') ?? '';
  const page = /^\d+$/.test(rawPage) ? Number(rawPage) - 1 : 0;
  const uf = (params.get('uf') ?? '').trim().toUpperCase();
  const status = (params.get('status') ?? '').trim().toUpperCase();

  return {
    query: (params.get('q') ?? '').trim().slice(0, 200),
    uf: states.includes(uf) ? uf : '',
    status: Object.hasOwn(statusLabel, status) ? status as TenderStatus : '',
    sort: params.get('sort') === 'oldest' ? 'oldest' : 'recent',
    page: page >= 0 && page <= maxPageIndex ? page : 0,
  };
}

export function tenderListParams(state: TenderListState): Record<string, string> {
  const params: Record<string, string> = { page: String(state.page + 1) };
  if (state.query) params['q'] = state.query;
  if (state.uf) params['uf'] = state.uf;
  if (state.status) params['status'] = state.status;
  if (state.sort === 'oldest') params['sort'] = state.sort;
  return params;
}

export function restoreTenderListState(): TenderListState {
  try {
    return readTenderListState(new URLSearchParams(localStorage.getItem(storageKey) ?? ''));
  } catch {
    return initialTenderListState;
  }
}

export function saveTenderListState(state: TenderListState): void {
  try {
    localStorage.setItem(storageKey, new URLSearchParams(tenderListParams(state)).toString());
  } catch {
    // A URL continua a representar a consulta quando o navegador restringe o armazenamento.
  }
}
