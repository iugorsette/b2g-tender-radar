import { states, statusLabel, TenderSort, TenderStatus } from '../shared/radar-api';
import { isInverted, maxMunicipalities, parseUrlValue, regions, sortedUnique } from './tender-filter-values';

export const tenderPageSizes = [12, 25, 50, 100] as const;
type TenderPageSize = (typeof tenderPageSizes)[number];

export interface TenderFilters {
  regions: string[];
  ufs: string[];
  municipalities: string[];
  minValue: string;
  maxValue: string;
  status: TenderStatus | '';
  sort: TenderSort;
}

export interface TenderListState extends TenderFilters {
  query: string;
  page: number;
  size: TenderPageSize;
}

const storageKey = 'radar.tenders.list.v1';

export const initialTenderFilters: TenderFilters = {
  regions: [], ufs: [], municipalities: [], minValue: '', maxValue: '', status: '', sort: 'recent',
};

export const initialTenderListState: TenderListState = {
  ...initialTenderFilters, query: '', page: 0, size: tenderPageSizes[0],
};

export const tenderListKeys = ['q', 'region', 'uf', 'municipality', 'minValue', 'maxValue', 'status', 'sort', 'page', 'size'];

function readSelections(value: string | null, valid: (item: string) => boolean): string[] {
  return sortedUnique((value ?? '').split(',').map(item => item.trim().toUpperCase()).filter(valid));
}

export function readTenderListState(params: Pick<URLSearchParams, 'get'>): TenderListState {
  const rawPage = params.get('page') ?? '';
  const page = /^\d+$/.test(rawPage) ? Number(rawPage) - 1 : 0;
  const rawSize = params.get('size');
  const size = tenderPageSizes.find(option => String(option) === rawSize) ?? initialTenderListState.size;
  const maxPageIndex = Math.floor(2_147_483_647 / size);
  const status = (params.get('status') ?? '').trim().toUpperCase();
  const minValue = parseUrlValue(params.get('minValue'));
  const maxValue = parseUrlValue(params.get('maxValue'));
  const inverted = isInverted(minValue, maxValue);

  return {
    query: (params.get('q') ?? '').trim().slice(0, 200),
    regions: readSelections(params.get('region'), code => regions.some(region => region.code === code)),
    ufs: readSelections(params.get('uf'), uf => states.includes(uf)),
    municipalities: readSelections(params.get('municipality'), code => /^\d{7}$/.test(code)).slice(0, maxMunicipalities),
    minValue: inverted ? '' : minValue,
    maxValue: inverted ? '' : maxValue,
    status: Object.hasOwn(statusLabel, status) ? status as TenderStatus : '',
    sort: params.get('sort') === 'oldest' ? 'oldest' : 'recent',
    page: page >= 0 && page <= maxPageIndex ? page : 0,
    size,
  };
}

export function tenderListParams(state: TenderListState): Record<string, string> {
  const params: Record<string, string> = { page: String(state.page + 1) };
  if (state.query) params['q'] = state.query;
  if (state.regions.length) params['region'] = state.regions.join(',');
  if (state.ufs.length) params['uf'] = state.ufs.join(',');
  if (state.municipalities.length) params['municipality'] = state.municipalities.join(',');
  if (state.minValue) params['minValue'] = state.minValue;
  if (state.maxValue) params['maxValue'] = state.maxValue;
  if (state.status) params['status'] = state.status;
  if (state.sort === 'oldest') params['sort'] = state.sort;
  if (state.size !== initialTenderListState.size) params['size'] = String(state.size);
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
