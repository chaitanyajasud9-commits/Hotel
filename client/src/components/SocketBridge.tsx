import { useEffect } from 'react';
import { io } from 'socket.io-client';

interface CreatedOrderNotification { id: string; orderNumber: number }

export function SocketBridge({
  branchId,
  onOrderChange,
  onOrderCreated,
}: {
  branchId?: string;
  onOrderChange: () => void;
  onOrderCreated?: (order: CreatedOrderNotification) => void;
}) {
  useEffect(() => {
    if (!branchId) return;
    const socket = io(window.location.origin, { withCredentials: true, transports: ['websocket', 'polling'] });
    socket.on('connect', () => socket.emit('branch:join', { dataSpace: branchId }, (reply: { ok: boolean }) => {
      if (!reply.ok) socket.disconnect();
    }));
    socket.on('order:created', (order: CreatedOrderNotification) => {
      onOrderChange();
      onOrderCreated?.(order);
    });
    socket.on('order:updated', onOrderChange);
    return () => { socket.disconnect(); };
  }, [branchId, onOrderChange, onOrderCreated]);
  return null;
}

export function apiError(error: unknown): string {
  if (typeof error === 'object' && error && 'response' in error) {
    const response = (error as { response?: { data?: { error?: string } } }).response;
    if (response?.data?.error) return response.data.error;
  }
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.';
}
