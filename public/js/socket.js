import { getAuthToken } from './api.js';

function getSpectatorSessionId() {
  let id = sessionStorage.getItem('cricbid_spectator_sid');
  if (!id) {
    id = `spec-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
    sessionStorage.setItem('cricbid_spectator_sid', id);
  }
  return id;
}

export function connectRoomSocket({
  roomCode,
  mode = 'spectator',
  onState,
  onBid,
  onSold,
  onUnsold,
  onUndo,
  onTimerExpired,
  onCompleted,
  onSpectatorCount,
  onError,
}) {
  if (typeof window.io !== 'function') {
    throw new Error('Socket.IO client library not loaded.');
  }

  const token = getAuthToken(roomCode);
  const socket = window.io({
    auth: token ? { token } : {},
    transports: ['websocket', 'polling'],
  });

  socket.on('connect', () => {
    socket.emit('room:join', {
      roomCode,
      mode,
      spectatorSessionId: getSpectatorSessionId(),
    });
  });

  if (onState) socket.on('auction:state', onState);
  if (onBid) socket.on('auction:bid', onBid);
  if (onSold) socket.on('auction:sold', onSold);
  if (onUnsold) socket.on('auction:unsold', onUnsold);
  if (onUndo) socket.on('auction:undo', onUndo);
  if (onTimerExpired) socket.on('auction:timer_expired', onTimerExpired);
  if (onCompleted) socket.on('auction:completed', onCompleted);
  if (onSpectatorCount) socket.on('room:spectator_count', onSpectatorCount);
  if (onError) socket.on('auction:error', (payload) => onError(payload && payload.error ? payload.error : 'Socket error'));

  return {
    socket,
    placeBid(bidAmountLakhs) {
      return new Promise((resolve, reject) => {
        socket.emit('auction:place_bid', { roomCode, bidAmountLakhs }, (ack) => {
          if (ack && ack.ok) resolve(ack.state);
          else reject(new Error((ack && ack.error) || 'Bid rejected.'));
        });
      });
    },
    disconnect() {
      socket.disconnect();
    },
  };
}
