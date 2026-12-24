import { api } from './client';

export type BulkAction = 'delete' | 'archive' | 'unarchive' | 'restore' | 'move' | 'update';
export type BulkModel = 'tasks' | 'events' | 'projects' | 'notes' | 'habits' | 'goals' | 'journal';

export interface BulkOperationInfo {
  operation_id: string;
  action: string;
  model: string;
  count: number;
  created_at: string;
}

export interface BulkHistoryState {
  can_undo: boolean;
  can_redo: boolean;
  next_undo: BulkOperationInfo | null;
  next_redo: BulkOperationInfo | null;
}

export interface BulkResult extends BulkHistoryState {
  operation_id: string;
  action: string;
  model: string;
  requested: number;
  succeeded: string[];
  failed: { id: string; reason: string }[];
  undoable: boolean;
}

export interface BulkCapability {
  model: BulkModel;
  label: string;
  available: boolean;
  actions: BulkAction[];
  update_fields: string[];
  move_fields: string[];
  soft_delete: boolean;
}

export interface BulkRequest {
  action: BulkAction;
  model: BulkModel;
  ids: string[];
  payload?: Record<string, unknown>;
  confirm?: boolean;
}

interface Envelope<T> {
  success: boolean;
  data: T;
}

/** Extract a readable message from an Axios/FastAPI error. */
export function bulkErrorMessage(err: unknown): string {
  const e = err as { response?: { data?: { detail?: unknown } }; message?: string };
  const detail = e?.response?.data?.detail;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail) && detail.length) return String((detail[0] as { msg?: string }).msg ?? detail[0]);
  return e?.message ?? 'Bulk action failed';
}

export const bulkApi = {
  async run(req: BulkRequest): Promise<BulkResult> {
    const { data } = await api.post<Envelope<BulkResult>>('/v1/bulk', { payload: {}, confirm: false, ...req });
    return data.data;
  },
  async undo(): Promise<BulkResult> {
    const { data } = await api.post<Envelope<BulkResult>>('/v1/bulk/undo');
    return data.data;
  },
  async redo(): Promise<BulkResult> {
    const { data } = await api.post<Envelope<BulkResult>>('/v1/bulk/redo');
    return data.data;
  },
  async history(): Promise<BulkHistoryState> {
    const { data } = await api.get<Envelope<BulkHistoryState>>('/v1/bulk/history');
    return data.data;
  },
  async capabilities(): Promise<BulkCapability[]> {
    const { data } = await api.get<Envelope<BulkCapability[]>>('/v1/bulk/capabilities');
    return data.data;
  },
};

export default bulkApi;
