export type GoogleCastConnectionState =
  | 'UNAVAILABLE'
  | 'NO_DEVICES_AVAILABLE'
  | 'NOT_CONNECTED'
  | 'CONNECTING'
  | 'CONNECTED';

export interface CastMediaPayload {
  url: string;
  contentType: string;
  title: string;
  subtitle?: string;
  posterUrl?: string;
  currentTimeSec?: number;
  autoplay?: boolean;
}

export interface WebKitAirPlayEvent extends Event {
  availability?: 'available' | 'not-available';
}

export interface WebKitAirPlayVideoElement extends HTMLVideoElement {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
}

interface CastSessionLike {
  getCastDevice?: () => { friendlyName?: string };
  loadMedia: (request: unknown) => Promise<unknown>;
  endSession?: (stopCasting: boolean) => void;
}

interface CastContextLike {
  setOptions: (options: Record<string, unknown>) => void;
  getCastState: () => string;
  getCurrentSession: () => CastSessionLike | null;
  requestSession: () => Promise<unknown>;
  addEventListener: (type: string, handler: (event: Record<string, unknown>) => void) => void;
  removeEventListener: (type: string, handler: (event: Record<string, unknown>) => void) => void;
}

export interface RemotePlayerLike {
  isConnected: boolean;
  isPaused: boolean;
  isMuted: boolean;
  currentTime: number;
  duration: number;
  volumeLevel: number;
  title?: string;
}

export interface RemotePlayerControllerLike {
  playOrPause: () => void;
  seek: () => void;
  muteOrUnmute: () => void;
  setVolumeLevel: () => void;
  stop: () => void;
  addEventListener: (type: string, handler: () => void) => void;
  removeEventListener: (type: string, handler: () => void) => void;
}

interface CastNamespaceLike {
  framework?: {
    CastContext?: {
      getInstance: () => CastContextLike;
    };
    CastContextEventType?: {
      CAST_STATE_CHANGED: string;
      SESSION_STATE_CHANGED: string;
    };
    RemotePlayer?: new () => RemotePlayerLike;
    RemotePlayerController?: new (player: RemotePlayerLike) => RemotePlayerControllerLike;
    RemotePlayerEventType?: {
      ANY_CHANGE: string;
      IS_CONNECTED_CHANGED: string;
      IS_PAUSED_CHANGED: string;
      CURRENT_TIME_CHANGED: string;
      DURATION_CHANGED: string;
      VOLUME_LEVEL_CHANGED: string;
      IS_MUTED_CHANGED: string;
    };
  };
}

interface ChromeCastNamespaceLike {
  cast?: {
    AutoJoinPolicy?: {
      ORIGIN_SCOPED: string;
    };
    media?: {
      DEFAULT_MEDIA_RECEIVER_APP_ID: string;
      MediaInfo: new (contentId: string, contentType: string) => {
        metadata: unknown;
        streamType?: string;
      };
      GenericMediaMetadata: new () => {
        metadataType: number;
        title?: string;
        subtitle?: string;
        images?: unknown[];
      };
      LoadRequest: new (mediaInfo: unknown) => {
        currentTime?: number;
        autoplay?: boolean;
      };
      StreamType?: {
        BUFFERED: string;
        LIVE: string;
      };
    };
    Image?: new (url: string) => unknown;
  };
}

declare global {
  interface Window {
    __onGCastApiAvailable?: (isAvailable: boolean) => void;
    cast?: CastNamespaceLike;
    chrome?: ChromeCastNamespaceLike;
  }
}

let castInitialized = false;
const castAvailabilityCallbacks = new Set<(ready: boolean) => void>();

export function ensureGoogleCastInitialized(onReady: (ready: boolean) => void): () => void {
  castAvailabilityCallbacks.add(onReady);

  const tryInit = (): boolean => {
    const framework = window.cast?.framework;
    const cc = window.chrome?.cast;
    if (!framework?.CastContext || !cc?.media?.DEFAULT_MEDIA_RECEIVER_APP_ID) {
      return false;
    }
    if (!castInitialized) {
      try {
        const ctx = framework.CastContext.getInstance();
        ctx.setOptions({
          receiverApplicationId: cc.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
          autoJoinPolicy: cc.AutoJoinPolicy?.ORIGIN_SCOPED || 'origin_scoped',
        });
        castInitialized = true;
      } catch {
        return false;
      }
    }
    onReady(true);
    return true;
  };

  if (!tryInit()) {
    const previousHandler = window.__onGCastApiAvailable;
    window.__onGCastApiAvailable = (isAvailable: boolean) => {
      if (previousHandler) {
        try {
          previousHandler(isAvailable);
        } catch {
          // Ignore prior callback error
        }
      }
      const ready = isAvailable ? tryInit() : false;
      castAvailabilityCallbacks.forEach((cb) => cb(ready));
    };
  }

  return () => {
    castAvailabilityCallbacks.delete(onReady);
  };
}

export function getGoogleCastContext(): CastContextLike | null {
  try {
    return window.cast?.framework?.CastContext?.getInstance() || null;
  } catch {
    return null;
  }
}

export function toAbsoluteCastMediaUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl, window.location.origin).href;
  } catch {
    return rawUrl;
  }
}

export async function loadMediaIntoCastSession(
  session: CastSessionLike,
  payload: CastMediaPayload
): Promise<void> {
  const ccMedia = window.chrome?.cast?.media;
  const CcImage = window.chrome?.cast?.Image;
  if (!ccMedia?.MediaInfo || !ccMedia?.LoadRequest) {
    throw new Error('Google Cast Media API is not ready');
  }

  const absoluteUrl = toAbsoluteCastMediaUrl(payload.url);
  const mediaInfo = new ccMedia.MediaInfo(absoluteUrl, payload.contentType);
  if (ccMedia.StreamType?.BUFFERED) {
    mediaInfo.streamType = ccMedia.StreamType.BUFFERED;
  }

  if (ccMedia.GenericMediaMetadata) {
    const metadata = new ccMedia.GenericMediaMetadata();
    metadata.metadataType = 0;
    metadata.title = payload.title;
    if (payload.subtitle) {
      metadata.subtitle = payload.subtitle.slice(0, 240);
    }
    if (payload.posterUrl && CcImage) {
      try {
        metadata.images = [new CcImage(toAbsoluteCastMediaUrl(payload.posterUrl))];
      } catch {
        // Ignore invalid poster image URL for Cast metadata
      }
    }
    mediaInfo.metadata = metadata;
  }

  const request = new ccMedia.LoadRequest(mediaInfo);
  request.autoplay = payload.autoplay ?? true;
  if (typeof payload.currentTimeSec === 'number' && payload.currentTimeSec > 1) {
    request.currentTime = Math.floor(payload.currentTimeSec);
  }

  await session.loadMedia(request);
}
